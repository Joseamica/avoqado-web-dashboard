import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { EtapaVista, FichaVista } from '@/types/workOrder'
import { MoverA } from '../tablero/MoverA'

type Pieza = FichaVista['items'][number]

/** Las piezas de lo aprobado y en qué etapa va cada una. Sin `onMover` sólo se leen. */
export function Piezas({
  items,
  etapas,
  onMover,
  apagado,
  moviendo,
  espera,
  conAviso,
  aviso,
}: {
  items: Pieza[]
  etapas: EtapaVista[]
  /** `a`: el id de la etapa o `'ready'`. */
  onMover?: (pieza: Pieza, a: string, nombre: string) => void
  apagado: boolean
  /** La que va en camino, y lo que dice mientras tanto. */
  moviendo?: string
  espera: string
  /** La que no se pudo mover, y por qué. Va junto a ella: arriba de la página no se vería en un teléfono. */
  conAviso?: string
  aviso: ReactNode
}) {
  const { t } = useTranslation('workOrders')
  // Los ajustes sólo traen las etapas que se usan: la que falta está archivada.
  const etapaDe = ({ ready, stageId }: Pieza) => {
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
          <li key={p.id} className="flex flex-col gap-3 py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 break-words">
                <p className="font-medium">{p.title}</p>
                <p className="text-muted-foreground">{etapaDe(p)}</p>
              </div>
              {onMover && (
                <div className="shrink-0">
                  <MoverA
                    pieza={p}
                    etapas={etapas}
                    ocupado={moviendo === p.id && espera}
                    apagado={apagado}
                    onElegir={(a, nombre) => onMover(p, a, nombre)}
                  />
                </div>
              )}
            </div>
            {conAviso === p.id && aviso}
          </li>
        ))}
      </ul>
    </section>
  )
}
