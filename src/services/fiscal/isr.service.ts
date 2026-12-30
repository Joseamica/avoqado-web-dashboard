/**
 * ISR — pago provisional (Capa B fiscal) service. Gated PREMIUM (CFDI).
 *   GET /api/v1/dashboard/venues/:venueId/accounting/isr?period=YYYY-MM&regime=RESICO|GENERAL
 * Money en CENTAVOS enteros. Es una ESTIMACIÓN preliminar; el número final lo valida el contador.
 */
import api from '@/api'

export type IsrRegime = 'RESICO' | 'GENERAL'

export interface IsrProvisionalResponse {
  needsFiscalSetup: boolean
  organizationId: string | null
  rfc: string | null
  period: string
  regime: IsrRegime
  venueIds: string[]
  ingresosMesCents: number
  ingresosAcumCents: number
  deduccionesAcumCents: number
  /** Costo de ventas acumulado del ejercicio (inventario consumido, FIFO) — deducible en GENERAL. */
  costoVentasAcumCents: number
  /** Deducción de inversiones (depreciación de activos fijos) acumulada del ejercicio — GENERAL. */
  deduccionInversionesAcumCents: number
  /** Pérdida fiscal de ejercicios anteriores aplicada en el periodo (topada) — GENERAL. */
  perdidasFiscalesAplicadaCents: number
  utilidadFiscalCents: number
  tasaResico: number | null
  isrCausadoCents: number
  pagosProvisionalesPreviosCents: number
  /** Retención de ISR en ventas capturada del periodo (clientes morales) — reduce el ISR a pagar. */
  retencionesIsrCents: number
  isrAPagarCents: number
  excedeTopeResico: boolean
  zeroActivity: boolean
  computedAt16Percent: boolean
  rfcSpansMultipleOrgs: boolean
  /** SIEMPRE true: es una estimación preliminar, no la cifra final a declarar. */
  isEstimate?: boolean
  /**
   * Tarjetas de regalo (ruling B4): el ISR estimado NO incluye las tarjetas cobradas y SÍ lo pagado con saldo; el server manda
   * este aviso en español, con las cifras, sólo cuando hay alguna. Opcional: un server sin tarjetas no lo manda.
   */
  avisoTarjetasDeRegalo?: string
  /**
   * Las cifras con las que el server arma ese aviso (centavos, sin IVA, netas de devoluciones; negativas = más devoluciones que
   * ventas). Con ellas el panel arma el aviso en su idioma; opcionales: un server viejo no las manda.
   */
  tarjetasCobradasNoIncluidasCents?: number
  pagadoConSaldoIncluidoCents?: number
  /**
   * hz:7dc9092c:D18: las cifras de los otros dos avisos que el server pega al de tarjetas (devoluciones a saldo a favor, S8b, y costo
   * de lo vendido que la persona física no resta, D18); sólo cuando su aviso va en el texto. Opcionales: un server viejo no las manda.
   */
  devueltoASaldoAvisadoCents?: number
  costoDeVentasNoRestadoCents?: number
  /**
   * hz:7dc9092c:D18 (D18b): RFC de 12 caracteres. En GENERAL la sociedad paga por coeficiente de utilidad (LISR art. 14): ingresos ×
   * coeficiente − PTU − pérdidas, al 30 %. Opcionales: un server viejo no los manda.
   */
  personaMoral?: boolean
  /** D18b · sociedad: la retención de ISR acumulada del ejercicio, la que se acredita (`retencionesIsrCents` es la del mes). */
  retencionesIsrAcumCents?: number
  coeficienteDeUtilidad?: number | null
  /** Mes AAAA-MM desde el que aplica el coeficiente usado. */
  coeficienteDesde?: string | null
  /** PTU pagada en el ejercicio (capturada) y la parte que se restó hasta este mes (octavos de mayo a diciembre, topada). */
  ptuPagadaCents?: number
  ptuAplicadaCents?: number
}

export async function getIsrProvisional(venueId: string, period?: string, regime: IsrRegime = 'RESICO'): Promise<IsrProvisionalResponse> {
  const res = await api.get<IsrProvisionalResponse>(`/api/v1/dashboard/venues/${venueId}/accounting/isr`, {
    params: { ...(period ? { period } : {}), regime },
  })
  return res.data
}

export const isrKeys = {
  all: ['isr'] as const,
  byPeriod: (venueId: string | null, period: string, regime: IsrRegime) => [...isrKeys.all, venueId, period, regime] as const,
}

/**
 * D18b: los dos 409 con los que el ISR de una sociedad NO tiene número (falta el coeficiente de enero, o el RFC está en varias
 * organizaciones). No se reintentan ni se muestran importes: es un dato que falta, no una falla.
 */
export const CODIGOS_SIN_NUMERO = ['FALTA_COEFICIENTE_DE_UTILIDAD', 'RFC_EN_VARIAS_ORGANIZACIONES'] as const
export type CodigoSinNumero = (typeof CODIGOS_SIN_NUMERO)[number]
type RespuestaDeError = { response?: { data?: { code?: unknown; details?: { periodo?: unknown } } } } | null | undefined

export function codigoSinNumero(error: unknown): CodigoSinNumero | null {
  const code = (error as RespuestaDeError)?.response?.data?.code
  return CODIGOS_SIN_NUMERO.find(c => c === code) ?? null
}

/** El mes AAAA-MM cuyo coeficiente falta (el enero del ejercicio), si el server lo mandó. */
export function periodoSinCoeficiente(error: unknown): string | null {
  const p = (error as RespuestaDeError)?.response?.data?.details?.periodo
  return typeof p === 'string' && /^\d{4}-\d{2}$/.test(p) ? p : null
}

/** Coeficiente de utilidad de una sociedad (D18b), «desde» un mes. accounting:read / accounting:manage. */
export interface ProfitCoefficientResponse {
  needsFiscalSetup: boolean
  personaMoral: boolean
  rfc: string | null
  period: string
  coeficiente: number | null
  desde: string | null
  ptuPagadaCents: number
  capturadoEnEsteMes: boolean
  /** El RFC está en locales de otra organización: el SERVIDOR niega la captura (409). Opcional: el SERVIDOR de D18b r1 no lo mandaba. */
  rfcEnVariasOrganizaciones?: boolean
}

export async function getProfitCoefficient(venueId: string, period: string): Promise<ProfitCoefficientResponse> {
  const res = await api.get<ProfitCoefficientResponse>(`/api/v1/dashboard/venues/${venueId}/accounting/isr-coefficient`, {
    params: { period },
  })
  return res.data
}

export async function setProfitCoefficient(
  venueId: string,
  input: { period: string; coeficiente?: number; ptuPagadaCents?: number },
): Promise<ProfitCoefficientResponse> {
  const res = await api.put<ProfitCoefficientResponse>(`/api/v1/dashboard/venues/${venueId}/accounting/isr-coefficient`, input)
  return res.data
}

export const profitCoefficientKeys = {
  all: ['isrCoefficient'] as const,
  byPeriod: (venueId: string | null, period: string) => [...profitCoefficientKeys.all, venueId, period] as const,
}
