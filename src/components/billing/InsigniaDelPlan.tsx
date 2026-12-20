import { Badge } from '@/components/ui/badge'
import { usePlanQueTrae } from '@/hooks/usePlanQueTrae'

/**
 * La insignia «en qué plan viene» de una función (Codex D1 código r2 #1): con planes libres dice el plan que de verdad la trae
 * (p. ej. «Básico»), con la oferta de hoy «Pro». Si ya ningún plan la trae, no sale: no se anuncia un plan que no la tiene.
 * `deOtraSucursal`: la pantalla no es de esta sucursal (p. ej. la de toda la organización): la oferta pública (`usePlanQueTrae`).
 */
export function InsigniaDelPlan({ code, className, deOtraSucursal }: { code: string; className?: string; deOtraSucursal?: boolean }) {
  const plan = usePlanQueTrae({ deOtraSucursal })(code)?.plan
  if (!plan) return null
  return (
    <Badge variant="outline" className={className}>
      {plan}
    </Badge>
  )
}
