import { useTranslation } from 'react-i18next'
import { SummaryQueryBoundary } from '@/components/SummaryQueryBoundary'
import { Card } from '@/components/ui/card'
import type { PanelDeNegocios } from '@/services/businessPanel.service'
import type { FormatosDelPanel } from '../formatosDelPanel'
import { negocioDe } from '../panelData'

export function PanelTopProducts({
  panel,
  f,
  onRetry,
  reintentando,
}: {
  panel: PanelDeNegocios
  f: FormatosDelPanel
  onRetry: () => void
  reintentando: boolean
}) {
  const { t } = useTranslation('businesses')
  const productos = panel.topProducts
  const deHoy = panel.period.kind === 'today'

  return (
    <Card role="region" aria-labelledby="panel-productos" className="rounded-2xl border-input p-4 md:p-5">
      <h2 id="panel-productos" className="mb-3 font-semibold">
        {t(deHoy ? 'topProducts.titleToday' : 'topProducts.title')}
      </h2>
      <SummaryQueryBoundary
        isError={!productos}
        message={t('loadFailed')}
        retryLabel={t(reintentando ? 'retrying' : 'retry')}
        onRetry={onRetry}
        isRetrying={reintentando}
      >
        {productos?.length === 0 && (
          <p className="text-sm text-muted-foreground">{t(deHoy ? 'topProducts.empty' : 'topProducts.emptyPast')}</p>
        )}
        <ol className="divide-y divide-border text-sm">
          {productos?.map(p => (
            <li key={`${p.organizationId}:${p.currency}:${p.name}`} className="flex justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="font-semibold wrap-break-word">{p.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[
                    negocioDe(panel, p.organizationId),
                    t('table.venues', { count: p.venues }),
                    t('topProducts.sold', { count: p.quantity, cantidad: f.numero(p.quantity) }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">{f.dinero(p.revenue, p.currency)}</span>
            </li>
          ))}
        </ol>
      </SummaryQueryBoundary>
    </Card>
  )
}
