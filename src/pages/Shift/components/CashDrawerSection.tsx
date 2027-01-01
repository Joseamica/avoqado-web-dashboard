import api from '@/api'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle } from 'lucide-react'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { conSigno, redondeoDe } from '@/lib/redondeoDeEfectivo'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { CajonSinVenta } from './CajonSinVenta'
import { EfectivoSinCorte } from './EfectivoSinCorte'
import { LlegoDespues, type LoQueLlegoDespues } from './LlegoDespues'
import { sesionDeLaUrl } from './cajaDespuesDelCorte'

/**
 * LA CAJA FÍSICA — fase 1 de la unificación de caja (auditoría 27-ago).
 *
 * La tabla de "Turnos" de arriba es el `Shift` de la PAX: ventas y propinas por jornada.
 * Esto es OTRA cosa: el cajón que escriben Android y la TPV al cobrar en efectivo, con su
 * fondo, entradas, salidas y el conteo al cerrar. Calculaba el sobrante/faltante desde
 * siempre y el dueño no podía verlo desde ningún lado.
 *
 * Dos reglas que vienen del riesgo laboral de un faltante (LFT 107/110):
 *   · un cierre SIN conteo se dice así — nunca se pinta como "cuadró";
 *   · si hay más de una caja abierta a la vez, se avisa en vez de esconderlo.
 */

interface DrawerSession extends LoQueLlegoDespues {
  id: string
  status: string
  deviceName: string | null
  openedByName: string
  openedAt: string
  closedByName: string | null
  closedAt: string | null
  startingAmount: number
  cashSales: number
  /** Redondeo de efectivo de la sesión (27-nov), pesos con signo; YA va dentro de `cashSales`. Opcional: servidor viejo o conteo ciego. */
  cashRounding?: number
  payIns: number
  payOuts: number
  expectedAmount: number
  counted: boolean
  actualAmount: number | null
  overShort: number | null
  closingNote: string | null
  /** `null` = la principal. Ausentes en un SERVIDOR anterior. */
  cajaId?: string | null
  cajaNombre?: string
}

interface DrawerStatus {
  open: DrawerSession | null
  anomalies: Array<{ code: string; sessionIds: string[]; message: string }>
  /** La regla del aviso (hay otra caja sin archivar). Ausente en un SERVIDOR anterior. */
  variasCajas?: boolean
}

interface DrawerSessions {
  sessions: DrawerSession[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
  variasCajas?: boolean
}

const PAGE_SIZE = 10

/** «Ventas en efectivo» es la venta exacta: el SERVIDOR suma el redondeo en `cashSales` (lo que entró al cajón) y lo manda aparte. */
const ventasEnEfectivo = (s: DrawerSession) => (s.cashRounding == null ? s.cashSales : s.cashSales - redondeoDe(s.cashRounding))

/** La principal llega con su nombre en español desde el SERVIDOR: el panel pone el suyo, en el idioma de quien mira. */
const nombreDeLaCaja = (s: DrawerSession, t: (llave: string) => string) =>
  s.cajaId == null ? t('drawer.mainRegister') : (s.cajaNombre ?? '—')

export function CashDrawerSection() {
  const { t } = useTranslation('shifts')
  const { venueId } = useCurrentVenue()
  const { formatDateTime } = useVenueDateTime()
  const [page, setPage] = useState(1)
  // hz:de3ca3e4:D1: el aviso «llegó después» abre `?sesion=<id>`: ese corte, aunque no esté en la primera página del historial.
  const [params] = useSearchParams()
  const sesionPedida = sesionDeLaUrl(params.get('sesion'))
  const delAvisoRef = useRef<HTMLDivElement>(null)

  const status = useQuery({
    queryKey: ['cash-drawer', 'status', venueId],
    queryFn: async () => (await api.get<DrawerStatus>(`/api/v1/dashboard/venues/${venueId}/cash-drawer/status`)).data,
    enabled: !!venueId,
    refetchInterval: 60_000,
  })

  const history = useQuery({
    queryKey: ['cash-drawer', 'sessions', venueId, page],
    queryFn: async () =>
      (await api.get<DrawerSessions>(`/api/v1/dashboard/venues/${venueId}/cash-drawer/sessions`, { params: { page, pageSize: PAGE_SIZE } }))
        .data,
    enabled: !!venueId,
  })

  // Si el id no existe o es de otra sucursal, el servidor contesta vacío y no se pinta nada (la pantalla carga normal). Un servidor
  // anterior ignora `sesionId` y devuelve la más reciente: sólo vale si el id coincide, para no rotular otro corte.
  const delAviso = useQuery({
    queryKey: ['cash-drawer', 'sesion-del-aviso', venueId, sesionPedida],
    queryFn: async () => {
      const r = await api.get<DrawerSessions>(`/api/v1/dashboard/venues/${venueId}/cash-drawer/sessions`, {
        params: { page: 1, pageSize: 1, sesionId: sesionPedida },
      })
      const s = r.data.sessions[0]
      return s?.id === sesionPedida ? s : null
    },
    enabled: !!venueId && !!sesionPedida,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const open = status.data?.open ?? null
  const anomalies = status.data?.anomalies ?? []
  // El recuadro sale arriba con los datos de SU consulta en cuanto contesta (sin esperar al historial), y mientras se ve, el
  // historial omite esa sesión: nunca se elige entre dos respuestas ni se repite. Sin recuadro (id inexistente o consulta
  // fallida), el historial queda completo.
  const corteDelAviso = sesionPedida ? (delAviso.data ?? null) : null
  const fallaDelAviso = !!sesionPedida && delAviso.isError
  const sessions = (history.data?.sessions ?? []).filter(s => s.id !== corteDelAviso?.id)

  // Una vez, cuando ya se ve: lleva la pantalla hasta el recuadro.
  const yaSeMostro = useRef<string | null>(null)
  useEffect(() => {
    if (!corteDelAviso || yaSeMostro.current === corteDelAviso.id) return
    yaSeMostro.current = corteDelAviso.id
    delAvisoRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [corteDelAviso])
  const totalPages = history.data?.pagination.totalPages ?? 1
  // Manda el SERVIDOR. Con uno anterior se deduce: la principal existe siempre, así que una caja extra a la vista = hay más de una.
  const variasCajas =
    history.data?.variasCajas ?? status.data?.variasCajas ?? [open, corteDelAviso, ...(history.data?.sessions ?? [])].some(s => !!s?.cajaId)

  return (
    <section className="mt-10" data-tour="cash-drawer-section">
      <div className="mb-4">
        <h2 className="text-lg font-semibold">{t('drawer.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('drawer.subtitle')}</p>
      </div>

      {anomalies.length > 0 && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-input bg-muted p-4" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          <div className="text-sm">
            {anomalies.map(a => (
              <p key={a.code}>{a.message}</p>
            ))}
          </div>
        </div>
      )}

      {fallaDelAviso && (
        <p className="mb-4 flex items-center gap-1 text-sm text-muted-foreground" data-testid="corte-del-aviso-error">
          {t('drawer.fromNoticeError')}
          <Button size="sm" variant="link" className="h-auto p-0" onClick={() => delAviso.refetch()}>
            {t('drawer.retry')}
          </Button>
        </p>
      )}

      {corteDelAviso && (
        <div
          ref={delAvisoRef}
          className="mb-6 scroll-mt-4 rounded-lg border border-primary p-4 ring-1 ring-primary"
          data-tour="cash-drawer-sesion-del-aviso"
          data-testid="corte-del-aviso"
        >
          <p className="mb-3 text-base font-semibold">{t('drawer.fromNotice')}</p>
          {/* El mismo detalle que una fila del historial (nota del cierre, ventas, redondeo, «Llegó después»). */}
          <div className="overflow-hidden rounded-md border border-input">
            <TablaDeCortes sessions={[corteDelAviso]} conCaja={variasCajas} />
          </div>
        </div>
      )}

      {/* La caja de ahora */}
      <Card className="border-input mb-6">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t('drawer.now')}</CardTitle>
        </CardHeader>
        <CardContent>
          {status.data !== undefined && <AvisoDeCarga query={status} hayDatos />}
          {status.data === undefined && !falloDeCarga(status) ? (
            <p className="text-sm text-muted-foreground">{t('drawer.loading')}</p>
          ) : status.data === undefined ? (
            <div className="flex items-center gap-3">
              <p className="text-sm text-destructive">{t('drawer.error')}</p>
              <Button size="sm" variant="outline" onClick={() => status.refetch()}>
                {t('drawer.retry')}
              </Button>
            </div>
          ) : !open ? (
            <p className="text-sm text-muted-foreground">{t('drawer.noneOpen')}</p>
          ) : (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
              <Item label={t('drawer.openedBy')} value={`${open.openedByName} · ${formatDateTime(open.openedAt)}`} wide />
              {variasCajas && <Item label={t('drawer.col.register')} value={nombreDeLaCaja(open, t)} />}
              <Item label={t('drawer.device')} value={open.deviceName ?? '—'} />
              <Item label={t('drawer.starting')} value={Currency(open.startingAmount)} />
              <Item label={t('drawer.cashSales')} value={Currency(ventasEnEfectivo(open))} />
              {redondeoDe(open.cashRounding) !== 0 && (
                <Item label={t('drawer.cashRounding')} value={conSigno(redondeoDe(open.cashRounding))} />
              )}
              <Item label={t('drawer.payIns')} value={Currency(open.payIns)} />
              <Item label={t('drawer.payOuts')} value={Currency(open.payOuts)} />
              <Item label={t('drawer.expected')} value={Currency(open.expectedAmount)} strong />
            </dl>
          )}
        </CardContent>
      </Card>

      {/* Historial */}
      <Card className="border-input">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t('drawer.history')}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {history.data !== undefined && <AvisoDeCarga query={history} hayDatos />}
          {history.data === undefined && !falloDeCarga(history) ? (
            <p className="p-4 text-sm text-muted-foreground">{t('drawer.loading')}</p>
          ) : history.data === undefined ? (
            <div className="flex items-center gap-3 p-4">
              <p className="text-sm text-destructive">{t('drawer.error')}</p>
              <Button size="sm" variant="outline" onClick={() => history.refetch()}>
                {t('drawer.retry')}
              </Button>
            </div>
          ) : history.data.pagination.total === 0 && !corteDelAviso ? (
            <p className="p-4 text-sm text-muted-foreground">{t('drawer.empty')}</p>
          ) : (
            // Una página que quedó sin filas porque su única sesión está en el recuadro de arriba no dice «no hay cajas».
            sessions.length > 0 && <TablaDeCortes sessions={sessions} conCaja={variasCajas} />
          )}
          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t border-border p-3 text-sm">
              <span className="text-muted-foreground">{t('drawer.page', { page, total: totalPages })}</span>
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                ‹
              </Button>
              <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
                ›
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <CajonSinVenta />

      <EfectivoSinCorte />
    </section>
  )
}

/** La tabla de cortes del historial; el recuadro del aviso usa la misma, así enseña exactamente lo que enseña una fila. */
function TablaDeCortes({ sessions, conCaja }: { sessions: DrawerSession[]; conCaja: boolean }) {
  const { t } = useTranslation('shifts')
  const { formatDateTime } = useVenueDateTime()
  const hayRedondeo = sessions.some(s => redondeoDe(s.cashRounding) !== 0)
  const columnas = 8 + (hayRedondeo ? 1 : 0) + (conCaja ? 1 : 0)
  const diffBadge = (s: DrawerSession) => {
    if (!s.counted) return <Badge variant="outline">{t('drawer.notCounted')}</Badge>
    const v = s.overShort ?? 0
    if (v === 0) return <Badge variant="secondary">{t('drawer.balanced')}</Badge>
    return (
      <Badge variant={v < 0 ? 'destructive' : 'secondary'}>
        {v < 0 ? t('drawer.short') : t('drawer.over')} {Currency(Math.abs(v))}
      </Badge>
    )
  }

  return (
    <div className="@container overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-muted-foreground">
          <tr>
            {conCaja && <th className="px-4 py-2 font-medium">{t('drawer.col.register')}</th>}
            <th className="px-4 py-2 font-medium">{t('drawer.col.opened')}</th>
            <th className="px-4 py-2 font-medium">{t('drawer.col.closed')}</th>
            <th className="px-4 py-2 font-medium">{t('drawer.col.by')}</th>
            <th className="px-4 py-2 text-right font-medium">{t('drawer.starting')}</th>
            <th className="px-4 py-2 text-right font-medium">{t('drawer.cashSales')}</th>
            {hayRedondeo && <th className="px-4 py-2 text-right font-medium">{t('drawer.cashRounding')}</th>}
            <th className="px-4 py-2 text-right font-medium">{t('drawer.expected')}</th>
            <th className="px-4 py-2 text-right font-medium">{t('drawer.col.counted')}</th>
            <th className="px-4 py-2 font-medium">{t('drawer.col.result')}</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map(s => (
            <Fragment key={s.id}>
              <tr className="border-t border-border">
                {conCaja && <td className="px-4 py-2">{nombreDeLaCaja(s, t)}</td>}
                <td className="px-4 py-2 whitespace-nowrap">{formatDateTime(s.openedAt)}</td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {s.closedAt ? formatDateTime(s.closedAt) : <Badge variant="secondary">{t('drawer.stillOpen')}</Badge>}
                </td>
                <td className="px-4 py-2">{s.closedByName ?? s.openedByName}</td>
                <td className="px-4 py-2 text-right tabular-nums">{Currency(s.startingAmount)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{Currency(ventasEnEfectivo(s))}</td>
                {hayRedondeo && (
                  <td className="px-4 py-2 text-right tabular-nums">
                    {redondeoDe(s.cashRounding) !== 0 ? conSigno(redondeoDe(s.cashRounding)) : '—'}
                  </td>
                )}
                <td className="px-4 py-2 text-right tabular-nums">{Currency(s.expectedAmount)}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {s.counted && s.actualAmount !== null ? Currency(s.actualAmount) : '—'}
                </td>
                <td className="px-4 py-2">{s.status === 'OPEN' ? '' : diffBadge(s)}</td>
              </tr>
              {/* La nota que se escribió al cerrar (y desde hz:38821b26:D6, el fondo y el retiro que calculó el POS). */}
              {s.closingNote?.trim() && (
                <tr>
                  <td colSpan={columnas} className="px-4 pb-2 text-xs text-muted-foreground">
                    <span className="font-medium">{t('drawer.closingNote')}</span>
                    {': '}
                    <span className="whitespace-pre-wrap break-words">{s.closingNote.trim()}</span>
                  </td>
                </tr>
              )}
              {/* hz:de3ca3e4:D1: el corte de arriba es el firmado; lo que entró después va aparte, debajo. */}
              {s.status === 'CLOSED' && (s.llegoDespues?.length ?? 0) > 0 && (
                <tr>
                  <td colSpan={columnas} className="px-4 pb-3">
                    <LlegoDespues sessionId={s.id} datos={s} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Item({ label, value, strong, wide }: { label: string; value: string; strong?: boolean; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={strong ? 'font-semibold tabular-nums' : 'tabular-nums'}>{value}</dd>
    </div>
  )
}
