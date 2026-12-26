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
export function statusesDelListado(tab: string, statusFilter: string[]): string[] | undefined {
  if (tab === 'cancelled') return [...ORDER_TAB_STATUSES.cancelled]
  const deLaPestana = (ORDER_TAB_STATUSES as Record<string, readonly string[] | undefined>)[tab]
  if (!deLaPestana) return statusFilter.length > 0 ? statusFilter : undefined
  // «Activos» pide también las pendientes: ahí nacen las mesas de la terminal, las cuentas separadas y los pedidos en línea
  // (hz:15ec4b14:D2). «Todos» sigue sin ellas, para que su total sea el de las ventas.
  return statusFilter.length > 0 ? statusFilter.filter(s => deLaPestana.includes(s)) : [...deLaPestana]
}

export const FILAS_POR_PAGINA = 100
/** Ventas cargadas a partir de las cuales ya no se pide más: lo que sigue se ofrece por «Exportar». */
export const TOPE_DE_VENTAS = 1000

/** Qué página sigue al bajar por la lista; nada si ya no hay más o se llegó al tope. */
export function siguientePagina(
  paginas: Array<{ data?: Array<{ id: string }>; meta?: { total?: number; nextCursor?: string | null } }>,
): { page: number; despuesDe?: string } | undefined {
  const ultima = paginas[paginas.length - 1]
  const { nextCursor, total } = ultima?.meta ?? {}
  // El tope cuenta ventas, no filas: una repetida no le quita el lugar a otra (Codex D2 r8 · H5).
  if (nextCursor === null || new Set(paginas.flatMap(p => (p.data ?? []).map(venta => venta.id))).size >= TOPE_DE_VENTAS) return undefined
  // Un SERVIDOR anterior no dice hasta dónde llegó: con él se sigue por número de página, como antes.
  const seAcabaron = (ultima?.data?.length ?? 0) < FILAS_POR_PAGINA || paginas.length * FILAS_POR_PAGINA >= (total ?? Infinity)
  return nextCursor === undefined && seAcabaron ? undefined : { page: paginas.length + 1, despuesDe: nextCursor }
}

/** Los conteos de las pestañas; «Activos» y «Cancelados» salen de sus propios resúmenes (a los `groups` normales les faltan las
 *  pendientes y las canceladas). */
export function orderTabCountsPorPestana(
  groups: OrderSummaryGroup[] | undefined,
  propios: { active?: OrderSummaryGroup[]; cancelled?: OrderSummaryGroup[] },
): Record<OrderStatusTab, number> {
  return {
    ...orderTabCounts(groups),
    active: orderTabCounts(propios.active).active,
    cancelled: orderTabCounts(propios.cancelled).cancelled,
  }
}

/** El número de una pestaña con resumen propio («Activos», «Cancelados»): sólo con ese resumen leído y al día. Si la última lectura
 *  falló, aunque haya una anterior, sin número: desde las otras pestañas uno viejo mentiría sin aviso (Codex D4 r3 #4). */
export function numeroDeLaPestana(cuenta: number, hayResumen: boolean, ultimaLecturaFallo: boolean): number | undefined {
  return hayResumen && !ultimaLecturaFallo ? cuenta : undefined
}

/** Qué queda del filtro de estado al tocar «Borrar filtros». En «Cancelados» ese filtro está oculto (manda la pestaña) y no se
 *  toca: al volver a «Todos», el dueño perdería algo que no vio borrar (Codex D4 r3 #1). */
export function filtroDeEstadoAlBorrar(tab: string, statusFilter: string[]): string[] {
  return tab === 'cancelled' ? statusFilter : []
}

/** Las opciones del filtro «Estado». El SERVIDOR las arma con las cuentas de «Todos», sin las pendientes: «Pendiente» va siempre. */
export function estadosQueSeOfrecen(delServidor: string[]): string[] {
  return ['PENDING', ...delServidor.filter(s => s !== 'PENDING')]
}
