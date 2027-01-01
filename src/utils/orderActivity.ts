import { fallo } from '@/pages/Payment/paymentSummary'
import type { Order, OrderItem, OrderAction } from '@/types'

export type ActivityEvent =
  | { type: 'created'; timestamp: string; staffName: string | null }
  | { type: 'items_added'; timestamp: string; count: number; items: Array<{ name: string; quantity: number }> }
  | {
      type: 'action'
      timestamp: string
      actionType: OrderAction['actionType']
      reason: string | null
      staffName: string | null
      /** Qué productos tocó (anulación o cortesía), de la metadata que guarda el SERVIDOR. */
      productNames: string[]
      /** Cuánto descontó un DESCUENTO; null en las demás acciones o si no lo guardó. */
      amount: number | null
    }
  | { type: 'payment'; timestamp: string; paymentId: string; amount: number; method: string; cardBrand: string | null }
  | { type: 'refund'; timestamp: string; paymentId: string; amount: number; refundReason: string | null }
  | { type: 'completed'; timestamp: string }

const minuteKey = (iso: string): string => iso.slice(0, 16) // "YYYY-MM-DDTHH:MM"

const staffName = (s?: { firstName?: string; lastName?: string } | null): string | null =>
  s ? `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || null : null

export function buildOrderActivity(order: Order): ActivityEvent[] {
  const events: ActivityEvent[] = []

  // Order created
  events.push({
    type: 'created',
    timestamp: order.createdAt,
    staffName: staffName(order.createdBy),
  })

  // Items added — group by minute
  const itemGroups = new Map<string, OrderItem[]>()
  for (const item of order.items ?? []) {
    if (!item.createdAt) continue
    const key = minuteKey(item.createdAt)
    if (!itemGroups.has(key)) itemGroups.set(key, [])
    itemGroups.get(key)!.push(item)
  }
  for (const [, group] of itemGroups) {
    events.push({
      type: 'items_added',
      timestamp: group[0].createdAt!,
      count: group.length,
      items: group.map(i => ({
        name: i.productName ?? (i as any).product?.name ?? 'Producto',
        quantity: i.quantity ?? 1,
      })),
    })
  }

  // Staff actions (COMP/VOID/etc.). La metadata la escribe el SERVIDOR (order.tpv.service: voidItems, compItems,
  // applyDiscount; discount.service: accionDeCortesia); las acciones viejas pueden no traerla.
  for (const action of order.actions ?? []) {
    const m = action.metadata ?? {}
    // Los nombres que la acción guardó: la anulación los suyos (sus renglones se borran) y la cortesía de una venta nueva el suyo.
    // Una cortesía de Mesas sólo guarda itemIds y no se adivinan desde la cuenta de hoy (Codex r2 #2: puede ya no ser la misma).
    const names: unknown[] = Array.isArray(m.itemNames) ? m.itemNames : m.productName ? [m.productName] : []
    // Sólo el descuento enseña monto: el de VOID/COMP es el total del renglón (cantidad y extras, antes de descuentos) y ningún
    // rótulo lo dice sin confundir con lo que bajó la cuenta (Codex r1 #1 y r2 #1).
    const amount = action.actionType === 'DISCOUNT' ? Number(m.discountAmount ?? NaN) : NaN
    events.push({
      type: 'action',
      timestamp: action.createdAt,
      actionType: action.actionType,
      // 'Discount applied' es el motivo por defecto (en inglés) que pone el SERVIDOR a un DESCUENTO sin motivo; en otra acción
      // ese texto lo escribió una persona y se respeta.
      reason: action.actionType === 'DISCOUNT' && action.reason === 'Discount applied' ? null : action.reason,
      staffName: staffName(action.performedBy),
      productNames: names.filter((n): n is string => typeof n === 'string' && n.trim() !== ''),
      amount: Number.isFinite(amount) ? amount : null,
    })
  }

  // Payments + refunds
  for (const p of order.payments ?? []) {
    if (fallo(p)) continue // no se completó: se ve en «Pagos», no es algo que pasó con la venta
    const isRefund = (p as any).type === 'REFUND'
    const amount = Number((p as any).amount ?? 0) + Number((p as any).tipAmount ?? 0)
    if (isRefund) {
      events.push({
        type: 'refund',
        timestamp: p.createdAt,
        paymentId: p.id,
        amount,
        refundReason: (p as any).refundReason ?? null,
      })
    } else {
      events.push({
        type: 'payment',
        timestamp: p.createdAt,
        paymentId: p.id,
        amount,
        method: (p as any).method,
        cardBrand: (p as any).cardBrand ?? null,
      })
    }
  }

  // Order completed
  if (order.completedAt) {
    events.push({ type: 'completed', timestamp: order.completedAt })
  }

  // Sort ascending
  return events.sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0))
}
