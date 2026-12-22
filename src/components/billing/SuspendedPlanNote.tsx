import { useQuery } from '@tanstack/react-query'
import { CreditCard } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { getVenuePlan, type PlanState } from '@/services/features.service'
import { useVenueDateTime } from '@/utils/datetime'

/**
 * Qué pasa con lo pagado de una sucursal suspendida (founder, 22-dic: suspender detiene la renovación y conserva lo pagado).
 * Da una fecha sólo si es segura: del plan que hoy se paga, sin nada atorado y todavía por venir. En lo demás (deuda, regalado, no
 * cargó) dice lo que siempre es cierto: una suspendida ya no recibe los avisos de Stripe y su deuda guardada puede estar vieja.
 */
export function suspendedPlanCopy(plan: PlanState | undefined, ahora = Date.now()): { key: string; date?: string } {
  const con = (key: string, date?: string | null) => (date && Date.parse(date) > ahora ? { key, date } : { key: 'generic' })
  if (!plan) return con('generic')
  const contrato = plan.origin?.kind === 'CONTRACT' ? plan.origin : plan.basicPlan
  if (contrato) {
    if ('paymentIssue' in contrato && contrato.paymentIssue) return con('generic')
    return contrato.cancelAt ? con('canceling', contrato.cancelAt) : con('active', contrato.currentPeriodEnd)
  }
  if (!plan.stripeSubscriptionId || plan.origin?.kind === 'NONE') return con('generic')
  if (plan.state === 'trial') return con('trial', plan.trialEndsAt)
  if (plan.state === 'canceling' || plan.state === 'active') return con(plan.state, plan.currentPeriodEnd)
  return con('generic')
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
