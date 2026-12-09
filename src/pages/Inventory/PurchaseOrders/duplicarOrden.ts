import { PurchaseOrderStatus, type PurchaseOrder } from '@/services/purchaseOrder.service'

/**
 * La única regla de «¿se pueden editar sus renglones?»: borrador o rechazada. La usan «Editar» del detalle y el del menú de la
 * lista (D8, hz:b269897f:D8). «Editar tarifas» tiene otra (admite también enviada) y no pasa por aquí.
 */
export const puedeEditarRenglones = (order: Pick<PurchaseOrder, 'status'>) =>
  order.status === PurchaseOrderStatus.DRAFT || order.status === PurchaseOrderStatus.REJECTED

/**
 * Lo que «Duplicar» le pasa al asistente, igual desde la lista que desde la orden. Antes cada pantalla armaba su
 * copia y se les iban campos distintos (D49: la presentación del renglón; la lista, además, la dirección de envío).
 * Siempre se arma con la orden recién leída por su id: `rawMaterial` y `product` llevan su IVA de compra vigente
 * (`ivaCompra`, `ivaCompraTraducido`), también si el artículo ya está inactivo.
 */
export const datosParaDuplicar = (po: PurchaseOrder) => ({
  supplierId: po.supplierId,
  supplier: po.supplier,
  // Los DOS ids: con sólo rawMaterialId, duplicar una orden de tienda perdía sus renglones de mercancía.
  items: po.items.map(item => ({
    rawMaterialId: item.rawMaterial?.id,
    productId: item.product?.id,
    rawMaterial: item.rawMaterial,
    product: item.product,
    quantityOrdered: item.quantityOrdered,
    unit: item.unit,
    unitPrice: item.unitPrice,
    // Cantidad y precio van EN la presentación: sin ella, «2 cajas de 12» se copiaba como 2 piezas.
    presentationName: item.presentationName,
  })),
  taxRate: po.taxRate,
  commissionRate: po.commissionRate,
  notes: po.notes,
  shippingAddressType: po.shippingAddressType,
  shippingAddress: po.shippingAddress,
  shippingCity: po.shippingCity,
  shippingState: po.shippingState,
  shippingZipCode: po.shippingZipCode,
})
