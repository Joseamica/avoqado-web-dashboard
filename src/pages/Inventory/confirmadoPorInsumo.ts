import type { PurchaseOrder } from '@/services/purchaseOrder.service'
import { convertirUnidad } from './recipeUnits'

/**
 * La columna «Confirmado» de Ingredientes: lo que falta por llegar de cada insumo en las órdenes de compra, en la unidad DEL INSUMO.
 * Con presentación, lo pedido está en cajas y `presentationFactor` dice cuánto trae cada una; sin ella, se convierte la unidad del
 * renglón. Antes se sumaba tal cual y 50 cajas de 22 kg salían como 50 kg (hz:5e629f81:D3).
 *
 * Cuenta lo mismo que «ya pedido» del SERVIDOR (`purchaseOrderOnOrder.service.ts`): ni lo dañado, ni lo que no se tramitará, ni lo que
 * llegó de más. Un renglón en una unidad que no se puede convertir suma 0: el SERVIDOR tampoco deja recibirlo.
 */
export function confirmadoPorInsumo(ordenes: Pick<PurchaseOrder, 'items'>[]): Map<string, number> {
  const confirmado = new Map<string, number>()
  for (const item of ordenes.flatMap(o => o.items)) {
    // Un renglón de mercancía de reventa no trae insumo: acumularlo contaminaría la clave `undefined`.
    if (!item.rawMaterialId || item.receiveStatus === 'DAMAGED' || item.receiveStatus === 'NOT_PROCESSED') continue
    // Los Decimal de Prisma llegan como texto.
    const falta = Math.max(0, Number(item.quantityOrdered) - Number(item.quantityReceived))
    const enSuUnidad = item.presentationFactor
      ? falta * Number(item.presentationFactor)
      : (convertirUnidad(falta, item.unit, item.rawMaterial?.unit ?? item.unit) ?? 0)
    confirmado.set(item.rawMaterialId, (confirmado.get(item.rawMaterialId) ?? 0) + enSuUnidad)
  }
  // Una sola vez y a los 2 decimales que se pintan: el filtro por rango compara el número que se ve.
  for (const [id, suma] of confirmado) confirmado.set(id, Math.round(suma * 100) / 100)
  return confirmado
}
