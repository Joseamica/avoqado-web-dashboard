import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { useDias } from '../useDias'

/** Para cuándo es, y si es hoy o ya se pasó. `pendiente`: todavía se tiene que entregar; lo cotizado, lo listo o lo cancelado no va tarde. */
export function EntregaDelEncargo({
  de,
  pendiente,
  className,
}: {
  de: { promisedOn: string | null; promisedTime: string | null }
  pendiente: boolean
  className?: string
}) {
  const { t } = useTranslation('workOrders')
  const { hoy, entrega } = useDias()
  const cuando = !pendiente || !de.promisedOn || de.promisedOn > hoy ? null : de.promisedOn === hoy ? 'today' : 'late'
  return (
    <p className={cn('text-sm', cuando === 'late' && 'text-destructive', className)}>
      <span className="md:sr-only">{t('list.columns.delivery')}: </span>
      {entrega(de)}
      {cuando && <span className="font-medium"> · {t(`list.when.${cuando}`)}</span>}
    </p>
  )
}
