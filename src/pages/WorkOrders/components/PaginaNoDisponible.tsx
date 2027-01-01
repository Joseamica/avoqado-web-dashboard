import { useTranslation } from 'react-i18next'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { falloDeCarga, reintentarSirve, type EstadoDeCarga } from '@/lib/falloDeCarga'

/** El SERVIDOR no ofrece Encargos, o no se pudo saber: la dirección directa lo dice sin nombrarla. `detalle`: por dónde seguir. */
export function PaginaNoDisponible({ query, detalle }: { query: EstadoDeCarga; detalle: string }) {
  const { t } = useTranslation('workOrders')
  const seCayo = falloDeCarga(query) && reintentarSirve(query.error)
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">{t('unavailable.title')}</h1>
      <p className="text-sm text-muted-foreground">{seCayo ? t('unavailable.loadError') : detalle}</p>
      {seCayo && <BotonReintentar query={query} />}
    </div>
  )
}
