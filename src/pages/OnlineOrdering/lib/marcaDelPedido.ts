import type { InboxOrder } from '@/types/onlineOrdering'

type ConMarca = Pick<
  InboxOrder,
  'requiresAcceptance' | 'refund' | 'notPickedUpAt' | 'refundRequestedAt' | 'refundedAt' | 'arrivedAt' | 'pickupDeadlineAt' | 'noArrivalAt'
>

/**
 * D661 (tarjeta en «Nadie»): en qué quedó el pedido, del SERVIDOR. Manda la devolución: «Devuelto» > «Devolviendo…» > «No lo recogió»
 * (un «No lo recogió» que se devuelve dice «Devolviendo…» y luego «Devuelto»). Sin marcas (o SERVIDOR viejo), `null`.
 * Ruling 60: si el SERVIDOR manda `refund` (el estado real del dinero), decide él: tras una reversa `refundedAt` se queda (el pedido
 * sigue cerrado) pero la clienta no recibió su dinero; y si el negocio se la pagó por otro medio, se dice cuál. Sólo en «Nadie»: en
 * «Mi equipo» una devolución parcial no marca el pedido.
 * hz:be9ff982:D1 (pagado con la caja apagada): se decide con las FECHAS, no con `status` (el SERVIDOR manda `ACCEPTED`). Si llegó y nadie
 * lo marcó entregado no se dice «No lo recogió». Se espera su llegada si hay fecha límite y no ha llegado: que el campo venga no basta (el
 * detalle de la venta lo manda en `null` cuando no aplica).
 */
export const marcaDelPedido = (o: ConMarca) => {
  const dinero = o.requiresAcceptance === false ? o.refund : null
  if (dinero?.status === 'REVERSED') return 'reversed'
  if (dinero?.status === 'PENDING') return 'refunding'
  if (dinero?.status === 'DONE') {
    return dinero.medio === 'EFECTIVO' ? 'refundedCash' : dinero.medio === 'TRANSFERENCIA' ? 'refundedTransfer' : 'refunded'
  }
  if (o.refundedAt) return 'refunded'
  if (o.refundRequestedAt) return 'refunding'
  if (o.notPickedUpAt) return o.arrivedAt ? 'arrivedNotDelivered' : 'notPickedUp'
  if (o.arrivedAt) return null
  if (o.noArrivalAt) return 'noArrival'
  return o.pickupDeadlineAt ? 'awaitingArrival' : null
}

/** hz:be9ff982:D1 · Lo que se puede hacer con un pagado que espera su llegada, según su marca. Con su reembolso en camino, nada. */
export const accionesEnEspera = (o: ConMarca) => {
  const marca = marcaDelPedido(o)
  return { reembolsar: marca === 'awaitingArrival' || marca === 'noArrival', entregar: marca === 'noArrival' }
}
