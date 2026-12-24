import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { cancelarGuardado, getToPay, onlineOrderingKeys, serverMessage } from '@/services/onlineOrdering.service'
import type { GuardadoCancelOutcome, GuardadoParaCaja, ToPayResponse } from '@/types/onlineOrdering'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { useExtraPages } from '../hooks/useExtraPages'
import { useTextoDeSalida } from '../lib/salidaDelPedido'

interface Props {
  venueId: string
  data: ToPayResponse
  /** Cambia con cada sondeo de `to-pay` (dataUpdatedAt): las páginas de «Cargar más» se releen con él. */
  pollToken?: number
  /** La hora del servidor «ahora» (la lectura más lo que pasó desde ella). Sin ella, la de la última lectura. */
  nowServer?: number
  /** `orders:cancel-unpaid` (lo trae la Bandeja del mismo hook). */
  canCancel?: boolean
}

/** Lo que respondió «Cancelar» ⇒ el desenlace que la tarjeta guarda en la caché. */
const DESENLACE: Record<GuardadoCancelOutcome, NonNullable<GuardadoParaCaja['desenlace']>> = {
  CANCELADO: 'CANCELADO',
  CANCELADO_POR_CLIENTA: 'CANCELADO',
  VENCIDO: 'VENCIDO',
  YA_LLEGO: 'YA_LLEGO',
}

/** «Se prepara al llegar»: pedidos guardados sin caja prendida. Sólo se pintan si la respuesta trae al menos uno (vivo o cerrado en 2 h). */
export function AlLlegarSection({ venueId, data, pollToken = 0, nowServer, canCancel = false }: Props) {
  const { t } = useTranslation('onlineOrdering')
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const { formatTime } = useVenueDateTime()
  const textoDeSalida = useTextoDeSalida()
  // Lo que respondió el servidor al cancelar: la tarjeta cambia al instante, sin esperar la relectura.
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, GuardadoCancelOutcome>>(new Map())
  const [target, setTarget] = useState<GuardadoParaCaja | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)

  const onMoreError = useCallback(() => toast({ title: t('folio.loadMoreFailed'), variant: 'destructive' }), [toast, t])
  const more = useExtraPages(
    data.nextCursors.alLlegar ?? null,
    pollToken,
    async cursor => {
      const page = await getToPay(venueId, { section: 'alLlegar', cursor })
      return { items: page.alLlegar ?? [], next: page.nextCursors.alLlegar ?? null }
    },
    onMoreError,
    g => g.guardadoId,
  )

  const first = data.alLlegar ?? []
  const seen = new Set(first.map(g => g.guardadoId))
  const list = [...first, ...more.items.filter(g => !seen.has(g.guardadoId))]
  if (list.length === 0) return null

  const confirm = async () => {
    if (!target || inFlight.current) return
    inFlight.current = true
    setPending(true)
    setError(null)
    try {
      const { outcome } = await cancelarGuardado(venueId, target.guardadoId)
      setOutcomes(m => new Map(m).set(target.guardadoId, outcome))
      toast({ title: t(`alLlegar.outcome.${outcome}`) })
      setTarget(null)
      // La caché es la memoria: la tarjeta se queda con su desenlace (sin «Cancelar») también al salir de la Bandeja y volver.
      // Sólo cambia `data`: `setQueryData` marcaría la lista como recién leída (atrasa el reloj de «Por pagar») y borraría su error.
      const query = queryClient.getQueryCache().find<ToPayResponse>({ queryKey: onlineOrderingKeys.toPay(venueId), exact: true })
      const old = query?.state.data
      const was = old?.alLlegar?.find(x => x.guardadoId === target.guardadoId)
      // Vivo = sin desenlace. Una fila de «Cargar más» no está en la caché: su vida la dicen la tarjeta y el estado local.
      const wasLive = was ? !was.desenlace : !target.desenlace && !outcomes.has(target.guardadoId)
      if (query && old && wasLive) {
        const desenlace = DESENLACE[outcome]
        query.setState({
          data: {
            ...old,
            alLlegar: was ? old.alLlegar?.map(x => (x === was ? { ...x, desenlace } : x)) : old.alLlegar,
            // La relectura forzada de abajo manda: su conteo reemplaza éste, así que no se baja dos veces.
            counts: { ...old.counts, alLlegar: Math.max(0, (old.counts.alLlegar ?? 0) - 1) },
          },
        })
      }
      // Forzada: `invalidateToPay` se salta la relectura si la última falló y la tarjeta quedaría viva.
      void queryClient.refetchQueries({ queryKey: onlineOrderingKeys.toPay(venueId) })
    } catch (e) {
      setError(serverMessage(e, t('alLlegar.cancelFailed')))
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  const closedLabel = (g: GuardadoParaCaja): string | null => {
    const local = outcomes.get(g.guardadoId)
    if (local)
      return local === 'YA_LLEGO' ? t('alLlegar.outcome.YA_LLEGO') : local === 'VENCIDO' ? t('alLlegar.vencio') : t('alLlegar.cancelado')
    if (g.desenlace === 'VENCIDO') return t('alLlegar.vencio')
    if (g.desenlace === 'CANCELADO') return t('alLlegar.cancelado')
    if (g.desenlace === 'YA_LLEGO') return t('alLlegar.outcome.YA_LLEGO')
    return null
  }

  return (
    <section className="space-y-2" data-testid="al-llegar" data-tour="online-inbox-alLlegar">
      <h2 className="text-base font-semibold">
        {t('alLlegar.title')}{' '}
        <span className="text-muted-foreground">({data.counts.alLlegar ?? list.filter(g => !g.desenlace).length})</span>
      </h2>
      {list.some(g => !g.salida) && <p className="text-xs text-muted-foreground">{t('alLlegar.help')}</p>}
      {list.some(g => g.salida) && <p className="text-xs text-muted-foreground">{t('alLlegar.helpSalida')}</p>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.map(g => {
          const closed = closedLabel(g)
          return (
            <div
              key={g.guardadoId}
              data-testid={`al-llegar-${g.guardadoId}`}
              data-pedido={g.guardadoId}
              className={`space-y-2 rounded-xl border border-input bg-card p-4 ${closed ? 'opacity-60' : ''}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-all text-2xl font-bold tracking-[0.25em]">{g.folio}</p>
                  {g.customerName && <p className="truncate text-sm font-medium">{g.customerName}</p>}
                </div>
                <p className="shrink-0 text-sm text-muted-foreground">{t('alLlegar.total', { total: Currency(g.total) })}</p>
              </div>
              <ul className="space-y-1 text-sm">
                {g.lines.map((l, i) => (
                  <li key={i}>
                    <span className="font-medium">
                      {l.quantity}× {l.name}
                    </span>
                    {(l.modifiers?.length ?? 0) > 0 && (
                      <ul className="pl-4 text-muted-foreground">
                        {l.modifiers!.map((m, j) => (
                          <li key={j}>
                            + {m.quantity > 1 ? `${m.quantity}× ` : ''}
                            {m.name}
                          </li>
                        ))}
                      </ul>
                    )}
                    {l.note && <p className="break-words pl-4 italic text-muted-foreground">{l.note}</p>}
                  </li>
                ))}
              </ul>
              {closed ? (
                <p className="text-sm font-medium text-muted-foreground">{closed}</p>
              ) : (
                // hz:a5bfc2b4:D1: un pedido para la salida de una clase dice su salida; «vale hasta» de otro día confunde.
                <p className="break-words text-sm text-muted-foreground">
                  {(g.salida && textoDeSalida(g.salida, nowServer ?? Date.parse(data.serverTime))) ||
                    t('alLlegar.valeHasta', { time: formatTime(g.valeHasta) })}
                </p>
              )}
              {!closed && canCancel && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setError(null)
                    setTarget(g)
                  }}
                >
                  {t('alLlegar.cancel')}
                </Button>
              )}
            </div>
          )
        })}
      </div>
      {more.next && (
        <Button variant="outline" className="w-full" disabled={more.loading} onClick={() => void more.loadMore()}>
          {t('folio.loadMore')}
        </Button>
      )}
      <AlertDialog open={!!target} onOpenChange={o => !o && !pending && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('alLlegar.cancel')}</AlertDialogTitle>
            <AlertDialogDescription>{t('alLlegar.cancelConfirm', { folio: target?.folio ?? '' })}</AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{t('alLlegar.cancelBack')}</AlertDialogCancel>
            <Button disabled={pending} onClick={() => void confirm()}>
              {t('alLlegar.cancelYes')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
