import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CircleCheck, Clock, WifiOff } from 'lucide-react'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { PanelAlert, PanelDeNegocios } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { VenueLink, type AbrirSucursal } from './VenueLink'

const DE_ENTRADA = 5
const ENLACE =
  'inline-flex min-h-10 cursor-pointer items-center gap-1.5 self-start rounded-md text-sm font-semibold hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:min-h-7'

/** Sólo se pinta con «Hoy»: fuera de hoy el SERVIDOR no revisa nada, y «Todo en orden» mentiría. */
export function PanelAlerts({
  panel,
  f,
  onRetry,
  onOpenVenue,
  onVerSinVentas,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  onRetry: () => void
  onOpenVenue?: AbrirSucursal
  /** El aviso agrupado abre la lista de sucursales por la que lleva más sin vender. */
  onVerSinVentas: () => void
}) {
  const { t } = useTranslation('businesses')
  const [todos, setTodos] = useState(false)
  const alerts = panel.alerts ?? null
  const visibles = alerts && (todos ? alerts.items : alerts.items.slice(0, DE_ENTRADA))

  const aviso = (a: PanelAlert) => {
    if (a.type === 'MANY_NO_SALES') {
      return {
        titulo: t('alerts.manyNoSales', { cuantas: a.count, total: a.of }),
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
      negocio: panel.organizations.length > 1 && panel.organizations.find(o => o.id === venue?.organizationId)?.name,
      texto: caja
        ? t('alerts.terminalOffline', { terminal: a.terminalName, desde })
        : t('alerts.noSales', { desde, dia: f.diaComparado, esperadas: f.numero(a.expected) }),
      accion: (
        <VenueLink venue={venue} destino={caja ? 'dispositivos' : 'inicio'} onOpenVenue={onOpenVenue} className={ENLACE}>
          {t(caja ? 'alerts.seeTerminal' : 'alerts.seeVenue')} <span className="sr-only">{titulo}</span>
          <ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </VenueLink>
      ),
    }
  }

  return (
    <Card role="region" aria-labelledby="panel-avisos" data-tour="panel-avisos" className="rounded-2xl border-input p-4 md:p-5">
      <div className="mb-3 flex items-center gap-2">
        <h2 id="panel-avisos" className="font-semibold">
          {t('alerts.title')}
        </h2>
        {!!alerts?.total && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground">
            {f.numero(alerts.total)}
          </span>
        )}
      </div>
      <SummaryQueryBoundary isError={!alerts} message={t('loadFailed')} retryLabel={t('retry')} onRetry={onRetry}>
        {visibles?.length === 0 && (
          <p className="flex items-center gap-2 text-sm">
            <CircleCheck aria-hidden className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {t(panel.incomplete.length ? 'alerts.allGoodRead' : 'alerts.allGood')}
          </p>
        )}
        {!!visibles?.length && (
          <ul className="divide-y divide-border">
            {visibles.map((a, i) => {
              const { titulo, negocio, texto, accion } = aviso(a)
              const caja = a.type === 'TERMINAL_OFFLINE'
              const Icono = caja ? WifiOff : Clock
              return (
                <li key={i} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      caja ? 'bg-warning-muted text-warning-foreground' : 'bg-destructive/10 text-destructive',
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
        {alerts && !todos && alerts.items.length > DE_ENTRADA && (
          <Button variant="outline" className="mt-3 h-10 w-full rounded-full" onClick={() => setTodos(true)}>
            {t('alerts.seeAll', { count: alerts.total })}
          </Button>
        )}
        {alerts && todos && alerts.total > alerts.items.length && (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('alerts.shown', { mostrados: f.numero(alerts.items.length), total: f.numero(alerts.total) })}
          </p>
        )}
      </SummaryQueryBoundary>
    </Card>
  )
}
