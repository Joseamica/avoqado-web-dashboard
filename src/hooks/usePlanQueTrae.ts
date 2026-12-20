import { useTranslation } from 'react-i18next'
import { TIER_ORDER } from '@/config/plan-catalog'
import { useNombresDelPlan, usePlanOffer, usePlanQueAbre } from '@/hooks/usePlanOffer'
import { useVenueTier } from '@/hooks/use-tier-feature-access'

/** Para los textos «viene en el plan X»: `plan` es el más bajo que trae la función y `planes` ese y los de arriba («Pro y Premium»). */
export type PlanQueTrae = { plan: string; planes: string } | null

/**
 * El plan que trae cada función según la versión vigente de la oferta (`usePlanQueAbre`) y su nombre (`useNombresDelPlan`).
 * `null` = ningún plan la trae: el texto lo dice, nunca recomienda un plan. Cargando o con error, el mapa de hoy.
 *
 * `deOtraSucursal` (Codex D1 código r2 #3): el texto habla de OTRA sucursal (Pago al personal › Sedes). El mapa de /plan-tier es de
 * ESTA sucursal (incluye lo que sólo ella compra, como la versión de su contrato), así que manda la oferta pública: el primer plan a
 * la venta que trae la función y los que también la traen. Sin lista pública (la v1), el mapa de hoy.
 */
export function usePlanQueTrae(opciones?: { deOtraSucursal?: boolean }): (code: string) => PlanQueTrae {
  const planQueAbre = usePlanQueAbre()
  const nombreDelPlan = useNombresDelPlan()
  const { i18n } = useTranslation()
  // Planes libres: con una v2, /plan-tier dice qué plan trae la función y su escalera. `?.`: varias pruebas simulan el gancho a medias.
  const { planDeLaFuncion, escalera, planDelNegocio } = useVenueTier()
  const oferta = usePlanOffer()
  const publicos = opciones?.deOtraSucursal && oferta.estado === 'servidor' ? oferta.planes : undefined
  const lista = (nombres: string[]) => new Intl.ListFormat(i18n?.language, { style: 'long', type: 'conjunction' }).format(nombres)
  return code => {
    if (publicos) {
      const conLaFuncion = publicos
        .filter(p => p.rango > 0 && p.monthly !== null && p.features.includes(code))
        .sort((a, b) => a.rango - b.rango)
      return conLaFuncion.length ? { plan: conLaFuncion[0].displayName, planes: lista(conLaFuncion.map(p => p.displayName)) } : null
    }
    const nuevo = planDeLaFuncion?.(code)
    if (nuevo === null) return null
    if (nuevo && escalera)
      return {
        plan: nuevo.nombre,
        // Codex D1 código r1 #2: el plan del negocio entra a la escalera aunque ya no se venda, en la versión de SU contrato; si no es
        // el que abre la función, no la trae (si la trajera, no habría candado) y anunciarlo mandaría a comprar lo que ya tiene.
        planes: lista(
          escalera
            .filter(p => p.rango >= nuevo.rango && p.id !== 'FREE' && (p.id === nuevo.id || p.id !== planDelNegocio))
            .map(p => p.nombre),
        ),
      }
    const tier = planQueAbre(code)
    if (tier === null) return null
    const desde = TIER_ORDER.indexOf(tier)
    const arriba = (['PRO', 'PREMIUM'] as const).filter(x => TIER_ORDER.indexOf(x) >= desde).map(nombreDelPlan)
    return { plan: nombreDelPlan(tier), planes: lista(arriba) }
  }
}
