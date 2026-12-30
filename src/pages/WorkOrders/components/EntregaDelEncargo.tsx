import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { RenglonDeLista } from '@/types/workOrder'
import { useDias } from '../useDias'

/** Para cuándo es, y si es hoy o ya va tarde: eso lo dice el SERVIDOR. */
export function EntregaDelEncargo({
  de,
  className,
}: {
  de: Pick<RenglonDeLista, 'promisedOn' | 'promisedTime' | 'when'>
  className?: string
}) {
  const { t } = useTranslation('workOrders')
  const { entrega } = useDias()
  return (
    <p className={cn('text-sm', de.when === 'late' && 'text-destructive', className)}>
      <span className="md:sr-only">{t('list.columns.delivery')}: </span>
      {/* «Sin fecha» si va sola; en el celular sigue a «Entrega: ». */}
      <span className="inline-block md:first-letter:uppercase">{entrega(de)}</span>
      {de.when && <span className="font-medium"> · {t(`list.when.${de.when}`)}</span>}
    </p>
  )
}
