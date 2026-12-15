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
    // A milésimas, como la existencia: sin el ruido del flotante, el filtro por rango incluye su propio tope.
    const suma = (confirmado.get(item.rawMaterialId) ?? 0) + enSuUnidad
    confirmado.set(item.rawMaterialId, Math.round(suma * 1000) / 1000)
  }
  return confirmado
}
