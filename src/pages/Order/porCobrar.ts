import type { Order } from '@/types'

/** Una venta cancelada o borrada ya no se cobra. `DELETED` existe en el SERVIDOR aunque el enum del panel no lo traiga. */
export const estaAnulada = (order: Pick<Order, 'status'>) => ['CANCELLED', 'DELETED'].includes(String(order.status))

/**
 * El saldo de esta venta es una deuda, no un cobro que se quedó a medias (founder, 26-oct: sólo lo que se mandó a «Pagar después»).
 * Lo mismo que piden el reporte «Cuentas por cobrar» y el saldo del cliente en el SERVIDOR: con saldo, no anulada y `payLater` distinto
 * de `false`; `null` o sin mandar es «no se sabe» y sí cuenta. De quién es la deuda lo mira cada pantalla.
 */
export const suSaldoEsDeuda = (order: Order) =>
  (order.paymentStatus === 'PENDING' || order.paymentStatus === 'PARTIAL') &&
  Number(order.remainingBalance ?? 0) > 0 &&
  !estaAnulada(order) &&
  order.payLater !== false
