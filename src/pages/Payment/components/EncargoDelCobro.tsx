import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { cn } from '@/lib/utils'
import type { Payment } from '@/types'

/** De qué encargo es el cobro, con liga a su ficha: ahí se cobra lo que falta y se hace la devolución. Un cobro que no es de un encargo no lo lleva. */
export function EncargoDelCobro({ de, className }: { de: Pick<Payment, 'workOrder'>; className?: string }) {
  const { t } = useTranslation('payment')
  const { can } = useAccess()
  const { fullBasePath } = useCurrentVenue()
  if (!de.workOrder) return null
  const { id, folio } = de.workOrder
  const texto = t('workOrder', { folio })
  if (!can('work-orders:read')) return <span className={className}>{texto}</span>
  return (
    <Link
      to={`${fullBasePath}/work-orders/${id}`}
      // El renglón de la tabla abre el cobro al tocarlo.
      onClick={e => e.stopPropagation()}
      className={cn('whitespace-nowrap text-foreground underline underline-offset-2 hover:text-primary', className)}
    >
      {texto}
    </Link>
  )
}
