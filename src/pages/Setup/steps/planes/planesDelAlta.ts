/**
 * Planes libres D2-3: qué planes nuevos enseña «Elige tu plan» del alta, en qué orden, cuál abrió la liga y si la liga ya no abre nada.
 * Puro. Sólo con la v2 que COBRA (`versionQueCobra` = la del progreso, que con el interruptor apagado cotiza la v1): así un negocio
 * nunca ve una tarjeta que el SERVIDOR le negaría (`PLANES_LIBRES_APAGADO`). Pro y Premium siguen por `activate-plan`.
 */
import type { OfertaDePlanes } from '@/hooks/usePlanOffer'
import type { PlanPublico } from '@/services/planOffer.service'

/** Un plan nuevo tiene uno de dos caminos (`problemaDeLaPrueba`, `problemasDeLaOfertaV2.ts:162` del SERVIDOR). */
export type PlanNuevo = PlanPublico & { camino: 'PRUEBA_LOCAL' | 'COMPRA' }

const CLASICOS = ['PRO', 'PREMIUM']

function caminoDe(p: PlanPublico): PlanNuevo['camino'] | null {
  if (p.id === 'FREE' || CLASICOS.includes(p.id) || !p.monthly) return null
  if (p.requiresCard) return p.trialDays === 0 ? 'COMPRA' : null
  return (p.trialDays ?? 0) >= 1 ? 'PRUEBA_LOCAL' : null
}

const planesQueCobran = (o: OfertaDePlanes | null, version: number) =>
  o?.estado === 'servidor' && o.offerVersion === version && Array.isArray(o.planes) ? o.planes : null

export function planesDelAlta(args: {
  global: OfertaDePlanes
  conLiga: OfertaDePlanes | null
  versionQueCobra: number | null
  liga: string | null
}): { nuevos: PlanNuevo[]; orden: string[]; deLaLiga: string | null; ligaMuerta: boolean } {
  const vacio = { nuevos: [], orden: [], deLaLiga: null, ligaMuerta: false }
  if (args.versionQueCobra == null) return vacio
  const global = planesQueCobran(args.global, args.versionQueCobra)
  if (!global) return vacio
  // Con liga, la lista con ella manda en cuanto llega (de la misma versión); mientras, la global, sin aviso ni «Para ti».
  const conLiga = args.liga ? planesQueCobran(args.conLiga, args.versionQueCobra) : null
  const planes = conLiga ?? global
  const publicos = new Set(global.map(p => p.id))
  const deLaLiga = conLiga ? (conLiga.find(p => !publicos.has(p.id) && p.id !== 'FREE')?.id ?? null) : null

  const nuevos = planes.flatMap(p => {
    const camino = caminoDe(p)
    return camino ? [{ ...p, camino }] : []
  })
  const enElAlta = new Set([...CLASICOS, ...nuevos.map(p => p.id)])
  const orden = [...planes]
    .filter(p => enElAlta.has(p.id))
    .sort((a, b) => a.rango - b.rango)
    .map(p => p.id)
  return { nuevos, orden, deLaLiga, ligaMuerta: !!conLiga && !deLaLiga }
}
