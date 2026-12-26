import type { GlobalInventoryMovement } from '@/services/inventory.service'
import { Currency } from '@/utils/currency'
import { isCostCorrection } from './movementReason'

type WithFolio = Pick<GlobalInventoryMovement, 'wasteReportId'>

/** ¿El renglón pertenece a una merma registrada con folio (servidor fase 1)? */
export function isFolioWaste(m: WithFolio): boolean {
  return typeof m.wasteReportId === 'string' && m.wasteReportId.length > 0
}

export type WasteCostDisplay = { kind: 'unvalued' } | { kind: 'amount'; amount: number }

/**
 * Costo de un renglón de merma CON folio: el del lote que se descontó (con signo: negativo = salió
 * valor) o «sin valorar» si no tiene costo conocido. `null` ⇒ el renglón no es merma con folio y
 * decide la lógica de siempre del Historial (spec §8: su valoración queda fuera de este trabajo).
 */
export function wasteCostDisplay(m: WithFolio & Pick<GlobalInventoryMovement, 'totalCost'>): WasteCostDisplay | null {
  if (!isFolioWaste(m)) return null
  return typeof m.totalCost === 'number' && Number.isFinite(m.totalCost) ? { kind: 'amount', amount: m.totalCost } : { kind: 'unvalued' }
}

/** «Sin existencia» del folio. El servidor lo manda SÓLO en el primer movimiento del folio. */
export function wasteUnrecordedOf(m: WithFolio & Pick<GlobalInventoryMovement, 'wasteUnrecorded'>): number | null {
  if (!isFolioWaste(m)) return null
  const n = Number(m.wasteUnrecorded)
  return m.wasteUnrecorded !== null && m.wasteUnrecorded !== undefined && Number.isFinite(n) && n > 0 ? n : null
}

/** Una entrada regalada: el SERVIDOR guardó $0 y así se enseña. «-» se queda para lo que no trae costo (hz:5b427945:D3). */
export const entroEnCero = (m: Pick<GlobalInventoryMovement, 'unitCost'>) => m.unitCost === 0

/**
 * Lo que costó un movimiento que no es merma con folio, CON SIGNO (negativo = salió valor del inventario); `null` = no trae costo («-»).
 * Lo usan la fila del Historial y su detalle: por separado, el detalle escondía el costo de un recuento que bajó (hz:19f33a0b:D3).
 */
export function importeDelMovimiento(movement: GlobalInventoryMovement): number | null {
  if (entroEnCero(movement)) return 0
  const unitCost = movement.unitCost ?? movement.cost ?? 0
  // Una corrección de costo trae su diferencia en pesos y no tiene precio por unidad.
  if (!unitCost && !isCostCorrection(movement)) return null
  return (typeof movement.totalCost === 'number' ? movement.totalCost : (movement.newStock - movement.previousStock) * unitCost) || null
}

export const conSigno = (pesos: number) => (pesos < 0 ? `−${Currency(-pesos)}` : Currency(pesos))
