/**
 * Payment Methods Report Service
 *
 * API client for the Payment Methods dashboard report.
 *
 * There is no dedicated backend endpoint: this report reuses the
 * /api/v1/dashboard/reports/sales-summary endpoint with `groupBy=paymentMethod`.
 * The backend only computes the rich `byPaymentMethodDetailed` breakdown for the
 * unfiltered grouped view, so we never send a paymentMethod/cardType filter here.
 *
 * The detailed breakdown is computed from Payment records directly (amount, count,
 * tips, refunds, platform fees, and CARD → Credit/Debit/AMEX/International
 * sub-buckets) — the honest source for "how was I paid?", which item-level
 * grouping cannot answer without double-counting multi-payment orders.
 */

import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'
import { redondeoDe } from '@/lib/redondeoDeEfectivo'

// ============================================================
// Types
// ============================================================

export type PaymentBucket = 'CARD' | 'CASH' | 'OTHER' | 'QR_LEGACY'
export type CardSubType = 'CREDIT' | 'DEBIT' | 'AMEX' | 'INTERNATIONAL'

export interface PaymentMethodSubRow {
  type: CardSubType
  amount: number
  count: number
  percentage: number
  platformFees: number
}

export interface PaymentMethodRow {
  bucket: PaymentBucket
  amount: number // amount collected, tips-inclusive (matches backend)
  count: number
  percentage: number
  tips: number
  refunds: number
  platformFees: number
  subRows: PaymentMethodSubRow[]
}

export interface PaymentMethodsTotals {
  collected: number
  transactions: number
  tips: number
  refunds: number
  platformFees: number
}

export interface PaymentMethodsResponse {
  dateRange: {
    startDate: string
    endDate: string
  }
  methods: PaymentMethodRow[]
  totals: PaymentMethodsTotals
  /** Aditivo (D15): el servidor no pudo leer todos los cobros del sistema anterior de QR; estas cifras pueden estar incompletas. */
  legacyUnavailable?: true
}

export interface PaymentMethodsFilters {
  // Active venue id — sent as the x-venue-id header so the backend scopes the
  // report to the user's current venue (this endpoint has no :venueId in its URL).
  venueId?: string
  startDate: string
  endDate: string
}

// Raw shapes from the sales-summary endpoint (only the parts we consume).
interface RawDetailedBreakdown {
  bucket: PaymentBucket
  amount: number
  count: number
  percentage: number
  tips: number
  refunds: number
  platformFees: number
  subBuckets?: Array<{
    type: CardSubType
    amount: number
    count: number
    percentage: number
    platformFees: number
  }>
}

interface RawSalesSummaryResponse {
  dateRange: { startDate: string; endDate: string }
  byPaymentMethodDetailed?: RawDetailedBreakdown[]
  legacyUnavailable?: true
}

interface ApiResponse<T> {
  success: boolean
  data: T
}

// ============================================================
// API Functions
// ============================================================

/**
 * Fetch the payment-methods report for the authenticated venue.
 *
 * @param filters - Date range.
 * @returns Per-method breakdown (with card sub-types) and totals.
 */
export async function fetchPaymentMethods(filters: PaymentMethodsFilters): Promise<PaymentMethodsResponse> {
  const response = await api.get<ApiResponse<RawSalesSummaryResponse>>('/api/v1/dashboard/reports/sales-summary', {
    params: {
      startDate: filters.startDate,
      endDate: filters.endDate,
      groupBy: 'paymentMethod',
      reportType: 'summary',
      ...DIA_DE_NEGOCIO, // hz:117e7d39:D6
    },
    // Tell the backend which venue is active — without this header it would fall
    // back to the (possibly stale) JWT venue after a deep-link/refresh.
    ...(filters.venueId ? { headers: { 'x-venue-id': filters.venueId } } : {}),
    withCredentials: true,
  })

  const raw = response.data.data
  const detailed = raw.byPaymentMethodDetailed ?? []

  // Al centavo aquí, una sola vez: la comisión llega con 4 decimales y la pantalla, el CSV y el Total deben partir del mismo número.
  const methods: PaymentMethodRow[] = detailed.map(b => ({
    bucket: b.bucket,
    amount: redondeoDe(b.amount),
    count: b.count,
    percentage: b.percentage,
    tips: redondeoDe(b.tips),
    refunds: redondeoDe(b.refunds),
    platformFees: redondeoDe(b.platformFees),
    subRows: (b.subBuckets ?? []).map(s => ({
      type: s.type,
      amount: redondeoDe(s.amount),
      count: s.count,
      percentage: s.percentage,
      platformFees: redondeoDe(s.platformFees),
    })),
  }))

  // hz:52f90cc6:D2: el Total es la suma de los renglones. `raw.summary` es otra cuenta: ya trae restada la comisión, sus reembolsos
  // van sin propina y no cuenta las devoluciones como transacción.
  const suma = (campo: 'amount' | 'count' | 'tips' | 'refunds' | 'platformFees') => redondeoDe(methods.reduce((s, m) => s + m[campo], 0))

  return {
    dateRange: raw.dateRange,
    methods,
    totals: {
      collected: suma('amount'),
      transactions: suma('count'),
      tips: suma('tips'),
      refunds: suma('refunds'),
      platformFees: suma('platformFees'),
    },
    // D15: este adaptador reconstruye la respuesta; sin esto la marca se perdía aquí y la pantalla nunca avisaba.
    ...(raw.legacyUnavailable ? { legacyUnavailable: true as const } : {}),
  }
}

// ============================================================
// Query Key Factory
// ============================================================

export const paymentMethodsKeys = {
  all: ['paymentMethods'] as const,
  report: (filters: PaymentMethodsFilters) => [...paymentMethodsKeys.all, 'report', filters] as const,
}
