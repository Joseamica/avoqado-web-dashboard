import api from '@/api'
import { PLAZO_CON_LLAVE } from '@/lib/respuestaDudosa'

/**
 * El paquete de clases vendido en la tienda es un renglón del folio y su dinero está apartado: sólo «Devolver paquete» lo devuelve
 * (hz:433063d4:D18). Contrato del SERVIDOR (Tasks 18–21), copiado tal cual. Dinero en CENTAVOS (`…Cents`), como lo manda el servidor.
 */
export type DestinoEfectivo = 'GAVETA' | 'EFECTIVO_ESCOGIDO' | 'TRANSFERENCIA' | 'SALDO_A_FAVOR' | 'MISMO_MEDIO'
export type PermisoDeReembolso = 'payments:refund' | 'payments:refund-to-cash'
export type CreditPurchaseStatus = 'ACTIVE' | 'EXHAUSTED' | 'EXPIRED' | 'REFUNDED'

export type EstadoDelPaqueteEnElFolio = {
  puede: { devolver: boolean; retirar: boolean; absorber: boolean; quitarAviso: boolean }
  caso: null | {
    faltanteCents: number
    conservadoVentaCents: number
    pideCents: number
    evidencia: Array<{
      refundPaymentId: string
      amountCents: number
      at: string
      terminal: string | null
      last4: string | null
      /** Opcionales: un SERVIDOR anterior no los manda (sin `origen` se dice «en la terminal», como siempre). */
      origen?: 'TERMINAL' | 'POR_FUERA'
      /** Quién la anotó (sólo `POR_FUERA`). */
      quien?: string | null
    }>
  }
  avisos: Array<{ id: string; amountCents: number; at: string }>
  devolucionesDelFolio: Array<{ refundPaymentId: string; amountCents: number; at: string; deLaPuerta: boolean }>
  /** Sólo con `payments:read`: lo más que se puede devolver de la venta sin «Devolver paquete». */
  topeSinPaqueteCents?: number
  /** Sólo con `payments:read`: lo que el negocio absorbió del faltante y cuándo. */
  absorcion?: { cents: number; at: string } | null
  paquetes: Array<{
    orderItemId: string
    name: string
    totalCents: number
    devueltoCents: number
    estado: 'SIN_PAGAR' | 'RETENIDO' | 'ENTREGADO' | 'DEVUELTO'
    devueltoFueraDespuesDelRetiroCents: number
    devolverMas: boolean
    compra: null | {
      id: string
      status: CreditPurchaseStatus
      clases: Array<{ productId: string; nombre: string; total: number | null; restantes: number | null }>
      /** hz:05efe1a4:D3: los tipos de lo que trae, para contar en «clases» o en «créditos». Ausente = SERVIDOR viejo. */
      productTypes?: (string | null)[]
      ilimitado: boolean
      vencido: boolean
      movimientos: number
    }
    sugeridoCents: number | null
    cobros: Array<{
      paymentId: string
      metodo: string
      etiqueta: string
      last4: string | null
      quedanVentaCents: number
      quedanPropinaCents: number
      destinos: Array<{ destino: DestinoEfectivo; permisoRequerido: PermisoDeReembolso }>
      porFuera: boolean
      /** `true` sólo si es una tarjeta cobrada en una terminal de Avoqado. Opcional: un SERVIDOR anterior no lo manda (el panel lo infiere). */
      seDevuelveEnLaTerminal?: boolean
      /** Opcionales (un SERVIDOR anterior no los manda): cuándo se cobró y de cuánto fue el cobro, para distinguir dos cobros con la misma tarjeta. */
      at?: string
      totalCents?: number
      devolucionesPrevias: Array<{ refundPaymentId: string; amountCents: number; quien: string | null; origen: string; at: string }>
    }>
  }>
}
export type PaqueteDelFolio = EstadoDelPaqueteEnElFolio['paquetes'][number]
export type CobroDelPaquete = PaqueteDelFolio['cobros'][number]
type ClasesVistas = Array<{ productId: string; restantes: number | null }>

export interface DevolverPaqueteBody {
  idempotencyKey: string
  paymentId: string
  amountCents: number
  destino: DestinoEfectivo
  clasesVistas: ClasesVistas
  movimientosVistos: number
  devolucionesDelFolioVistas: string[]
}
export interface DevolucionPorFueraBody {
  idempotencyKey: string
  paymentId: string
  devolucionesDelFolioVistas: string[]
  receiptNumber: string | null
  description: string | null
  paquetes: Array<{ orderItemId: string; amountCents: number; clasesVistas: ClasesVistas; movimientosVistos: number }>
  loDemasCents: number
  propinaCents: number
}
export interface RetirarPaqueteBody {
  idempotencyKey: string
  clasesVistas: ClasesVistas
  movimientosVistos: number
  faltanteVistoCents: number | null
}
/** «Retirar» y «absorber» desde el caso releen: si la cuenta ya no tiene faltante, cierran el caso y lo dicen. */
export type ResultadoDelCaso = { resultado?: 'YA_TIENE_DINERO' | string } | undefined

const base = (venueId: string, orderId: string) => `/api/v1/dashboard/venues/${venueId}/orders/${orderId}/credit-packs`

export const paqueteDelFolioKey = (venueId: string, orderId: string) => ['creditPackFolio', venueId, orderId] as const

export async function getPaqueteDelFolio(venueId: string, orderId: string): Promise<EstadoDelPaqueteEnElFolio> {
  return (await api.get(base(venueId, orderId))).data
}

export async function devolverPaquete(
  venueId: string,
  orderId: string,
  orderItemId: string,
  body: DevolverPaqueteBody,
): Promise<{ refundPaymentId: string; paquete: PaqueteDelFolio }> {
  return (await api.post(`${base(venueId, orderId)}/${orderItemId}/refund`, body, PLAZO_CON_LLAVE)).data
}

/** Las devoluciones que dejó la captura (`refundPaymentIds`); un SERVIDOR anterior pudo no mandarlas. */
export type CapturaPorFuera = { captureId?: string; refundPaymentIds?: string[] }

export async function registrarDevolucionPorFuera(
  venueId: string,
  orderId: string,
  body: DevolucionPorFueraBody,
): Promise<CapturaPorFuera> {
  return (await api.post(`${base(venueId, orderId)}/external-refund`, body, PLAZO_CON_LLAVE)).data
}

export async function retirarPaquete(
  venueId: string,
  orderId: string,
  orderItemId: string,
  body: RetirarPaqueteBody,
): Promise<ResultadoDelCaso> {
  return (await api.post(`${base(venueId, orderId)}/${orderItemId}/retire`, body, PLAZO_CON_LLAVE)).data
}

export async function absorberFaltante(
  venueId: string,
  orderId: string,
  body: { idempotencyKey: string; faltanteVistoCents: number },
): Promise<ResultadoDelCaso> {
  return (await api.post(`${base(venueId, orderId)}/absorb`, body, PLAZO_CON_LLAVE)).data
}

export async function quitarAvisoDelPaquete(venueId: string, orderId: string, noticeId: string): Promise<unknown> {
  return (await api.post(`${base(venueId, orderId)}/notices/${noticeId}/dismiss`, {})).data
}

/**
 * El código del rechazo: a saldo a favor, `issuePosRefund` lo envuelve en `STORE_CREDIT_REJECTED` con el original en
 * `details.originalCode` (`rechazoDeSaldo.ts`); así lo siguen leyendo las apps del POS sin cambio.
 */
export function codigoDelPaquete(err: unknown): string | undefined {
  const data = (err as { response?: { data?: { code?: unknown; details?: { originalCode?: unknown } } } } | null)?.response?.data
  const code = data?.details?.originalCode ?? data?.code
  return typeof code === 'string' && code !== '' ? code : undefined
}
