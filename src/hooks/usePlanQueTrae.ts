import { useTranslation } from 'react-i18next'
import { TIER_ORDER } from '@/config/plan-catalog'
import { useNombresDelPlan, usePlanQueAbre } from '@/hooks/usePlanOffer'

/** Para los textos «viene en el plan X»: `plan` es el más bajo que trae la función y `planes` ese y los de arriba («Pro y Premium»). */
export type PlanQueTrae = { plan: string; planes: string } | null

/**
 * El plan que trae cada función según la versión vigente de la oferta (`usePlanQueAbre`) y su nombre (`useNombresDelPlan`).
 * `null` = ningún plan la trae: el texto lo dice, nunca recomienda un plan. Cargando o con error, el mapa de hoy.
 */
export function usePlanQueTrae(): (code: string) => PlanQueTrae {
  const planQueAbre = usePlanQueAbre()
  const nombreDelPlan = useNombresDelPlan()
  const { i18n } = useTranslation()
  return code => {
    const tier = planQueAbre(code)
    if (tier === null) return null
    const desde = TIER_ORDER.indexOf(tier)
    const arriba = (['PRO', 'PREMIUM'] as const).filter(x => TIER_ORDER.indexOf(x) >= desde).map(nombreDelPlan)
    return { plan: nombreDelPlan(tier), planes: new (Intl as any).ListFormat(i18n?.language, { style: 'long', type: 'conjunction' }).format(arriba) }
  }
}
