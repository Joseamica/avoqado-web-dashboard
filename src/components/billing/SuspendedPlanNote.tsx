import { useQuery } from '@tanstack/react-query'
import { CreditCard } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { getVenuePlan, type PlanState } from '@/services/features.service'
import { useVenueDateTime } from '@/utils/datetime'

/**
 * Qué pasa con lo pagado de una sucursal suspendida (founder, 22-dic: suspender detiene la renovación y conserva lo pagado).
 * Sin el dato exacto (no cargó, no hay fecha) dice lo que siempre es cierto; nunca una fecha supuesta.
 */
export function suspendedPlanCopy(plan: PlanState | undefined): { key: string; date?: string } {
  if (plan?.state === 'past_due' || plan?.state === 'suspended') return { key: 'pastDue' }
  if (plan?.stripeSubscriptionId) {
    const { state, trialEndsAt, currentPeriodEnd } = plan
    if (state === 'trial' && trialEndsAt) return { key: 'trial', date: trialEndsAt }
    if (state === 'canceling' && currentPeriodEnd) return { key: 'canceling', date: currentPeriodEnd }
    if (state === 'active' && currentPeriodEnd) return { key: 'active', date: currentPeriodEnd }
  }
  return { key: 'generic' }
}

export function SuspendedPlanNote({ venueId }: { venueId: string }) {
  const { t } = useTranslation('venue')
  const { formatDate } = useVenueDateTime()
  const { data, isPending } = useQuery({
    queryKey: ['suspended-plan-note', venueId],
    queryFn: () => getVenuePlan(venueId),
    retry: false,
  })
  const copy = suspendedPlanCopy(data)

  return (
    <div
      className="flex items-start gap-3 rounded-lg border border-input bg-muted/30 p-4 text-sm text-foreground"
      data-testid="suspended-plan-note"
    >
      <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      {/* Mientras carga ya se lee lo que siempre es cierto: la ventana no espera ni salta vacía. */}
      <p aria-busy={isPending}>{t(`suspendedPlan.${copy.key}`, copy.date ? { date: formatDate(copy.date) } : {})}</p>
    </div>
  )
}
