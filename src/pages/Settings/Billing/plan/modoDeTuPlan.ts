// Planes libres D3a: qué «Tu plan» se pinta (Codex d3 plan r1 #6, r2 H5). Manda `modoDelPlan` del SERVIDOR.
import type { PlanQueAbreLaFuncion } from '@/hooks/use-tier-feature-access'
import type { FeatureGrid } from '@/services/hybridBilling.service'
import type { PlanPublico } from '@/services/planOffer.service'

/**
 * CLASICO: la página de hoy. LIBRES: la de los planes libres. CARGANDO: el SERVIDOR dijo LIBRES y falta leer una pieza.
 * SIN_DATOS: el aviso «No pudimos cargar tus planes», sin ningún botón de compra (ni el clásico).
 */
export type ModoDeTuPlan = 'CLASICO' | 'LIBRES' | 'CARGANDO' | 'SIN_DATOS'

export function modoDeTuPlan(e: {
  plan: { modoDelPlan?: unknown; botones?: unknown; planId?: unknown }
  grid: FeatureGrid | undefined
  escalera: PlanQueAbreLaFuncion[] | undefined
  /** `planes` de la oferta pública (de ahí sale Gratis). */
  planesPublicos: PlanPublico[] | undefined
  /** La cuadrícula, la escalera o la oferta todavía se están leyendo. */
  cargando: boolean
  /** La escalera que hay (quizá de la caché) se está volviendo a leer. */
  escaleraReleyendo?: boolean
}): ModoDeTuPlan {
  const { modoDelPlan, botones } = e.plan
  // Un SERVIDOR viejo (o con el interruptor apagado) no manda ninguno de los dos: la página de hoy.
  if (modoDelPlan === 'CLASICO' || (modoDelPlan === undefined && botones === undefined)) return 'CLASICO'
  // DESCONOCIDO (la oferta no se pudo leer), un modo nuevo, o LIBRES sin sus botones: nunca la página de hoy.
  if (modoDelPlan !== 'LIBRES' || !Array.isArray(botones)) return 'SIN_DATOS'
  // Codex d3a r2 #5: sin la llave `planId` la respuesta llegó a medias (`planId: null` sí vale: el Básico híbrido de antes).
  if (!('planId' in e.plan)) return 'SIN_DATOS'
  if (e.cargando) return 'CARGANDO'
  if (!e.grid?.planesDeLaOferta || e.grid.versionesCompletas === false) return 'SIN_DATOS'
  if (!e.escalera?.length || !e.planesPublicos) return 'SIN_DATOS'
  // Gratis sale de la oferta pública: si la escalera lo trae y la oferta no, falta una pieza.
  const publicos = e.planesPublicos
  if (e.escalera.some(p => p.rango <= 0 && !publicos.some(q => q.id === p.id))) return 'SIN_DATOS'
  // Codex d3a r2 #4: la escalera y los precios se leen aparte y pueden ser de versiones distintas: todo plan con precio debe estar en la
  // escalera (si no, la tabla lo omitiría). Al revés sí vale: un plan retirado sigue en la escalera sin precio («No está a la venta»).
  const enLaEscalera = new Set(e.escalera.filter(p => p.rango > 0).map(p => p.id))
  const conPrecio = Object.keys(e.grid.planesDeLaOferta).map(llave => llave.replace(/:YEARLY$/, ''))
  if (conPrecio.some(id => !enLaEscalera.has(id))) return e.escaleraReleyendo ? 'CARGANDO' : 'SIN_DATOS'
  return 'LIBRES'
}
