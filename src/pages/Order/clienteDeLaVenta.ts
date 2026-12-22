import type { Order } from '@/types'

/**
 * De quién es la venta (hz:77a5490e:D1). La mesa del POS guarda a su clienta en la cabecera (`customerId`) y deja vacía la lista
 * `orderCustomers`. Misma regla que el servidor para la lealtad (`beneficiarioDeLaVenta`): la primaria de la lista y, sin primaria, la
 * cabecera. Al final, la primera de la lista, para no esconder a quien ya se veía.
 */
export function idDelClienteDeLaVenta(order: Order): string | null {
  const lista = order.orderCustomers ?? []
  // `customer?.id` y no `customerId`: un servidor anterior manda el id sin la ficha, y no se ofrece un premio sin decir de quién es.
  return lista.find(oc => oc.isPrimary)?.customerId ?? order.customer?.id ?? lista[0]?.customerId ?? null
}

/** Su ficha, siempre de la MISMA persona que el id. La de la cabecera sólo trae su nombre. */
export function clienteDeLaVenta(order: Order): NonNullable<Order['customer']> | null {
  const id = idDelClienteDeLaVenta(order)
  if (!id) return null
  return order.orderCustomers?.find(oc => oc.customerId === id)?.customer ?? (order.customer?.id === id ? order.customer : null)
}

export function nombreDelClienteDeLaVenta(order: Order): string {
  const cliente = clienteDeLaVenta(order)
  return [cliente?.firstName, cliente?.lastName]
    .map(parte => parte?.trim())
    .filter(Boolean)
    .join(' ')
}
