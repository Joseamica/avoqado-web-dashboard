/**
 * Buzón de CFDIs / Gastos service (Capa B fiscal) — gated PREMIUM (bundle con CFDI).
 *
 *   GET  /api/v1/dashboard/venues/:venueId/accounting/expenses?period=&paymentStatus=&proveedorRfc=&cursor=
 *   POST …/accounting/expenses                       body: ver NewExpense (montos en CENTAVOS enteros)
 *   POST …/accounting/expenses/generate-policies?period=YYYY-MM
 *   GET  …/accounting/diot?period=YYYY-MM
 *
 * Money en CENTAVOS enteros. El IVA se vuelve acreditable cuando el gasto está PAGADO (cash-basis).
 */
import api from '@/api'

export type ExpenseMetodoPago = 'PUE' | 'PPD'
export type ExpensePaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID'
export type ExpenseCategoria = 'COSTO_MERCANCIA' | 'GASTO_GENERAL' | 'ARRENDAMIENTO' | 'COMBUSTIBLE' | 'HONORARIOS' | 'SERVICIOS' | 'OTRO'
export type DiotTipoTercero = 'NACIONAL' | 'EXTRANJERO' | 'GLOBAL'

export interface ExpenseDTO {
  id: string
  proveedorRfc: string
  proveedorNombre: string
  tipoTercero: DiotTipoTercero
  comprobanteTipo: string
  metodoPago: ExpenseMetodoPago
  /** Con qué se pagó: clave SAT ('01' = efectivo). null = no se dijo. */
  formaPago: string | null
  categoria: ExpenseCategoria
  fechaEmision: string
  fechaPago: string | null
  subtotalCents: number
  descuentoCents: number
  ivaCents: number
  iva16Cents: number
  iva8Cents: number
  iepsCents: number
  isrRetenidoCents: number
  ivaRetenidoCents: number
  totalCents: number
  deducible: boolean
  ivaAcreditable: boolean
  paymentStatus: ExpensePaymentStatus
  paidCents: number
  paidPeriod: string | null
  posted: boolean
  uuid: string | null
  serie: string | null
  folio: string | null
  source: string
  status: string
  createdAt: string
  /** Solo al CREAR: por su importe, el gasto parece una inversión → sugerir registrarlo como activo fijo. */
  fixedAssetSuggestion?: boolean
}

export interface ExpensesResponse {
  needsFiscalSetup: boolean
  organizationId: string | null
  rfc: string | null
  /** Una página (200), de la más nueva a la más vieja. */
  expenses: ExpenseDTO[]
  /** De todo el periodo, no sólo de esta página. */
  summary: { count: number; totalCents: number; ivaCents: number; deducibleCents: number }
  /** null: ya no hay más. Un SERVIDOR de antes no lo manda. */
  nextCursor?: string | null
}

export interface NewExpense {
  proveedorRfc: string
  proveedorNombre: string
  fechaEmision: string
  subtotalCents: number
  ivaCents?: number
  /** Cuánto se compró a cada tasa, sin IVA (la DIOT lo pide). Entre las cinco suman la compra; `noObjeto` es lo que no causa IVA. */
  iva16BaseCents?: number
  iva8BaseCents?: number
  iva0BaseCents?: number
  exentoBaseCents?: number
  noObjetoBaseCents?: number
  /** El IVA no sale de lo comprado, y quien captura confirmó que así viene en su factura. */
  ivaComoEnLaFactura?: boolean
  /** Cuánto del IVA fue al 8 %: sólo si la misma factura trae compras al 16 % y al 8 %. */
  iva8Cents?: number
  totalCents: number
  descuentoCents?: number
  iepsCents?: number
  ivaRetenidoCents?: number
  isrRetenidoCents?: number
  metodoPago?: ExpenseMetodoPago
  /** Con qué se pagó: clave SAT ('01' = efectivo ⇒ sale de la caja; lo demás, del banco). */
  formaPago?: string | null
  categoria?: ExpenseCategoria
  fechaPago?: string | null
  paid?: boolean
  deducible?: boolean
  ivaAcreditable?: boolean
  uuid?: string | null
  folio?: string | null
}

export interface GenerateExpensePoliciesResult {
  needsFiscalSetup: boolean
  missingMappings: string[]
  period: string | null
  candidates: number
  posted: number
  alreadyPosted: number
  skipped: number
}

export interface DiotRow {
  proveedorRfc: string
  proveedorNombre: string
  tipoTercero: DiotTipoTercero
  tipoTerceroCodigo: string
  base16Cents: number
  iva16Cents: number
  base8Cents: number
  iva8Cents: number
  base0Cents: number
  exentoCents: number
  ivaRetenidoCents: number
  ivaAcreditableCents: number
  /** Lo que se pagó y no se acredita. Ausente con un SERVIDOR anterior a hz:5c5a6715:D1. */
  ivaNoAcreditableCents?: number
  comprobantes: number
}

export interface DiotResponse {
  needsFiscalSetup: boolean
  organizationId: string | null
  rfc: string | null
  period: string
  rows: DiotRow[]
  totals: {
    proveedores: number
    comprobantes: number
    base16Cents: number
    iva16Cents: number
    base8Cents: number
    iva8Cents: number
    base0Cents: number
    exentoCents: number
    ivaRetenidoCents: number
    ivaAcreditableCents: number
    ivaNoAcreditableCents?: number
    /** Con IVA y sin decir cuánto se compró a esa tasa: ese importe se calculó. Ausente con un SERVIDOR anterior a hz:45f9fb9c:D1. */
    comprobantesSinTasa?: number
  }
  cuadraConIvaFlujo: boolean
}

/**
 * El mismo criterio que `efectivoNoDeducible` del SERVIDOR (LISR art. 27-III), sólo para avisar ANTES de guardar: quien decide es él.
 * En efectivo no es deducible lo que pasa de $2,000 (con IVA) ni el combustible, de cualquier monto.
 */
export function porQueNoEsDeducible(formaPago: string, categoria: ExpenseCategoria, totalCents: number): 'combustible' | 'monto' | null {
  if (formaPago !== '01') return null
  if (categoria === 'COMBUSTIBLE') return 'combustible'
  return totalCents > 2000_00 ? 'monto' : null
}

const base = (venueId: string) => `/api/v1/dashboard/venues/${venueId}/accounting/expenses`

export async function getExpenses(
  venueId: string,
  filters: { period?: string; paymentStatus?: ExpensePaymentStatus; proveedorRfc?: string; cursor?: string } = {},
): Promise<ExpensesResponse> {
  // Con plazo: sin él, una respuesta que nunca llega deja la lista en «Cargando» y sin «Reintentar».
  const res = await api.get<ExpensesResponse>(base(venueId), { params: filters, timeout: 30_000 })
  return res.data
}

export async function createExpense(venueId: string, expense: NewExpense): Promise<ExpenseDTO> {
  const res = await api.post<ExpenseDTO>(base(venueId), expense)
  return res.data
}

/** Importa un gasto desde el XML (texto) de un CFDI recibido. */
export async function importExpenseXml(venueId: string, xml: string): Promise<ExpenseDTO> {
  const res = await api.post<ExpenseDTO>(`${base(venueId)}/import-xml`, { xml })
  return res.data
}

export async function generateExpensePolicies(venueId: string, period?: string): Promise<GenerateExpensePoliciesResult> {
  const res = await api.post<GenerateExpensePoliciesResult>(`${base(venueId)}/generate-policies`, null, { params: period ? { period } : {} })
  return res.data
}

export async function getDiot(venueId: string, period?: string): Promise<DiotResponse> {
  const res = await api.get<DiotResponse>(`/api/v1/dashboard/venues/${venueId}/accounting/diot`, { params: period ? { period } : {} })
  return res.data
}

export interface MarkPaidResult {
  needsFiscalSetup: boolean
  notFound: boolean
  alreadyPaid: boolean
  marked: boolean
  paymentPosted: boolean
  missingMappings: string[]
}

export async function markExpensePaid(venueId: string, expenseId: string, fechaPago: string, formaPago: string): Promise<MarkPaidResult> {
  const res = await api.post<MarkPaidResult>(`${base(venueId)}/${expenseId}/pay`, { fechaPago, formaPago })
  return res.data
}

export const expenseKeys = {
  all: ['expenses'] as const,
  list: (venueId: string | null, filters?: Record<string, string | undefined>) => [...expenseKeys.all, venueId, filters ?? 'all'] as const,
  // Bajo `all`: registrar, importar o pagar un gasto también la vuelve a pedir.
  diot: (venueId: string | null, period: string) => [...expenseKeys.all, 'diot', venueId, period] as const,
}
