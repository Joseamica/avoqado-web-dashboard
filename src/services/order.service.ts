import api from '@/api'
import type { AmountFilter } from '@/components/filters'
import { Order } from '@/types'

export interface OrderFilters {
  // Multi-select filter arrays (sent as comma-separated strings to backend)
  statuses?: string[]
  types?: string[]
  tableIds?: string[]
  staffIds?: string[]
  search?: string
  startDate?: string
  endDate?: string
  /**
   * «Nueva factura» (28-oct-2026): cada venta trae `facturada` / `facturaEnCancelacion`. Sólo lo pide el buscador de Facturas; un
   * servidor anterior lo ignora y las ventas llegan sin esos campos.
   */
  conFactura?: boolean
  /**
   * «Con productos anulados» (hz:e9a77248:A, 2-dic-2026): sólo cuentas con al menos un producto anulado; incluye las abiertas y
   * deja fuera canceladas y borradas. Un SERVIDOR anterior lo ignora: por eso el resumen contesta `withVoids: true` cuando sí lo aplicó.
   */
  withVoids?: boolean
  /** Importe y propina (hz:0dc01bdd:D7): los aplica el SERVIDOR en la lista y en el archivo. */
  total?: AmountFilter | null
  tip?: AmountFilter | null
}

/** La que se pide junto con otra (Historial de ventas: la lista con sus números, hz:15ec4b14:D2) la repite quien la pide. Y con tiempo
 *  máximo: si una de las dos no contesta nunca, la otra no la espera para siempre (Codex D2 r5 · H5). */
const seRepite = (repetible: boolean) => (repetible ? {} : { repetible: false, timeout: 30_000 })

export const getOrders = async (
  venueId: string,
  /**
   * `orden: 'creacion'`: por la fecha que enseña la lista, y cada página trae `meta.nextCursor`. `despuesDe` es el de la anterior: el
   * SERVIDOR sigue desde ahí y no salta por número (hz:15ec4b14:D2). Uno de antes no conoce ninguno de los dos y los ignora.
   */
  pagination: { pageIndex: number; pageSize: number; orden?: 'creacion'; despuesDe?: string },
  filters?: OrderFilters,
  repetible = true,
) => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/orders`, {
    ...seRepite(repetible),
    params: {
      page: pagination.pageIndex + 1,
      pageSize: pagination.pageSize,
      ...(pagination.orden && { orden: pagination.orden }),
      ...(pagination.despuesDe && { despuesDe: pagination.despuesDe }),
      responseMode: 'paginated-v1',
      ...orderListFilterParams(filters),
      ...orderAmountFilterParams('total', filters?.total),
      ...orderAmountFilterParams('tip', filters?.tip),
      ...(filters?.conFactura && { conFactura: '1' }),
    },
  })
  return response.data
}

export const getOrder = async (venueId: string, orderId: string, config?: { timeout?: number; repetible?: boolean }) => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/orders/${orderId}`, config)
  return response.data
}

export const updateOrder = async (venueId: string, orderId: string, updatedOrder: Partial<Order>) => {
  const response = await api.put(`/api/v1/dashboard/venues/${venueId}/orders/${orderId}`, updatedOrder)
  return response.data
}

export const deleteOrder = async (venueId: string, orderId: string) => {
  const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/orders/${orderId}`)
  return response.data
}

// ─── Resumen y opciones de filtro (2026-09-01) ─────────────────────────────────
// La pantalla pedía el listado con pageSize 10000 para contar pestañas y sumar tarjetas
// en el navegador; ahora lo contesta el servidor con un GROUP BY.

import type { OrdersSummaryData } from '@/pages/Order/orderSummary'

export interface OrderClientFilters {
  total?: AmountFilter | null
  tip?: AmountFilter | null
}

export interface OrderFilterOptions {
  statuses: string[]
  types: string[]
  hasFastSales: boolean
  tables: Array<{ id: string; number: string }>
  waiters: Array<{ id: string; firstName: string; lastName: string }>
}

function orderListFilterParams(filters?: OrderFilters): Record<string, string> {
  return {
    ...(filters?.statuses && filters.statuses.length > 0 && { statuses: filters.statuses.join(',') }),
    ...(filters?.types && filters.types.length > 0 && { types: filters.types.join(',') }),
    ...(filters?.tableIds && filters.tableIds.length > 0 && { tableIds: filters.tableIds.join(',') }),
    ...(filters?.staffIds && filters.staffIds.length > 0 && { staffIds: filters.staffIds.join(',') }),
    ...(filters?.search && { search: filters.search }),
    ...(filters?.startDate && { startDate: filters.startDate }),
    ...(filters?.endDate && { endDate: filters.endDate }),
    ...(filters?.withVoids && { withVoids: '1' }),
  }
}

export function orderAmountFilterParams(prefix: string, filter: AmountFilter | null | undefined): Record<string, string> {
  if (!filter) return {}
  const out: Record<string, string> = { [`${prefix}Op`]: filter.operator }
  if (filter.value !== undefined && filter.value !== null) out[`${prefix}Value`] = String(filter.value)
  if (filter.value2 !== undefined && filter.value2 !== null) out[`${prefix}Value2`] = String(filter.value2)
  return out
}

export const getOrdersSummary = async (venueId: string, filters: OrderFilters, client: OrderClientFilters, repetible = true) => {
  const response = await api.get<{ success: boolean; data: OrdersSummaryData }>(`/api/v1/dashboard/venues/${venueId}/orders/summary`, {
    ...seRepite(repetible),
    params: {
      ...orderListFilterParams(filters),
      ...orderAmountFilterParams('total', client.total),
      ...orderAmountFilterParams('tip', client.tip),
    },
  })
  return response.data.data
}

export const getOrderFilterOptions = async (venueId: string) => {
  const response = await api.get<{ success: boolean; data: OrderFilterOptions }>(
    `/api/v1/dashboard/venues/${venueId}/orders/filter-options`,
  )
  return response.data.data
}
