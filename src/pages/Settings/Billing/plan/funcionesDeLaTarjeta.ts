/**
 * Qué funciones nombra la tarjeta de un plan en «Tu plan» (founder, 26-dic: con las 25 de Pro y las 37 de Premium como etiquetas «se
 * ve horrible»). Como avoqado.io/pricing y el alta: «Todo lo de Básico, más:», unas cuantas y «y N funciones más»; la lista completa
 * va en la tabla «Ver todo lo que incluye cada plan».
 */
import { FUNCIONES_SIN_LANZAR } from '@/config/plan-comparison'

const A_LA_VISTA = 5

export interface PlanConFunciones {
  id: string
  nombre: string
  rango: number
  features: string[]
}

/** El plan más cercano hacia abajo que éste trae completo, y lo que le agrega. Sin uno, o si no agrega nada, todas las suyas. */
export function loQueAgrega(plan: PlanConFunciones, planes: PlanConFunciones[]): { hereda: string | null; codes: string[] } {
  const abajo = planes
    .filter(p => p.rango < plan.rango && p.features.length < plan.features.length && p.features.every(c => plan.features.includes(c)))
    .sort((a, b) => b.rango - a.rango)[0]
  return abajo
    ? { hereda: abajo.nombre, codes: plan.features.filter(c => !abajo.features.includes(c)) }
    : { hereda: null, codes: plan.features }
}

/** Cuáles se nombran (primero las `primero`) y cuántas quedan para «y N más». Lo que aún no se lanza cuenta, pero no se nombra. */
export function funcionesALaVista(codes: string[], primero: string[], tope = A_LA_VISTA): { visibles: string[]; resto: number } {
  const conNombre = codes.filter(c => !FUNCIONES_SIN_LANZAR.includes(c))
  const enOrden = [...primero.filter(c => conNombre.includes(c)), ...conNombre.filter(c => !primero.includes(c))]
  // «y 1 función más» ocupa lo mismo que nombrarla.
  const visibles = enOrden.slice(0, codes.length === tope + 1 ? tope + 1 : tope)
  return { visibles, resto: codes.length - visibles.length }
}
