import { useTranslation } from 'react-i18next'
import { TIER_ORDER } from '@/config/plan-catalog'
import { useNombresDelPlan, usePlanOffer, usePlanQueAbre } from '@/hooks/usePlanOffer'
import { useVenueTier } from '@/hooks/use-tier-feature-access'

/** Para los textos «viene en el plan X»: `plan` es el más bajo que trae la función y `planes` ese y los de arriba («Pro y Premium»). */
export type PlanQueTrae = { plan: string; planes: string } | null

/**
 * La oferta pública (sólo con una v2 vigente): Gratis y cada plan a la venta, con lo que trae; y los códigos que maneja el editor
 * (`editables`: sólo de ésos la lista dice si un plan la trae o no).
 */
export function useOfertaPublica() {
  const oferta = usePlanOffer()
  const s = oferta.estado === 'servidor' ? oferta : null
  return { planes: s?.planes?.filter(p => p.rango <= 0 || p.monthly !== null), editables: s?.featureNames }
}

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
  const aLaVenta = useOfertaPublica().planes
  const lista = (nombres: string[]) => new Intl.ListFormat(i18n?.language, { style: 'long', type: 'conjunction' }).format(nombres)
  // El mapa de hoy (las listas clásicas), para cuando no hay nada de planes libres.
  const deHoy = (code: string): PlanQueTrae => {
    const tier = planQueAbre(code)
    if (tier === null) return null
    const desde = TIER_ORDER.indexOf(tier)
    const arriba = (['PRO', 'PREMIUM'] as const).filter(x => TIER_ORDER.indexOf(x) >= desde).map(nombreDelPlan)
    return { plan: nombreDelPlan(tier), planes: lista(arriba) }
  }
  return code => {
    if (opciones?.deOtraSucursal) {
      // r4 #3: sin la oferta pública (cargando, con error o la v1), el mapa de hoy; nunca el plan que sólo compra ESTA sucursal.
      if (!aLaVenta) return deHoy(code)
      const [primero, ...resto] = aLaVenta.filter(p => p.features.includes(code)).sort((a, b) => a.rango - b.rango)
      // r4 #2: si Gratis la trae, el primero es Gratis (como /plan-tier); los demás, sólo los de pago.
      return primero
        ? { plan: primero.displayName, planes: lista([primero.displayName, ...resto.filter(p => p.rango > 0).map(p => p.displayName)]) }
        : null
    }
    const nuevo = planDeLaFuncion?.(code)
    if (nuevo === null) return null
    if (nuevo && escalera)
      return {
        plan: nuevo.nombre,
        // Codex D1 código r1 #2: el plan del negocio entra a la escalera aunque ya no se venda, en la versión de SU contrato; si no es
        // el que abre la función, no la trae (si la trajera, no habría candado) y anunciarlo mandaría a comprar lo que ya tiene.
        // r3 #4: «y los de arriba» sólo si de verdad la traen. Con la lista pública se sabe (un plan por renovar que no se vende no
        // sale, y uno de arriba que ya no la trae, tampoco); sin ella, la escalera por rango, como antes.
        planes: lista([
          nuevo.nombre,
          ...(aLaVenta
            ? aLaVenta.filter(p => p.features.includes(code)).map(p => ({ id: p.id, nombre: p.displayName, rango: p.rango }))
            : escalera
          )
            .filter(p => p.rango >= nuevo.rango && p.id !== 'FREE' && p.id !== nuevo.id && p.id !== planDelNegocio)
            .sort((a, b) => a.rango - b.rango)
            .map(p => p.nombre),
        ]),
      }
    return deHoy(code)
  }
}
