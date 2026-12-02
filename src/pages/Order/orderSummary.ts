/**
 * Pestañas y tarjetas de /orders a partir de los GRUPOS del resumen del servidor
 * (`GET …/orders/summary`, 2026-09-01). Gemelo de `../Payment/paymentSummary.ts`:
 * módulo PURO (sin `@/`, sin React) que el golden del servidor importa tal cual.
 * La semántica de las pestañas es la de siempre, sin cambios.
 */

export interface OrderSummaryGroup {
  status: string
  count: number
  total: number
  tipAmount: number
}

export interface OrdersSummaryData {
  groups: OrderSummaryGroup[]
  filteredGroups: OrderSummaryGroup[]
  total: number
  filteredTotal: number
}

export type OrderStatusTab = 'all' | 'active' | 'completed' | 'cancelled'

export const ORDER_TAB_STATUSES: Record<Exclude<OrderStatusTab, 'all'>, readonly string[]> = {
  active: ['PENDING', 'CONFIRMED', 'PREPARING', 'READY'],
  completed: ['COMPLETED'],
  cancelled: ['CANCELLED'],
}

export function orderRowMatchesTab(row: { status?: string | null }, tab: string): boolean {
  if (tab === 'all') return true
  const allowed = (ORDER_TAB_STATUSES as Record<string, readonly string[] | undefined>)[tab] ?? []
  return allowed.includes(row.status ?? '')
}

export function orderTabCounts(groups: OrderSummaryGroup[] | undefined): Record<OrderStatusTab, number> {
  const counts = { all: 0, active: 0, completed: 0, cancelled: 0 }
  for (const g of groups ?? []) {
    counts.all += g.count
    for (const tab of ['active', 'completed', 'cancelled'] as const) {
      if (orderRowMatchesTab(g, tab)) counts[tab] += g.count
    }
  }
  return counts
}

export interface OrderCardTotals {
  count: number
  total: number
  avgTicket: number
}

export function orderCardsForTab(groups: OrderSummaryGroup[] | undefined, tab: string): OrderCardTotals {
  let count = 0
  let total = 0
  for (const g of groups ?? []) {
    if (!orderRowMatchesTab(g, tab)) continue
    count += g.count
    total += g.total
  }
  return { count, total, avgTicket: count > 0 ? total / count : 0 }
}

// ─── Pestaña «Cancelados» (hz:e9a77248:D4, 2-dic-2026) ──────────────────────
// El SERVIDOR deja fuera CANCELLED (y PENDING, DELETED) cuando no le llegan estados (`buildOrdersWhereClause`, 4-feb), y esta
// pestaña (17-mar) filtraba en el navegador lo que ya había llegado: nació en 0 y vacía. Ahora la pestaña se las pide, y su
// número sale de un resumen aparte pedido con esos estados. «Todos» no cambia (sigue sin canceladas, como la regla del SERVIDOR).

/** Los estados que el listado le pide al SERVIDOR: el filtro elegido si hay; si no, los de «Cancelados» en esa pestaña. */
export function statusesDelListado(tab: string, statusFilter: string[]): string[] | undefined {
  if (statusFilter.length > 0) return statusFilter
  return tab === 'cancelled' ? [...ORDER_TAB_STATUSES.cancelled] : undefined
}

/** Los conteos de las pestañas; sin filtro de estado, «Cancelados» sale del resumen aparte (los `groups` normales no la traen). */
export function orderTabCountsConCanceladas(
  groups: OrderSummaryGroup[] | undefined,
  cancelledGroups: OrderSummaryGroup[] | undefined,
  statusFilter: string[],
): Record<OrderStatusTab, number> {
  const counts = orderTabCounts(groups)
  if (statusFilter.length === 0) counts.cancelled = orderTabCounts(cancelledGroups).cancelled
  return counts
}
