import { cerradoDelRenglon, nombreDelRenglon, objetivoDelRenglon, type PurchaseOrder } from '@/services/purchaseOrder.service'

/**
 * El CSV de una orden, igual desde la ficha que desde la lista (antes cada pantalla armaba el suyo). El importe del renglón es el
 * que guardó el SERVIDOR (`item.total`): recalcular cantidad × precio descuadraba un centavo tras «Cerrar lo que falta»
 * (hz:5e629f81:D1). Los totales van bajo la columna «Total».
 */
export function csvDeLaOrden(
  order: Pick<PurchaseOrder, 'subtotal' | 'taxAmount' | 'total'>,
  items: PurchaseOrder['items'],
  encabezadoCerrada: string,
  /** Sin «Ver costos» el archivo trae los mismos renglones, sin los importes (hz:e255fb63:D1). */
  veCostos = true,
): string {
  const rows = items.map(item => [
    // Sin protección, exportar una orden con mercancía de reventa tiraba TypeError y no se generaba ningún archivo.
    nombreDelRenglon(item, 'N/A'),
    objetivoDelRenglon(item)?.sku || 'N/A',
    item.quantityOrdered,
    cerradoDelRenglon(item),
    ...(veCostos ? [item.unitPrice, item.total] : []),
  ])
  return [
    ['Item', 'SKU', 'Quantity', encabezadoCerrada, ...(veCostos ? ['Unit Price', 'Total'] : [])].join(','),
    ...rows.map(row => row.join(',')),
    ...(veCostos ? ['', `Subtotal,,,,,${order.subtotal}`, `Tax,,,,,${order.taxAmount}`, `Total,,,,,${order.total}`] : []),
  ].join('\n')
}
