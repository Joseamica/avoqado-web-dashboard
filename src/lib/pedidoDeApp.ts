/**
 * Los totales que se pintan de un pedido de app (Rappi, Uber, DiDi). Lo usan el detalle de la venta y el del pago.
 *
 * - hz:a0119304:D2: `deliveryFeeAmount` guarda los cargos del comercio (bolsa, envío propio) del COBRO ORIGINAL (la factura los timbra
 *   así); si la app luego devolvió una parte, el SERVIDOR reescribe subtotal, descuento y total, pero no ese campo. Lo vigente es lo
 *   que el total trae encima de la comida (Codex r1 #3).
 * - hz:fe3173c2:D1: el SERVIDOR guarda el total de un pedido de app SIN la propina (va aparte), salvo que un cobro en la caja (Rappi en
 *   efectivo) lo haya reescrito con ella. El total que se pinta lleva la propina UNA vez, para que los renglones sumen.
 */
export const PEDIDOS_DE_APP = new Set<string>(['UBER_EATS', 'RAPPI', 'DIDI_FOOD', 'DELIVERY_PLATFORM'])

type Montos = {
  source?: string | null
  subtotal?: number | string | null
  discountAmount?: number | string | null
  taxAmount?: number | string | null
  tipAmount?: number | string | null
  total?: number | string | null
  deliveryFeeAmount?: number | string | null
}

const centavos = (n: number) => Math.round(n * 100) / 100

export function totalesDelPedido(o: Montos) {
  const subtotal = Number(o.subtotal ?? 0)
  const discount = Number(o.discountAmount ?? 0)
  const tax = Number(o.taxAmount ?? 0)
  const tip = Number(o.tipAmount ?? 0)
  const total = Number(o.total ?? 0)
  const isAppOrder = PEDIDOS_DE_APP.has(o.source ?? '')
  if (!isAppOrder) return { isAppOrder, deliveryFee: 0, total }
  // Ya la trae si un cobro en la caja lo reescribió como comida + propina, y el único pedido de app que se cobra en caja es Rappi en
  // efectivo con repartidor propio. En los demás (Uber) comparar confundiría unos cargos iguales a la propina (Codex r1 #1 y r2 #3).
  const yaTraePropina = o.source === 'RAPPI' && tip > 0 && Math.abs(total - (subtotal - discount + tax + tip)) < 0.005
  const sinPropina = yaTraePropina ? total - tip : total
  // Los cargos vigentes son lo que falta de la comida para llegar al total, también los que la app agregó en un ajuste posterior
  // (Codex r2 #3). Rappi lleva el envío como renglón: ahí sale 0.
  const deliveryFee = Math.max(0, centavos(sinPropina - subtotal + discount - tax))
  return { isAppOrder, deliveryFee, total: centavos(sinPropina + tip) }
}
