/**
 * Planes libres D2-3: qué planes nuevos enseña «Elige tu plan» del alta, en qué orden, cuál abrió la liga y si la liga ya no abre nada.
 * Puro. Sólo con el interruptor del SERVIDOR prendido y la v2 que COBRA (`versionQueCobra` = la del progreso): así un negocio nunca
 * ve una tarjeta que el SERVIDOR le negaría (`PLANES_LIBRES_APAGADO`). Pro y Premium siguen por `activate-plan`.
 */
import type { OfertaDePlanes } from '@/hooks/usePlanOffer'
import type { PlanPublico } from '@/services/planOffer.service'
import type { PlanDeComparacion } from '@/config/plan-comparison'

/** Un plan nuevo tiene uno de dos caminos (`problemaDeLaPrueba`, `problemasDeLaOfertaV2.ts:162` del SERVIDOR). */
export type PlanNuevo = PlanPublico & { camino: 'PRUEBA_LOCAL' | 'COMPRA' }

const CLASICOS = ['PRO', 'PREMIUM']

function caminoDe(p: PlanPublico): PlanNuevo['camino'] | null {
  if (p.id === 'FREE' || CLASICOS.includes(p.id) || !p.monthly) return null
  if (p.requiresCard) return p.trialDays === 0 ? 'COMPRA' : null
  return (p.trialDays ?? 0) >= 1 ? 'PRUEBA_LOCAL' : null
}

const servidor = (o: OfertaDePlanes | null) => (o?.estado === 'servidor' ? o : null)
const planesQueCobran = (o: OfertaDePlanes | null, version: number) =>
  servidor(o)?.offerVersion === version && Array.isArray(servidor(o)?.planes) ? servidor(o)!.planes! : null

export type ResultadoDelAlta = {
  nuevos: PlanNuevo[]
  orden: string[]
  deLaLiga: string | null
  ligaMuerta: boolean
  /** Las columnas de «Comparar planes»: las tarjetas, en su orden (Codex D2 plan r1 #10). Vacía = la comparación de hoy. */
  comparar: PlanDeComparacion[]
  /** El progreso y una oferta ya leída son de versiones distintas: se releen las tres y, mientras, nada nuevo (r1 #7, r2 #4). */
  desfase: boolean
  /** La v2 que cobra se leyó: sus tarjetas y sus columnas mandan, aunque no quede ningún plan de pago (Codex D2 código r1 #6). */
  activa: boolean
  /** La oferta (o la de la liga) no se pudo leer: el alta lo dice con «Reintentar», nunca como «no hay planes nuevos» (r1 #5). */
  sinLectura: boolean
  /** La oferta (o la de la liga) todavía no llega: ni tarjetas ni columnas de antes mientras tanto (Codex D2 código r2 #5). */
  cargando: boolean
}

/**
 * `listos`: el interruptor del SERVIDOR (`progress.planesLibresListos`). El número de la versión no lo dice (decisión 8: la v2 vigente
 * manda aunque se apague, Codex D2 plan r1 #6); apagado, el alta de hoy: ni tarjetas nuevas, ni «Para ti», ni aviso de liga (r2 #3).
 */
export function planesDelAlta(args: {
  global: OfertaDePlanes
  conLiga: OfertaDePlanes | null
  versionQueCobra: number | null
  liga: string | null
  listos: boolean
}): ResultadoDelAlta {
  const vacio: ResultadoDelAlta = {
    nuevos: [],
    orden: [],
    deLaLiga: null,
    ligaMuerta: false,
    comparar: [],
    desfase: false,
    activa: false,
    sinLectura: false,
    cargando: false,
  }
  if (!args.listos || args.versionQueCobra == null) return vacio
  const otraVersion = (o: OfertaDePlanes | null) => {
    const leida = servidor(o)
    return !!leida && leida.offerVersion != null && leida.offerVersion !== args.versionQueCobra
  }
  if (otraVersion(args.global) || (args.liga && otraVersion(args.conLiga))) return { ...vacio, desfase: true }
  if (args.global.estado === 'sinDato' || (args.liga && args.conLiga?.estado === 'sinDato')) return { ...vacio, sinLectura: true }
  if (args.global.estado === 'cargando' || (args.liga && args.conLiga?.estado === 'cargando')) return { ...vacio, cargando: true }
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
  // El de la liga, primero: quien llega del anuncio en su celular lo ve sin bajar. Los demás, por rango.
  const tarjetas = [...planes]
    .filter(p => enElAlta.has(p.id))
    .sort((a, b) => Number(b.id === deLaLiga) - Number(a.id === deLaLiga) || a.rango - b.rango)
  return {
    nuevos,
    orden: tarjetas.map(p => p.id),
    deLaLiga,
    ligaMuerta: !!conLiga && !deLaLiga,
    comparar: tarjetas.map(p => ({ id: p.id, nombre: p.displayName, features: p.features, usuarios: p.usuarios })),
    desfase: false,
    activa: true,
    sinLectura: false,
    cargando: false,
  }
}
