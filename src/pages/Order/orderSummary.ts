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
  /** Sólo viene (`true`) si el SERVIDOR aplicó el filtro «Con productos anulados»; uno anterior lo ignora y no manda la marca. */
  withVoids?: true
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

/** Los estados que el listado (y el exporte) le piden al SERVIDOR. En «Cancelados» manda la pestaña: siempre CANCELLED, aunque
 *  haya un filtro de estado (sus opciones nunca traen CANCELLED; si no, la tabla, el número y el exporte dirían cosas distintas,
 *  Codex D4 r1 #1). En «Todos», el filtro elegido o nada (la regla del SERVIDOR). En «Activos» y «Completados», los de la pestaña que
 *  también estén en el filtro (hz:0dc01bdd:D7: antes sólo se quitaban en el navegador y el archivo los traía todos).
 *  🔴 Una lista VACÍA es «ninguna venta» (p. ej. «Activos» con el filtro «Completado»): no se manda, el SERVIDOR la leería como «todas». */
export function statusesDelListado(tab: string, statusFilter: string[], conAnulados = false): string[] | undefined {
  if (tab === 'cancelled') return [...ORDER_TAB_STATUSES.cancelled]
  const deLaPestana = (ORDER_TAB_STATUSES as Record<string, readonly string[] | undefined>)[tab]
  if (!deLaPestana) return statusFilter.length > 0 ? statusFilter : undefined
  if (statusFilter.length > 0) return statusFilter.filter(s => deLaPestana.includes(s))
  // Sin filtro, las abiertas (PENDING) sólo salen con «Con productos anulados», como en la regla del SERVIDOR.
  return deLaPestana.filter(s => conAnulados || s !== 'PENDING')
}

/** Los conteos de las pestañas; «Cancelados» sale del resumen aparte (los `groups` normales nunca la traen). */
export function orderTabCountsConCanceladas(
  groups: OrderSummaryGroup[] | undefined,
  cancelledGroups: OrderSummaryGroup[] | undefined,
): Record<OrderStatusTab, number> {
  return { ...orderTabCounts(groups), cancelled: orderTabCounts(cancelledGroups).cancelled }
}

/** El número de «Cancelados»: sólo con su resumen leído y al día. Si la última lectura falló, aunque haya una anterior, sin
 *  número: desde las otras pestañas uno viejo mentiría sin aviso (Codex D4 r3 #4). */
export function numeroDeCancelados(cuenta: number, hayResumen: boolean, ultimaLecturaFallo: boolean): number | undefined {
  return hayResumen && !ultimaLecturaFallo ? cuenta : undefined
}

/** Qué queda del filtro de estado al tocar «Borrar filtros». En «Cancelados» ese filtro está oculto (manda la pestaña) y no se
 *  toca: al volver a «Todos», el dueño perdería algo que no vio borrar (Codex D4 r3 #1). */
export function filtroDeEstadoAlBorrar(tab: string, statusFilter: string[]): string[] {
  return tab === 'cancelled' ? statusFilter : []
}
