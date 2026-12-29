import { useTranslation } from 'react-i18next'
import { Loader2, Plus } from 'lucide-react'
import { BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { useWorkOrderList } from '@/hooks/use-work-orders'
import { falloDeCarga, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'

const CAJA = 'flex flex-col items-center gap-3 rounded-2xl border border-dashed border-input px-4 py-16 text-center'

export function Cargando() {
  const { t } = useTranslation('workOrders')
  return (
    <div className="flex justify-center py-16" role="status" aria-label={t('list.loading')}>
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  )
}

export function NoCargo({ query }: { query: EstadoDeCarga }) {
  const { t } = useTranslation(['workOrders', 'common'])
  return (
    <div role="alert" className={CAJA}>
      <p className="font-medium">{t(esSinPermiso(query.error) ? 'common:loadFailure.forbidden' : 'list.error')}</p>
      <BotonReintentar query={query} />
    </div>
  )
}

/**
 * Nada que enseñar. No es lo mismo un negocio que nunca ha tenido un encargo que uno que hoy no tiene ninguno así: si no se sabe, se le pregunta al
 * SERVIDOR. `texto`: lo que se dice si sí ha tenido. `sinDuda`: ya se sabe que ha tenido, o lo que está vacío es una búsqueda.
 */
export function SinEncargos({
  venueId,
  texto,
  sinDuda,
  salida,
  onCrear,
}: {
  venueId: string
  texto: string
  sinDuda: boolean
  salida?: { texto: string; onClick: () => void }
  onCrear?: () => void
}) {
  const { t } = useTranslation('workOrders')
  const todos = useWorkOrderList(sinDuda ? undefined : venueId, { view: 'all' })
  const cuantos = todos.data?.pages[0].total
  if (!sinDuda && cuantos === undefined && !falloDeCarga(todos)) return <Cargando />
  if (cuantos === 0)
    return (
      <div className={CAJA}>
        <p className="font-medium">{t('list.empty.none')}</p>
        <p className="max-w-md text-sm text-muted-foreground">{t('list.empty.hint')}</p>
        {onCrear && (
          <Button type="button" onClick={onCrear} data-tour="work-order-new-empty">
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('list.new')}
          </Button>
        )}
      </div>
    )
  return (
    <div className={CAJA}>
      <p className="max-w-full break-words font-medium">{texto}</p>
      {salida && (
        <Button type="button" variant="outline" size="sm" onClick={salida.onClick}>
          {salida.texto}
        </Button>
      )}
    </div>
  )
}
