import { useTranslation } from 'react-i18next'
import type { EtapaVista, FichaVista } from '@/types/workOrder'

/** Las piezas de lo aprobado y en qué etapa va cada una. */
export function Piezas({ items, etapas }: { items: FichaVista['items']; etapas: EtapaVista[] }) {
  const { t } = useTranslation('workOrders')
  // Los ajustes sólo traen las etapas que se usan: la que falta está archivada.
  const etapaDe = ({ ready, stageId }: FichaVista['items'][number]) => {
    if (ready) return t('detail.pieces.ready')
    if (!stageId) return t('detail.pieces.noStage')
    return etapas.find(e => e.id === stageId)?.name ?? t('detail.pieces.archived')
  }
  return (
    <section aria-label={t('detail.pieces.title')} className="rounded-2xl border border-input bg-card p-4 md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-base font-semibold">{t('detail.pieces.title')}</h2>
        <p className="text-sm text-muted-foreground">
          {t('detail.pieces.progress', { ready: items.filter(p => p.ready).length, total: items.length })}
        </p>
      </div>
      <ul className="mt-3 flex flex-col divide-y divide-border text-sm">
        {items.map(p => (
          <li key={p.id} className="flex items-baseline justify-between gap-4 py-3">
            <span className="min-w-0 break-words font-medium">{p.title}</span>
            <span className="shrink-0 text-right">{etapaDe(p)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
