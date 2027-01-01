import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CircleCheck, Clock, Package, ReceiptText, Wallet, WifiOff, type LucideIcon } from 'lucide-react'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { PanelAlert, PanelDeNegocios, PanelReviewItem } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { esAjena, negocioDe } from '../panelData'
import { avisoPorRevisar, ENLACE, enRenglones } from './porRevisar'
import { SinRevisarPorPlan } from './SinRevisarPorPlan'
import { VenueLink, type AbrirSucursal } from './VenueLink'

const DE_ENTRADA = 5
/** Los que este panel sabe decir. Uno que no está aquí lo manda un SERVIDOR más nuevo: ni sale ni cuenta. */
const ICONO: Record<(PanelAlert | PanelReviewItem)['type'], LucideIcon> = {
  NO_SALES: Clock,
  MANY_NO_SALES: Clock,
  TERMINAL_OFFLINE: WifiOff,
  CASH_SHORT_AGAIN: Wallet,
  CASH_SHORT_BY_FLOAT: Wallet,
  CASH_DIFFERENCE: Wallet,
  CASH_NOT_COUNTED: Wallet,
  VOIDS: ReceiptText,
  REFUNDS: ReceiptText,
  PRODUCTS_OUT: Package,
  SUPPLIES_OUT: Package,
}
const conocidos = <A extends { type: string }>(items: A[] = []) => items.filter(a => a.type in ICONO)

/** Sólo se pinta con «Hoy»: fuera de hoy el SERVIDOR no revisa nada, y «Todo en orden» mentiría. */
export function PanelAlerts({
  panel,
  f,
  onRetry,
  reintentando,
  onOpenVenue,
  onVerSinVentas,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  onRetry: () => void
  reintentando: boolean
  onOpenVenue?: AbrirSucursal
  /** El aviso agrupado abre la lista de sucursales por la que lleva más sin vender. */
  onVerSinVentas: () => void
}) {
  const { t } = useTranslation('businesses')
  const [todos, setTodos] = useState(false)
  // «Ver los 9» desaparece al tocarlo: el foco pasa al primer aviso nuevo.
  const primerNuevo = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (todos) primerNuevo.current?.focus()
  }, [todos])
  const { alerts, review } = panel
  const alertas = conocidos(alerts?.items)
  const porRevisar = conocidos(review?.items)
  const mostrados = alertas.length + porRevisar.length
  // El SERVIDOR manda hasta 100 de cada lista y dice cuántos son.
  const total = [alerts, review].reduce((suma, lista) => suma + (lista ? lista.total - lista.items.length : 0), mostrados)
  const sinLeer = review?.unread ?? []

  const aviso = (a: PanelAlert) => {
    if (a.type === 'MANY_NO_SALES') {
      return {
        titulo: t(f.deHoy ? 'alerts.manyNoSales' : 'alerts.manyNoSalesPast', { cuantas: a.count, total: a.of, dia: f.periodo }),
        accion: (
          <button type="button" className={ENLACE} onClick={onVerSinVentas}>
            {t('alerts.seeWhich')} <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </button>
        ),
      }
    }
    const venue = panel.venues.find(v => v.venueId === a.venueId)
    const titulo = venue?.name ?? t('alerts.unknownVenue')
    const desde = f.desde(a.since, venue?.timezone ?? f.zona)
    const caja = a.type === 'TERMINAL_OFFLINE'
    return {
      titulo,
      negocio: negocioDe(panel, venue?.organizationId),
      texto: caja
        ? t('alerts.terminalOffline', { terminal: a.terminalName, desde })
        : // Con su día, `desde` empieza con «el»: «después del vie 15 ene».
          t(f.deHoy ? 'alerts.noSales' : 'alerts.noSalesPast', { desde, dia: f.diaComparado, esperadas: f.numero(a.expected) }).replace(
            ' de el ',
            ' del ',
          ),
      accion: (
        <VenueLink
          venue={venue}
          destino={caja ? 'dispositivos' : 'inicio'}
          ajena={esAjena(panel, a.venueId)}
          onOpenVenue={onOpenVenue}
          className={ENLACE}
        >
          {t(caja ? 'alerts.seeTerminal' : 'alerts.seeVenue')} <span className="sr-only">{titulo}</span>
          <ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </VenueLink>
      ),
    }
  }

  const renglones = [
    ...alertas.map(a => ({ type: a.type, llave: undefined, ...aviso(a) })),
    ...enRenglones(porRevisar).map(a => avisoPorRevisar(a, { panel, f, t, onOpenVenue })),
  ]
  const visibles = todos ? renglones : renglones.slice(0, DE_ENTRADA)

  return (
    <Card role="region" aria-labelledby="panel-avisos" data-tour="panel-avisos" className="rounded-2xl border-input p-4 md:p-5">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="panel-avisos" className="font-semibold">
          {t('alerts.title')}
        </h2>
        {total > 0 && (
          <span
            className={cn(
              'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold',
              alertas.length ? 'bg-destructive text-destructive-foreground' : 'bg-warning-muted text-warning-foreground',
            )}
          >
            {f.numero(total)}
          </span>
        )}
      </div>
      {[!alerts && t('loadFailed'), sinLeer.map(que => t([`review.unread.${que}`, 'loadFailed'])).join(' ')].map(
        (falla, i) =>
          falla && (
            <SummaryQueryBoundary
              key={i}
              isError
              message={falla}
              retryLabel={t(reintentando ? 'retrying' : 'retry')}
              onRetry={onRetry}
              isRetrying={reintentando}
            >
              {null}
            </SummaryQueryBoundary>
          ),
      )}
      {alerts && !sinLeer.length && !total && (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck aria-hidden className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          {panel.alertsLimited
            ? t(f.deHoy ? 'alerts.allGoodSeen' : 'alerts.allGoodSeenPast', { dia: f.periodo })
            : panel.incomplete.length || panel.truncated
              ? t(f.deHoy ? 'alerts.allGoodRead' : 'alerts.allGoodReadPast', { dia: f.periodo })
              : t(f.deHoy ? 'alerts.allGood' : 'alerts.allGoodPast', { dia: f.periodo })}
        </p>
      )}
      {visibles.length > 0 && (
        <ul className="divide-y divide-border">
          {visibles.map(({ type, llave, titulo, negocio, texto, accion }, i) => {
            const Icono = ICONO[type]
            const sinVender = type === 'NO_SALES' || type === 'MANY_NO_SALES'
            return (
              <li
                key={llave ?? i}
                ref={i === DE_ENTRADA ? primerNuevo : undefined}
                tabIndex={i === DE_ENTRADA ? -1 : undefined}
                className="flex gap-3 py-3 first:pt-0 last:pb-0"
              >
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    sinVender ? 'bg-destructive/10 text-destructive' : 'bg-warning-muted text-warning-foreground',
                  )}
                >
                  <Icono aria-hidden className="h-4 w-4" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5 text-sm">
                  <p>
                    <span className="font-semibold">{titulo}</span>
                    {negocio && <span className="text-muted-foreground"> · {negocio}</span>}
                  </p>
                  {texto && <p className="text-muted-foreground">{texto}</p>}
                  {accion}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {!todos && renglones.length > DE_ENTRADA && (
        <Button variant="outline" className="mt-3 h-10 w-full rounded-full" onClick={() => setTodos(true)}>
          {t('alerts.seeAll', { count: total })}
        </Button>
      )}
      {(todos || renglones.length <= DE_ENTRADA) && total > mostrados && (
        <p className="mt-3 text-sm text-muted-foreground">
          {t('alerts.shown', { mostrados: f.numero(mostrados), total: f.numero(total) })}
        </p>
      )}
      {review && (review.withoutPlan.sales.length > 0 || review.withoutPlan.cash.length > 0) && (
        <SinRevisarPorPlan panel={panel} withoutPlan={review.withoutPlan} onOpenVenue={onOpenVenue} />
      )}
    </Card>
  )
}
