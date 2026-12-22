import type { Order, OrderCustomer } from '@/types'

/**
 * De quién es la venta (hz:77a5490e:D1). La mesa del POS guarda a su clienta en la cabecera (`customerId`) y deja vacía la lista
 * `orderCustomers`. Misma regla que el servidor para la lealtad (`beneficiarioDeLaVenta`): la primaria de la lista y, sin primaria, la
 * cabecera. Al final, la primera de la lista, para no esconder a quien ya se veía.
 */
export function idDelClienteDeLaVenta(order: Order): string | null {
  const lista = order.orderCustomers ?? []
  return lista.find(oc => oc.isPrimary)?.customerId ?? order.customerId ?? lista[0]?.customerId ?? null
}

/** Su ficha, siempre de la MISMA persona que el id. `null` si el servidor no la mandó (uno anterior sólo manda el id de la cabecera). */
export function clienteDeLaVenta(order: Order): NonNullable<Order['customer']> | null {
  const id = idDelClienteDeLaVenta(order)
  if (!id) return null
  const deLaLista: OrderCustomer['customer'] | undefined = order.orderCustomers?.find(oc => oc.customerId === id)?.customer
  return deLaLista ?? (order.customer?.id === id ? order.customer : null)
}

export function nombreDelClienteDeLaVenta(order: Order): string {
  const cliente = clienteDeLaVenta(order)
  return [cliente?.firstName, cliente?.lastName]
    .map(parte => parte?.trim())
    .filter(Boolean)
    .join(' ')
}
