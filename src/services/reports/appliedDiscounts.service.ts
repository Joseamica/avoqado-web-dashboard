/**
 * Reporte «Descuentos» (encargo f998c8): qué descuentos se dieron en el periodo, agrupados por MOTIVO, y la lista paginada.
 * Habla con `GET /api/v1/dashboard/venues/:venueId/discounts/applied`. Montos en pesos (1:1). El servidor impone el tope de página
 * (100) y siempre manda el total: la tabla pagina, nunca trunca.
 */
import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'

/** El valor del filtro para «los que llegaron sin motivo». */
export const SIN_MOTIVO = '__SIN_MOTIVO__'
/** Y para los que se pusieron solos (hz:3d4be3d8:D3): nadie los escogió, por eso no llevan motivo. */
export const AUTOMATICO = '__AUTOMATICO__'

export interface AppliedDiscountRow {
  id: string
  createdAt: string
  orderId: string
  orderNumber: string | null
  name: string
  type: string
  amount: number
  reason: string | null
  reasonComment: string | null
  appliedBy: string | null
  authorizedBy: string | null
  /** Se puso solo. Ausente = el SERVIDOR todavía no lo dice. */
  isAutomatic?: boolean
}

export interface AppliedDiscountsReport {
  from: string
  to: string
  totales: { count: number; amount: number }
  /** Con `reason: null` puede haber dos: los que alguien dio sin motivo y, con `isAutomatic`, los que se pusieron solos. */
  porMotivo: Array<{ reason: string | null; isAutomatic?: boolean; count: number; amount: number }>
  motivosRecortados: boolean
  rows: AppliedDiscountRow[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export interface AppliedDiscountsFilters {
  venueId: string
  from: string
  to: string
  page: number
  pageSize?: number
  reason?: string
}

export async function fetchAppliedDiscounts(filters: AppliedDiscountsFilters): Promise<AppliedDiscountsReport> {
  const response = await api.get<AppliedDiscountsReport>(`/api/v1/dashboard/venues/${filters.venueId}/discounts/applied`, {
    params: {
      from: filters.from,
      to: filters.to,
      page: filters.page,
      pageSize: filters.pageSize ?? 50,
      ...(filters.reason ? { reason: filters.reason } : {}),
      ...DIA_DE_NEGOCIO, // hz:117e7d39:D6
    },
  })
  return response.data
}

export const appliedDiscountsKeys = {
  all: ['applied-discounts'] as const,
  report: (f: AppliedDiscountsFilters) => [...appliedDiscountsKeys.all, f] as const,
}
