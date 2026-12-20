import { Badge } from '@/components/ui/badge'
import { usePlanQueTrae } from '@/hooks/usePlanQueTrae'

/**
 * La insignia «en qué plan viene» de una función (Codex D1 código r2 #1): con planes libres dice el plan que de verdad la trae
 * (p. ej. «Básico»), con la oferta de hoy «Pro». Si ya ningún plan la trae, no sale: no se anuncia un plan que no la tiene.
 */
export function InsigniaDelPlan({ code, className }: { code: string; className?: string }) {
  const plan = usePlanQueTrae()(code)?.plan
  if (!plan) return null
  return (
    <Badge variant="outline" className={className}>
      {plan}
    </Badge>
  )
}
