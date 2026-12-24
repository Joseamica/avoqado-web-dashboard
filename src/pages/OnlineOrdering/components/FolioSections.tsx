import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { getSettings, getToPay, onlineOrderingKeys } from '@/services/onlineOrdering.service'
import type { FolioOrder } from '@/types/onlineOrdering'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { useExtraPages } from '../hooks/useExtraPages'
import { marcaDelPedido } from '../lib/marcaDelPedido'
import { useDiaSiNoEsHoy, useTextoDeSalida } from '../lib/salidaDelPedido'
import { foliosModeIsLive, toPayModeIsLive } from '../lib/toPayLive'
import { AlLlegarSection } from './AlLlegarSection'
import { CardRefundButton } from './CardRefundSheet'
import { Beneficios, ConCuenta, MarcaDelPedido } from './OrderCard'

/** Un folio tocado se oculta SÓLO mientras siga en la sección y con el estado que tenía al tocarlo; cuando el servidor lo mueve o lo cambia, se suelta. */
export type FolioHide = { section: 'toPay' | 'toDeliver'; status: string; remainingCents: number }
export type FolioAction = 'ready' | 'delivered' | 'cancelFolio' | 'reembolso'
type Section = 'toPay' | 'toDeliver'

/**
 * hz:a5bfc2b4:D1 · La regla, la misma en las cajas: en «Por entregar», espera su hora el que trae `salida` (ya soltado llega sin ella). La hora
 * sólo se dice si trae `sale`: el que se devolvió completo mientras espera no la trae, y sigue aquí los segundos que tarda en cerrarse.
 */
const esperaSuHora = (o: FolioOrder) => !!o.salida
const cuandoSale = (o: FolioOrder) => Date.parse(o.salida?.sale ?? o.salida?.hora ?? '')

interface Props {
  venueId: string
  canAnswer: boolean
  canCancel: boolean
  /** D661: `payments:refund` — un pedido de «Nadie» pagado con tarjeta se «cancela y devuelve» desde «Por entregar». */
  canRefund?: boolean
  busy: boolean
  /** Folios ya tocados con éxito: salen de la lista al instante (también los de «Cargar más» hasta que el sondeo los relea). */
  hidden: ReadonlyMap<string, FolioHide>
  /** Ids de folios de «Nadie» ACTIVOS que la Bandeja ve: sólo dan un empujón único a to-pay, no cambian su modo. */
  inboxNadieIds?: string[]
  /** La Bandeja está en error: las tarjetas se ven, pero ninguna acción que mueva un folio hacia ella (R90). */
  actionsLocked?: boolean
  /** Ids que ve la Bandeja (para podar ocultos de folios que ya no están en ninguna lista); sin ella no se poda. */
  inboxIds?: string[]
  onPrune?: (ids: string[]) => void
  /** Ids presentes en «Por entregar» (to-pay y sus extras, sin contar ocultos): la Bandeja sólo oculta de «Listos» lo que sí se ve aquí. */
  onDeliverIds?: (ids: string[]) => void
  onAct: (order: FolioOrder, action: FolioAction) => void
}

/** «Por pagar» y «Por entregar» de «Nadie». Salen del `to-pay` del panel (sin latido: el panel no cobra) y no se repiten en «En preparación». */
export function FolioSections({
  venueId,
  canAnswer,
  canCancel,
  canRefund = false,
  busy,
  hidden,
  inboxNadieIds = [],
  actionsLocked = false,
  inboxIds,
  onPrune,
  onDeliverIds,
  onAct,
}: Props) {
  const { t } = useTranslation('onlineOrdering')
  const { toast } = useToast()
  // «Nadie» según los ajustes (misma llave que Configuración). Sin esa señal ni un to-pay con folios, no se enseña nada nuevo.
  const settings = useQuery({
    queryKey: onlineOrderingKeys.settings(venueId),
    queryFn: () => getSettings(venueId),
    enabled: !!venueId,
    retry: false,
  })
  const nadie = settings.data?.requiresAcceptance === false
  const { data, isError, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: onlineOrderingKeys.toPay(venueId),
    queryFn: () => getToPay(venueId),
    enabled: !!venueId,
    // El modo sale sólo de la última respuesta buena (ver toPayLive): VIVO 10 s o LENTO 120 s; en error o arranque en frío, LENTO.
    // ponytail: tras pasar a «Nadie» desde otra computadora, el primer folio sin pagar puede tardar hasta 120 s en verse en el panel
    // (la caja cobra en la TPV o el POS, no aquí); la Bandeja lo adelanta con un empujón si trae ese folio.
    refetchInterval: q => (toPayModeIsLive(q.state.data, q.state.status === 'error') ? 10_000 : 120_000),
    refetchIntervalInBackground: false,
    retry: 1,
  })
  // Empujón ÚNICO de la Bandeja: un folio de «Nadie» activo que to-pay aún no tiene ⇒ se relee una vez (no deja bandera pegada).
  const known = new Set([...(data?.toPay ?? []), ...(data?.toDeliver ?? [])].map(o => o.orderId))
  const nudged = useRef(new Set<string>())
  const fresh = (data ? inboxNadieIds : []).filter(id => !known.has(id) && !nudged.current.has(id))
  const freshKey = fresh.join('|')
  useEffect(() => {
    if (!freshKey) return
    freshKey.split('|').forEach(id => nudged.current.add(id))
    void refetch()
  }, [freshKey, refetch])
  // Lo traído con «Cargar más» se RELEE en cada sondeo (ver useExtraPages): nunca queda un folio viejo congelado.
  const onMoreError = useCallback(() => toast({ title: t('folio.loadMoreFailed'), variant: 'destructive' }), [toast, t])
  const fetchSection = (section: Section) => async (cursor: string) => {
    const page = await getToPay(venueId, { section, cursor })
    return { items: page[section], next: page.nextCursors[section] }
  }
  const more = {
    toPay: useExtraPages(data?.nextCursors.toPay ?? null, dataUpdatedAt, fetchSection('toPay'), onMoreError, o => o.orderId),
    toDeliver: useExtraPages(data?.nextCursors.toDeliver ?? null, dataUpdatedAt, fetchSection('toDeliver'), onMoreError, o => o.orderId),
  }
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])

  const deliverKey = [...(data?.toDeliver ?? []), ...more.toDeliver.items]
    .map(o => o.orderId)
    .sort()
    .join('|')
  useEffect(() => {
    onDeliverIds?.(deliverKey ? deliverKey.split('|') : [])
  }, [deliverKey, onDeliverIds])
  // Poda: un ocultar cuyo folio ya no está en NINGUNA lista (to-pay, sus extras ni la Bandeja) se suelta. Sin lectura buena no se poda.
  const prunable = !isError && data !== undefined && inboxIds !== undefined
  useEffect(() => {
    if (!prunable || !data || !onPrune || hidden.size === 0) return
    const present = new Set(
      [...data.toPay, ...data.toDeliver, ...more.toPay.items, ...more.toDeliver.items].map(o => o.orderId).concat(inboxIds ?? []),
    )
    const gone = [...hidden.keys()].filter(id => !present.has(id))
    if (gone.length) onPrune(gone)
  }, [prunable, data, hidden, inboxIds, more.toPay.items, more.toDeliver.items, onPrune])

  if (!data) {
    // Con error se dice siempre (también en «Mi equipo»: ahí pueden esperar guardados «Se prepara al llegar»); sin él, sólo «Nadie» enseña carga.
    if (!nadie && !isError) return null
    return isError ? (
      <Alert variant="destructive" data-testid="folio-error">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
          {t('folio.loadFailed')}
          <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            {t('folio.retry')}
          </Button>
        </AlertDescription>
      </Alert>
    ) : (
      <div className="space-y-3" data-testid="folio-loading">
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    )
  }
  // «Por pagar»/«Por entregar» sólo con su modo de siempre; en «Mi equipo» puede salir únicamente «Se prepara al llegar».
  const foliosLive = foliosModeIsLive(data)
  if (!toPayModeIsLive(data)) return null

  const nowServer = Date.parse(data.serverTime) + (Math.max(now, dataUpdatedAt) - dataUpdatedAt)
  const build = (sec: Section) => {
    const seen = new Set(data[sec].map(o => o.orderId))
    return [...data[sec], ...more[sec].items.filter(o => !seen.has(o.orderId))].filter(o => {
      const h = hidden.get(o.orderId)
      return !(h && h.section === sec && h.status === o.status && h.remainingCents === Math.round(o.remaining * 100))
    })
  }
  const toDeliverList = build('toDeliver')
  // Un folio nunca sale en las dos secciones: si ya está por entregar, ya no está por pagar.
  const inDeliver = new Set(toDeliverList.map(o => o.orderId))
  // hz:a5bfc2b4:D1: lo que espera su hora va aparte, debajo, y no cuenta en el número de «Por entregar»: todavía no hay nada que entregar.
  const esperan = toDeliverList.filter(esperaSuHora).sort((a, b) => cuandoSale(a) - cuandoSale(b))
  const enEspera = data.counts.enEspera ?? esperan.length
  const lists: Record<Section, FolioOrder[]> = {
    toPay: build('toPay').filter(o => !inDeliver.has(o.orderId)),
    toDeliver: toDeliverList.filter(o => !esperaSuHora(o)),
  }
  const tarjetas = (section: Section, list: FolioOrder[]) => (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {list.map(order => (
        <FolioCard
          key={order.orderId}
          venueId={venueId}
          order={order}
          section={section}
          nowServer={nowServer}
          stale={isError}
          canAnswer={canAnswer}
          canCancel={canCancel}
          canRefund={canRefund}
          busy={busy || actionsLocked}
          onAct={a => onAct(order, a)}
        />
      ))}
    </div>
  )

  return (
    <div className="space-y-4" data-testid="folio-sections">
      <AlLlegarSection venueId={venueId} data={data} pollToken={dataUpdatedAt} nowServer={nowServer} canCancel={canCancel} />
      {foliosLive && !data.requiresAcceptance && <p className="text-sm text-muted-foreground">{t('folio.note')}</p>}
      {foliosLive && actionsLocked && <p className="text-sm font-medium">{t('folio.reloadInboxFirst')}</p>}
      {(foliosLive ? (['toPay', 'toDeliver'] as const) : []).map(section => {
        const list = lists[section]
        // Un folio quitado de «Por pagar» por estar ya en «Por entregar» no debe contradecir el número ni el «Mostrando»; el que espera, tampoco.
        const removed = section === 'toPay' ? build('toPay').length - list.length : enEspera
        const total = data.counts[section] - removed
        const { next, loading, loadMore } = more[section]
        return (
          <section key={section} className="space-y-2" data-tour={`online-inbox-${section}`}>
            <h2 className="text-base font-semibold">
              {t(`folio.sections.${section}`)} <span className="text-muted-foreground">({total})</span>
            </h2>
            {list.length < total && (
              <p className="text-xs text-muted-foreground">{t('inbox.sections.showing', { shown: list.length, total })}</p>
            )}
            {list.length > 0 && tarjetas(section, list)}
            {/* Con más páginas, lo que falta puede venir en la que sigue: no se dice que no hay nada. */}
            {list.length === 0 && !next && (
              <p className="text-sm text-muted-foreground">{t(section === 'toPay' ? 'folio.emptyToPay' : 'folio.emptyToDeliver')}</p>
            )}
            {section === 'toDeliver' && (enEspera > 0 || esperan.length > 0) && (
              <div className="space-y-2 pt-2" data-tour="online-inbox-salen-solos">
                <h3 className="text-sm font-semibold">
                  {t('folio.sections.salenSolos')} <span className="text-muted-foreground">({enEspera})</span>
                </h3>
                {esperan.length < enEspera && (
                  <p className="text-xs text-muted-foreground">{t('inbox.sections.showing', { shown: esperan.length, total: enEspera })}</p>
                )}
                {tarjetas(section, esperan)}
              </div>
            )}
            {next && (
              <Button variant="outline" className="w-full" disabled={loading} onClick={() => void loadMore()}>
                {t('folio.loadMore')}
              </Button>
            )}
          </section>
        )
      })}
    </div>
  )
}

interface CardProps {
  venueId: string
  order: FolioOrder
  section: Section
  nowServer: number
  /** La última lectura falló: el reloj ya no es de fiar, se dice la hora fija. */
  stale: boolean
  canAnswer: boolean
  canCancel: boolean
  canRefund: boolean
  busy: boolean
  onAct: (action: FolioAction) => void
}

function FolioCard({ venueId, order, section, nowServer, stale, canAnswer, canCancel, canRefund, busy, onAct }: CardProps) {
  const { t } = useTranslation('onlineOrdering')
  const { formatTime } = useVenueDateTime()
  const textoDeSalida = useTextoDeSalida()
  const diaSiNoEsHoy = useDiaSiNoEsHoy()
  // D661: «Devolviendo…» (la devolución reservada) no se entrega ni se marca «Listo»: el SERVIDOR los rechaza.
  const marked = !!marcaDelPedido(order)
  const partial = section === 'toPay' && order.remaining > 0 && order.remaining < order.total
  const units = order.items.reduce((n, i) => n + i.quantity, 0)
  const left = order.acceptDeadlineAt ? Date.parse(order.acceptDeadlineAt) - nowServer : null
  const minutes = left === null ? null : Math.ceil(left / 60_000)
  // hz:a5bfc2b4:D1: el que espera su hora sale solo. Aquí no se marca ni se devuelve, y «Preparar ya» es de la caja que imprime.
  const espera = section === 'toDeliver' && esperaSuHora(order)
  const salidaTexto = order.salida ? textoDeSalida(order.salida, nowServer) : null
  // Devuelto (o devolviéndose) mientras espera: ya no se promete que sale.
  const sale = espera && !marked ? order.salida?.sale : undefined

  const pagado = section === 'toDeliver' && !!order.paidAt
  const cuando = sale ?? (pagado ? order.paidAt! : order.createdAt)
  // hz:a5bfc2b4:D1: un pedido de salida puede venir de otro día; la sola hora lo haría pasar por uno de hoy.
  const dia = order.esDeSalida ? diaSiNoEsHoy(cuando, nowServer) : null

  return (
    <div
      data-testid={`folio-${order.orderId}`}
      data-pedido={order.orderId}
      className="space-y-3 rounded-xl border border-input bg-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-all text-2xl font-bold tracking-[0.25em]">{order.orderNumber}</p>
          {order.customerName && (
            <p className="truncate text-sm font-medium" title={order.customerName}>
              {order.customerName}
            </p>
          )}
          <ConCuenta order={order} />
        </div>
        <div className="shrink-0 text-right">
          <p className="text-xl font-semibold">{Currency(section === 'toPay' ? order.remaining : order.total)}</p>
          {section === 'toDeliver' && (
            // `div` y no `p`: las insignias son `div` (un `div` dentro de un `p` no es HTML válido).
            <div className="flex items-center justify-end gap-1.5 text-xs font-medium text-muted-foreground">
              <MarcaDelPedido order={order} />
              {order.status === 'READY' && <Badge variant="secondary">{t('folio.readyChip')}</Badge>}
              {t('folio.paidTag')}
            </div>
          )}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {dia
          ? t(sale ? 'folio.saleSolaOn' : pagado ? 'folio.paidOn' : 'folio.orderedOn', { date: dia, time: formatTime(cuando) })
          : t(sale ? 'folio.saleSolaAt' : pagado ? 'folio.paidAt' : 'folio.orderedAt', { time: formatTime(cuando) })}{' '}
        · {t('folio.products', { count: units })}
      </p>
      {espera && salidaTexto && <p className="break-words text-sm text-muted-foreground">{salidaTexto}</p>}
      <ul className="space-y-0.5 text-sm">
        {order.items.map((item, i) => (
          <li key={i} className="break-words">
            {item.quantity}× {item.name}
            {item.creditPackId && (
              <Badge variant="secondary" className="ml-1.5">
                {t('folio.packBadge')}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      {order.note && <p className="break-words rounded-lg bg-muted/50 p-2 text-sm">{order.note}</p>}
      <Beneficios order={order} />

      {section === 'toPay' && (
        <div className="space-y-1 text-sm">
          {partial && (
            <>
              <p className="font-medium">{t('folio.missing', { remaining: Currency(order.remaining), total: Currency(order.total) })}</p>
              <p className="text-muted-foreground">{t('folio.alreadyPaid', { paid: Currency(order.total - order.remaining) })}</p>
            </>
          )}
          {/* hz:a5bfc2b4:D1: la caja siempre sabe de qué salida es. Con más de 30 min no se dice «vence en N min» (de otro día confunde). */}
          {salidaTexto && <p className="break-words text-muted-foreground">{salidaTexto}</p>}
          {minutes !== null &&
            !(salidaTexto && minutes > 30) &&
            !partial &&
            (stale ? (
              <p className="text-muted-foreground">{t('folio.expiresAt', { time: formatTime(order.acceptDeadlineAt!) })}</p>
            ) : minutes <= 0 ? (
              <p className="font-medium text-amber-700 dark:text-amber-400">{t('folio.expiring')}</p>
            ) : (
              <p className={minutes <= 5 ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}>
                {t('folio.expiresIn', { minutes })}
              </p>
            ))}
          {partial && <p className="font-medium">{t('folio.collectAtRegister')}</p>}
          {!partial && canCancel && (
            <div className="pt-4">
              <Button variant="outline" disabled={busy} onClick={() => onAct('cancelFolio')}>
                {t('folio.cancel')}
              </Button>
            </div>
          )}
        </div>
      )}

      {section === 'toDeliver' && !espera && canAnswer && !marked && (
        <div className="flex flex-wrap gap-2">
          {order.status !== 'READY' && (
            <Button variant="outline" className="flex-1" disabled={busy} onClick={() => onAct('ready')}>
              {t('inbox.actions.ready')}
            </Button>
          )}
          <Button className="flex-1" disabled={busy} onClick={() => onAct('delivered')}>
            {t('inbox.actions.delivered')}
          </Button>
        </div>
      )}
      {/* D661: un pedido pagado con tarjeta en línea se «cancela y devuelve» aquí (el botón sólo sale con la tarjeta cobrada). */}
      {section === 'toDeliver' && !espera && canRefund && (
        <CardRefundButton venueId={venueId} order={order} onOpen={() => onAct('reembolso')} />
      )}
    </div>
  )
}
