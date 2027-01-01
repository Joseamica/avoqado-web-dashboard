import api from '@/api'
import type { AmountFilter } from '@/components/filters'
import type { PaymentStatusTab, PaymentsSummaryData } from '@/pages/Payment/paymentSummary'
import type { Payment } from '@/types'
import type { CardRefund, CardRefundResolveMethod, CardRefundResult } from '@/types/onlineOrdering'

/**
 * Filtros del listado de pagos (los que viajan al servidor desde siempre).
 */
export interface PaymentListFilters {
  merchantAccountIds?: string[]
  methods?: string[]
  sources?: string[]
  staffIds?: string[]
  /** Filtro «Aparato»: ids de terminal/POS y/o `SIN_APARATO`. */
  deviceIds?: string[]
  search?: string
  startDate?: string
  endDate?: string
}

/** El valor del filtro «Aparato» que pide los cobros sin aparato (ligas de pago, el panel). */
export const SIN_APARATO = 'none'
/** Un aparato como lo ve este negocio; `name` null = terminal ya trasladada a otro negocio. */
export type PaymentDevice = { id: string; name: string | null }

/**
 * Los filtros que la pantalla aplicaba en el navegador: rangos de subtotal/propina/total, internacional y marca. Viajan al
 * resumen desde el 2026-09-01, y a la lista y su archivo desde hz:fe08a09c:D1.
 */
export interface PaymentClientFilters {
  subtotal?: AmountFilter | null
  tip?: AmountFilter | null
  total?: AmountFilter | null
  international?: string[]
  cardBrands?: string[]
}

export interface PaymentFilterOptions {
  merchantAccounts: Array<{ id: string; displayName: string | null; externalMerchantId: string }>
  methods: string[]
  sources: string[]
  waiters: Array<{ id: string; firstName: string; lastName: string }>
  cardBrands: string[]
  /** Opcional: un servidor viejo no lo manda. */
  devices?: PaymentDevice[]
}

/** La lista y sus números se leen juntos y los repite la pantalla, los dos: si se repite uno solo, son de momentos distintos. Con tiempo
 *  máximo, para que uno que no contesta nunca no deje al otro esperando (hz:15ec4b14:D3). */
const JUNTAS = { repetible: false, timeout: 30_000 }

export const getPayments = async (
  venueId: string,
  page: number,
  pageSize: number,
  filters: PaymentListFilters = {},
  client: PaymentClientFilters = {},
  statusTab: PaymentStatusTab = 'all',
) => {
  const response = await api.get<{
    data: Payment[]
    meta?: { total?: number; totalPages?: number; page?: number; legacyUnavailable?: true }
  }>(`/api/v1/dashboard/venues/${venueId}/payments`, {
    ...JUNTAS,
    params: {
      page,
      pageSize,
      responseMode: 'paginated-v1',
      ...listFilterParams(filters),
      ...clientFilterParams(client),
      ...statusTabParams(statusTab),
    },
  })
  return response.data
}

export function listFilterParams(filters: PaymentListFilters): Record<string, string> {
  return {
    ...(filters.merchantAccountIds &&
      filters.merchantAccountIds.length > 0 && { merchantAccountIds: filters.merchantAccountIds.join(',') }),
    ...(filters.methods && filters.methods.length > 0 && { methods: filters.methods.join(',') }),
    ...(filters.sources && filters.sources.length > 0 && { sources: filters.sources.join(',') }),
    ...(filters.staffIds && filters.staffIds.length > 0 && { staffIds: filters.staffIds.join(',') }),
    ...(filters.deviceIds && filters.deviceIds.length > 0 && { deviceIds: filters.deviceIds.join(',') }),
    ...(filters.search && { search: filters.search }),
    ...(filters.startDate && { startDate: filters.startDate }),
    ...(filters.endDate && { endDate: filters.endDate }),
  }
}

/** `subtotalOp=gt&subtotalValue=100` … a partir de un `AmountFilter`. Sin filtro no manda nada. */
export function amountFilterParams(prefix: string, filter: AmountFilter | null | undefined): Record<string, string> {
  if (!filter) return {}
  const out: Record<string, string> = { [`${prefix}Op`]: filter.operator }
  if (filter.value !== undefined && filter.value !== null) out[`${prefix}Value`] = String(filter.value)
  if (filter.value2 !== undefined && filter.value2 !== null) out[`${prefix}Value2`] = String(filter.value2)
  return out
}

export function clientFilterParams(client: PaymentClientFilters): Record<string, string> {
  return {
    ...amountFilterParams('subtotal', client.subtotal),
    ...amountFilterParams('tip', client.tip),
    ...amountFilterParams('total', client.total),
    ...(client.international && client.international.length > 0 && { international: client.international.join(',') }),
    ...(client.cardBrands && client.cardBrands.length > 0 && { cardBrands: client.cardBrands.join(',') }),
  }
}

/** La pestaña, sólo en la lista y su archivo: el resumen cuenta todas. «Todas» no manda nada. */
export const statusTabParams = (tab: PaymentStatusTab): Record<string, string> => (tab === 'all' ? {} : { statusTab: tab })

export const getPaymentsSummary = async (venueId: string, filters: PaymentListFilters, client: PaymentClientFilters) => {
  const response = await api.get<{ success: boolean; data: PaymentsSummaryData }>(`/api/v1/dashboard/venues/${venueId}/payments/summary`, {
    ...JUNTAS,
    params: { ...listFilterParams(filters), ...clientFilterParams(client) },
  })
  return response.data.data
}

export const getPaymentFilterOptions = async (venueId: string) => {
  const response = await api.get<{ success: boolean; data: PaymentFilterOptions }>(
    `/api/v1/dashboard/venues/${venueId}/payments/filter-options`,
  )
  return response.data.data
}

// ── Reembolsar a la tarjeta un cobro de liga de pago con Stripe (hz:866db0a4:D5) ──

/** Lo que el detalle del cobro dice de su tarjeta. Un SERVIDOR anterior, o un cobro que no es de Stripe, no lo manda. */
export interface PaymentCardRefund {
  /** ¿Se ofrece «A su tarjeta»? Lo decide el SERVIDOR. */
  available: boolean
  last4: string | null
  /** La más reciente primero. */
  refunds: CardRefund[]
}
/** Cómo se lo van a devolver, cuando el banco regresó el reembolso. */
export type MedioDelRebote = CardRefundResolveMethod | 'STRIPE'

/** `body`: lo mismo que «sólo anotar», con su `idempotencyKey` y `devolucionesVistas` (los reembolsos que se veían al abrir la ventana). */
export const refundPaymentToCard = async (venueId: string, paymentId: string, body: Record<string, unknown>): Promise<CardRefundResult> =>
  (await api.post(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/card-refund`, body)).data.data

/** `replay`: ya estaba cerrado (otra persona, o tu propio intento cuya respuesta se perdió). */
export const resolvePaymentCardRefund = async (
  venueId: string,
  paymentId: string,
  cardRefundId: string,
  method: MedioDelRebote,
): Promise<{ replay?: boolean }> =>
  (await api.post(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/card-refunds/${cardRefundId}/resolve`, { method })).data.data
