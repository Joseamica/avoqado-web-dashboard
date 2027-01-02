import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { Currency } from '@/utils/currency'
import { useDias } from '../useDias'

/** Lo que debe quien ya se lo llevó y qué día lo paga. Vencido va en rojo y con la palabra; el mismo día, el de la sucursal, todavía no vence. */
export function LoQueDebe({
  remaining,
  dueOn,
  month,
  className,
}: {
  /** Sin él sólo se dice el día: donde el saldo ya tiene su columna. */
  remaining?: number
  dueOn?: string | null
  month?: 'long'
  className?: string
}) {
  const { t } = useTranslation('workOrders')
  const { hoy, dia } = useDias()
  const vencio = !!dueOn && dueOn < hoy
  return (
    <p className={cn(vencio && 'text-destructive', className)}>
      {[
        remaining !== undefined && t('detail.money.owes', { amount: Currency(remaining) }),
        dueOn && t(vencio ? 'detail.money.overdue' : 'detail.money.due', { date: dia(dueOn, month) }),
      ]
        .filter(Boolean)
        .join(' · ')}
    </p>
  )
}
