import { SUMMARY_LOSS_ACTION_REASON, newWasteKey } from '@/lib/inventoryWaste'
import { aMilesimas } from '@/lib/existencia'
import { aCentavos } from '@/utils/currency'
import type { AdjustInventoryStockDto } from '@/services/inventory.service'

/** Acciones del editor rápido de existencias de un producto en «Resumen de existencias». */
export type SummaryStockAction = 'RECEIVE' | 'COUNT' | 'LOSS' | 'DAMAGE' | 'THEFT' | 'RETURN'

// Textos que el kardex ya guardaba para estas acciones: se conservan para no cambiar lo que no es merma.
const REASON_TEXT = { RECEIVE: 'Stock Received', RETURN: 'Customer Return', COUNT: 'Physical Count' } as const

/** Daño, Robo y Pérdida son merma. Las demás acciones siguen el camino de siempre. */
export function isSummaryLossAction(action: SummaryStockAction): action is 'LOSS' | 'DAMAGE' | 'THEFT' {
  return action === 'LOSS' || action === 'DAMAGE' || action === 'THEFT'
}

/**
 * ¿La cantidad tecleada deja guardar? Misma regla que el editor ya aplicaba (un recuento acepta 0,
 * lo demás exige cantidad), ahora también dentro de `handleSave`: una merma de 0 no es merma —
 * `-Math.abs(0)` viaja como 0, el servidor no la manda al libro de merma (exige cantidad NEGATIVA)
 * sino al ajuste viejo, que escribe un movimiento de 0 sin folio y cada reintento suma otra fila.
 */
export function isSummaryAmountValid(action: SummaryStockAction, amount: string): boolean {
  if (amount === '') return false
  const n = parseFloat(amount) || 0
  // A milésimas, como se guarda: 0.0004 es 0, y recibirlo cambiaba el costo sin sumar nada (hz:19f33a0b:D5).
  return action === 'COUNT' ? n >= 0 : aMilesimas(n) > 0
}

/** Cantidad × costo como los guarda el SERVIDOR (milésimas y centavos), en enteros: 0.7 × 10.35 da 7.244999999999999 y son $7.25 (hz:19f33a0b:D4). */
export const costoTotal = (cantidad: number, costo: number) => (Math.round(aMilesimas(cantidad) * 1000) * Math.round(aCentavos(costo) * 100)) / 100_000

/**
 * Cuerpo de adjust-stock para una acción del «Resumen de existencias».
 *
 * 🔴 Daño, Robo y Pérdida son MERMA: cantidad NEGATIVA, código de motivo y folio. «Pérdida» mandaba
 * la cantidad POSITIVA y el servidor la SUMABA a la existencia (`increment`), defecto medido el
 * 22-sep-2026. El folio viaja en el cuerpo: si `src/api.ts` reintenta solo ante un error de red, el
 * servidor reconoce el reintento y no descuenta dos veces.
 */
export function buildSummaryAdjustment(
  action: SummaryStockAction,
  quantity: number,
  extras: { unitCost?: number; supplier?: string } = {},
  makeKey: () => string = newWasteKey,
): AdjustInventoryStockDto {
  if (isSummaryLossAction(action)) {
    return { type: 'LOSS', quantity: -Math.abs(quantity), reasonCode: SUMMARY_LOSS_ACTION_REASON[action], idempotencyKey: makeKey() }
  }
  if (action === 'RECEIVE' || action === 'RETURN') {
    return { type: 'PURCHASE', quantity: Math.abs(quantity), reason: REASON_TEXT[action], unitCost: extras.unitCost, supplier: extras.supplier }
  }
  // COUNT: el total contado; la diferencia la saca `recontar` (`useAjusteUnaSolaVez`) contra lo que enseñaba la pantalla.
  // Sin costo ni proveedor: sus campos no se ven al contar, y un −1 que quedó escrito en «Recibidas» hacía que el SERVIDOR lo rechazara.
  return { type: 'COUNT', quantity, reason: REASON_TEXT.COUNT }
}
