/** Pedidos en línea (panel). Montos en PESOS; el precio ya incluye IVA. */
import type { OperatingHours } from '@/types/reservation'

export type StoreStatus = string // 'OPEN' | 'CLOSED' | 'PAUSED' | 'OFFLINE' …: el servidor decide; la UI sólo lo etiqueta
export type StoreRequirement = 'address' | 'phone' | 'privacyNotice'

export interface StoreState {
  status: StoreStatus
  reason: string | null
  pausedUntil: string | null
  manualPause: boolean
  /** D662: la tienda se pausó sola (2 pedidos seguidos sin aceptar) hasta «Reanudar». Un servidor viejo no lo manda. */
  autoPausedAt?: string | null
}

export interface OnlineOrderingSettings {
  enabled: boolean
  minOrderAmount: number
  defaultPrepMinutes: number
  acceptsPayAtPickup: boolean
  /** Fase 2: el switch «Tarjeta en línea». Encenderlo no exige Stripe; cobrar sí (`card.merchantStatus`). */
  acceptsCardOnline: boolean
  manualPause: boolean
  pausedUntil: string | null
  hours: OperatingHours | null
  lastInboxPollAt: string | null
  /** Tienda híbrida: `false` = «Nadie» confirma (la clienta paga en caja). Opcional: un servidor viejo no lo manda (= «Mi equipo»). */
  requiresAcceptance?: boolean
  /** Último latido de un aparato que cobra folios (la terminal o el POS al abrir «Por pagar»). */
  lastToPayPollAt?: string | null
  /** `false` = para este giro conviene «Nadie». Sólo una sugerencia: el servidor nunca elige solo (R37). */
  suggestedRequiresAcceptance?: boolean
  /** `false` = el negocio aún no tiene ajustes guardados (R66); sólo entonces el panel preselecciona la sugerencia. Opcional: servidor viejo. */
  hasSavedSettings?: boolean
  store: StoreState
  /** D662: cuándo leyó el SERVIDOR `store` (ISO, tomado antes de leer). Un servidor viejo no lo manda. */
  storeReadAt?: string
  /**
   * D662 v4: la versión de los ajustes que se leyeron: ordena las lecturas junto con `storeReadAt`. Desde p2v5-r4 #5 es un entero que la
   * base sube en cada guardado, en el orden en que se confirman.
   */
  storeVersion?: number | null
  /** D662 v4: la hora límite más cercana de un pedido por aceptar (ISO): el panel vuelve a leer justo después. */
  storeNextDeadlineAt?: string | null
  /** Sólo del navegador: cuándo salió la petición (no lo manda el SERVIDOR). */
  enviadoEn?: number
  requirements: Record<StoreRequirement, boolean>
  /** Fase 2: si la tarjeta puede cobrar de verdad (Stripe del negocio). Opcional: un servidor viejo no lo manda. */
  card?: { enabled: boolean; merchantStatus: CardMerchantStatus }
  /** D661: «Pagar en línea» de «No, entran solos», su propio interruptor (apagado de fábrica). Opcional: un servidor viejo no lo manda. */
  cardOnlineNadie?: boolean
  /** D661: ¿esa tarjeta se ofrece AHORA? Sólo mientras una caja actualizada avisa a tiempo. Opcional: un servidor viejo no lo manda. */
  cardNadie?: { enabled: boolean; lastAlertAt: string | null; fastAlertAt: string | null; offeredNow: boolean }
  /** «Recibir pedidos aunque no haya nadie en caja» (sólo con «Nadie»). Opcional: un servidor viejo no lo manda y el panel no pinta el interruptor. */
  prepareOnArrival?: boolean
  /** Ninguna caja puede recibir esos pedidos todavía (prender se rechaza con 409 `NO_AL_LLEGAR_DEVICE`). */
  alLlegarBloqueo?: 'NO_AL_LLEGAR_DEVICE' | null
  /** Cajas vistas en 7 días que no verán los pedidos al llegar hasta actualizarse (tope 100). */
  alLlegarCajasViejas?: CajaVieja[]
  alLlegarCajasViejasHayMas?: boolean
  /** hz:be9ff982:D1 · «Cobrar con tarjeta aunque no haya nadie en caja»: se cobra al pedir y se prepara cuando la clienta llega. */
  cardAlLlegar?: boolean
  /**
   * hz:be9ff982:D1 · `cajaCapaz: false` = ninguna caja puede recibir esos pedidos todavía; `offeredNow` = ¿la tienda la ofrece AHORA?
   * Opcional: un servidor viejo no lo manda y el panel no pinta la casilla.
   */
  cardLlegada?: { enabled: boolean; cajaCapaz: boolean; offeredNow: boolean }
  /** hz:a5bfc2b4:D1 · Bebidas o alimentos que la barra acepta para clases que terminan en los mismos 15 min (1–100). Opcional: un servidor viejo no lo manda. */
  bebidasPorSalida?: number
  /** hz:a5bfc2b4:D1 · `cajaCapaz: false` = ninguna caja que entienda los pedidos para la salida se abrió en 7 días; `hayClases: false` = el negocio no tiene clases. Opcional: servidor viejo. */
  salidas?: { cajaCapaz: boolean; hayClases?: boolean }
}

/** hz:a5bfc2b4:D1 · A qué salida de clase va un pedido (`hora` en ISO). Opcional: un servidor viejo no lo manda y el pedido se ve como siempre. */
export interface SalidaDelPedido {
  hora: string
  clase: string
  /** Sólo en uno ya pagado que espera su hora: cuándo se manda a preparar solo (ISO). */
  sale?: string
}

export interface CajaVieja {
  deviceKey: string
  terminalId: string | null
  nombre: string | null
  app: 'TPV_PAX' | 'TPV_NEXGO' | 'POS' | 'DESCONOCIDA'
  version: string | null
  camino: 'AVISO_TPV' | 'TMS' | 'ACTUALIZADOR_POS' | 'ABRIR_APP_NUEVA'
}

export type CardMerchantStatus = 'NOT_CONNECTED' | 'NOT_CHARGEABLE' | 'READY'

/**
 * Respuesta del PUT /settings: los ajustes guardados. `store` y `requirements` sólo vienen si el servidor ya contesta con la
 * vista completa del GET; el panel no debe suponerlos (se mezcla sobre la caché y se vuelve a pedir el GET).
 */
export type OnlineOrderingSettingsSaved = Omit<OnlineOrderingSettings, 'store' | 'requirements'> &
  Partial<Pick<OnlineOrderingSettings, 'store' | 'requirements'>>

export type OnlineOrderingSettingsInput = Pick<
  OnlineOrderingSettings,
  'enabled' | 'minOrderAmount' | 'defaultPrepMinutes' | 'acceptsPayAtPickup' | 'acceptsCardOnline' | 'manualPause' | 'pausedUntil' | 'hours'
> & { requiresAcceptance: boolean; cardOnlineNadie: boolean; prepareOnArrival: boolean; cardAlLlegar: boolean; bebidasPorSalida: number }

/** 400 del PUT /settings cuando falta algo para abrir la tienda. */
export interface StoreRequirementsMissingBody {
  code: 'STORE_REQUIREMENTS_MISSING'
  details: { missing: StoreRequirement[] }
}

export interface MenuCategorySummary {
  id: string
  name: string
  active: boolean
  total: number
  online: number
  onlineWithoutPhoto: number
}

/** Agregado exacto del servidor (`truncated` = hay más categorías que el tope). */
export interface MenuCategoriesSummary {
  categories: MenuCategorySummary[]
  totals: { total: number; online: number; onlineWithoutPhoto: number }
  truncated: boolean
}

export interface MenuProductItem {
  id: string
  name: string
  price: number
  imageUrl: string | null
  active: boolean
  availableOnline: boolean
  categoryId: string | null
}

export interface MenuProductsPage {
  items: MenuProductItem[]
  nextCursor: string | null
  total: number
}

export type OnlineOrderStatus =
  'PENDING_ACCEPTANCE' | 'ACCEPTED' | 'READY' | 'COMPLETED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED_BY_CUSTOMER' | 'CANCELLED_BY_STAFF'

export interface InboxOrder {
  orderId: string
  onlineOrderId: string
  orderNumber: string | number
  status: OnlineOrderStatus
  paymentMode: string
  customerName: string | null
  customerPhone: string | null
  note: string | null
  createdAt: string
  acceptDeadlineAt: string | null
  estimatedReadyAt: string | null
  total: number
  remaining: number
  paymentStatus: string
  needsPrint: boolean
  /** `creditPackId` (opcional): el renglón es un paquete de clases. */
  items: Array<{
    name: string
    quantity: number
    note: string | null
    modifiers: Array<{ name: string; quantity: number }>
    creditPackId?: string | null
  }>
  // Fase 2 (tarjeta). Opcionales: el servidor publicado puede no traerlos.
  /** `AUTHORIZED` = tarjeta apartada (falta aceptar) · `CONFIRMING` = cobrándose · `null` = al recoger, ya cobrado o sin cargo vivo. */
  cardStatus?: 'AUTHORIZED' | 'CONFIRMING' | null
  /** El cargo con su estado real, en PESOS; `null` en pagar al recoger. */
  card?: {
    status: CardChargeStatus
    amount: number
    capturedAmount: number | null
    authorizedAt: string | null
    capturedAt: string | null
  } | null
  rejectReason?: RejectReason | 'PAYMENT_FAILED' | null
  /** `false` = folio de «Nadie» (se cobra en caja); ausente en servidores viejos. */
  requiresAcceptance?: boolean
  // Tienda híbrida parte 2 (S14). Opcionales: el servidor publicado puede no traerlos.
  /** De qué clienta es la cuenta: su id y su nombre corto («Ana L.»); `null` sin cuenta. Nunca su contacto. */
  cliente?: { id: string; nombre: string } | null
  /** Las filas de descuento de la cuenta (hasta 10, en el orden en que se aplicaron), en PESOS. */
  beneficios?: Array<{ nombre: string; monto: number }>
  /** Cuántas filas de descuento tiene la cuenta; si pasa de `beneficios.length`, se dice «y N más». */
  beneficiosTotal?: number
  // D661 (tarjeta en «Nadie»), ISO o `null`. Opcionales: un servidor viejo no los manda. Manda `refundedAt` > `refundRequestedAt` > `notPickedUpAt`.
  /** El cierre del día lo dio por «No lo recogió» (pagado con tarjeta y nunca entregado). */
  notPickedUpAt?: string | null
  /** «Devolviendo…»: la devolución está reservada; no se entrega. */
  refundRequestedAt?: string | null
  /** «Devuelto». */
  refundedAt?: string | null
  // hz:be9ff982:D1 (pagado con tarjeta con la caja apagada), ISO o `null`. Opcionales: un servidor viejo no los manda.
  /** Cuándo la caja registró que llegó por él. */
  arrivedAt?: string | null
  /** Hasta cuándo puede llegar por él: en `pagadosEnEspera` y en el detalle de la venta (`null` = no aplica). */
  pickupDeadlineAt?: string | null
  /** Venció sin que nadie registrara su llegada. Viene donde viene `pickupDeadlineAt`. */
  noArrivalAt?: string | null
  /**
   * D661 · Ruling 60: el estado REAL del dinero devuelto, con la misma regla del seguimiento público: `PENDING` en camino, `DONE` hecha,
   * `REVERSED` el banco la regresó y se le debe a la clienta (`refundedAt` se queda para que el pedido siga cerrado). `null` sin
   * devolución; ausente en un servidor viejo (entonces mandan las fechas de arriba).
   */
  refund?: { status: 'PENDING' | 'DONE' | 'REVERSED'; medio: 'TARJETA' | 'SALDO' | 'EFECTIVO' | 'TRANSFERENCIA' } | null
}

export type CardChargeStatus =
  'PENDING_AUTH' | 'AUTHORIZED' | 'CAPTURING' | 'CAPTURED' | 'CAPTURE_FAILED' | 'RELEASING' | 'RELEASED' | 'ABANDONED'

export interface Inbox {
  serverTime: string
  /** D662 v4 (con `pausaSola=1`): cuándo leyó el SERVIDOR `store` y la próxima hora límite por aceptar. */
  storeReadAt?: string
  storeVersion?: number | null
  storeNextDeadlineAt?: string | null
  /** Sólo del navegador: cuándo salió la petición. */
  enviadoEn?: number
  counts: { pending: number; accepted: number; ready: number; active: number; done: number; acceptedTeam?: number; sinLlegada?: number }
  orders: InboxOrder[]
  truncated: boolean
  nextCursor: string | null
  /**
   * hz:be9ff982:D1 · Los pagados con tarjeta que esperan su llegada (`counts.sinLlegada`: cuántos vencieron sin ella). Los dos faltan en
   * un servidor viejo, si esa lectura falló sola y en la siguiente página de los activos: faltar NO dice «no hay».
   */
  pagadosEnEspera?: { orders: InboxOrder[]; total: number; nextCursor: string | null }
  store: (StoreState & { status: StoreStatus }) | null
}

/** Un folio de «Nadie» (la cuenta con su pedido). Los campos de la tienda híbrida son opcionales para las formas viejas. */
export interface FolioOrder extends InboxOrder {
  /** Hora del pago (ISO); el servidor puede no mandarla. */
  paidAt?: string | null
  channel?: string | null
  /** hz:a5bfc2b4:D1: en «Por entregar», espera su hora el que la trae (ya soltado llega sin ella); la hora sólo se dice si trae `sale`. */
  salida?: SalidaDelPedido
  esDeSalida?: true
}

/** Un pedido guardado «Se prepara al llegar» (sin caja prendida o fuera de horario). `total` en PESOS. */
export interface GuardadoParaCaja {
  guardadoId: string
  folio: string
  customerName: string | null
  total: number
  lines: Array<{ name: string; quantity: number; note?: string | null; modifiers?: Array<{ name: string; quantity: number }> }>
  valeHasta: string
  abrimos: string | null
  createdAt: string
  /** `null` = vivo; cerrado en las últimas 2 h si trae valor. `YA_LLEGO` sólo lo escribe el panel en su caché al cancelar (el SERVIDOR no lista un guardado que llegó: ya es un folio de «Por pagar»). */
  desenlace: null | 'VENCIDO' | 'CANCELADO' | 'YA_LLEGO'
  salida?: SalidaDelPedido
}

export type GuardadoCancelOutcome = 'CANCELADO' | 'CANCELADO_POR_CLIENTA' | 'YA_LLEGO' | 'VENCIDO'

/** `GET …/online-ordering/orders/to-pay` (sin latido: el panel no cuenta como aparato que cobra). Dinero en PESOS. */
export interface ToPayResponse {
  serverTime: string
  enabled: boolean
  requiresAcceptance: boolean
  showTile: boolean
  pollSeconds: number
  /** `enEspera` (hz:a5bfc2b4:D1): cuántos de `toDeliver` esperan su hora. Opcional: un servidor viejo no lo manda. */
  counts: { toPay: number; toDeliver: number; enEspera?: number; alLlegar?: number }
  toPay: FolioOrder[]
  toDeliver: FolioOrder[]
  /** Ausente en un servidor viejo. */
  alLlegar?: GuardadoParaCaja[]
  nextCursors: { toPay: string | null; toDeliver: string | null; alLlegar?: string | null }
  store: (StoreState & { status: StoreStatus }) | null
}

export type RejectReason = 'OUT_OF_ITEMS' | 'CLOSED' | 'TOO_BUSY' | 'OTHER'

export interface ActionResult {
  status: OnlineOrderStatus
  estimatedReadyAt?: string
  unchanged?: boolean
}

export type PauseMinutes = 15 | 30 | 60 | null

// ── Devolver a la tarjeta (fase 2). Montos en PESOS como texto con 2 decimales («120.50»), nunca centavos. ──
export type CardRefundStatus =
  'REQUESTED' | 'SENDING' | 'PENDING' | 'SUCCEEDED' | 'RECORDED' | 'FAILED' | 'CANCELED' | 'REVERSED' | 'RESOLVED'
export type CardRefundReason = 'RETURNED_GOODS' | 'ACCIDENTAL_CHARGE' | 'CANCELLED_ORDER' | 'FRAUDULENT_CHARGE' | 'OTHER'
export type CardRefundResolveMethod = 'CASH' | 'BANK_TRANSFER'
/** D661: a dónde va el dinero. `CARD` (lo de siempre) o `STORE_CREDIT`, saldo a favor en el negocio (sólo pedidos de «Nadie»). */
export type CardRefundDestino = 'CARD' | 'STORE_CREDIT'
/** hz:be9ff982:D1 · Qué le pasa al pedido si se reembolsa ahora. Lo calcula el SERVIDOR; el panel lo enseña y lo manda igual al confirmar. */
export type EfectoDeDevolucion = 'EN_ESPERA' | 'SIN_LLEGADA' | 'POR_ENTREGAR' | 'ENTREGADO'
/** hz:24d26862:D8 · Si se reembolsa, lo que se pagó con un paquete ¿vuelve solo al paquete? Lo calcula el SERVIDOR; el panel sólo lo dice. */
export type CreditoAlDevolver = 'REGRESA' | 'NO_REGRESA'

export interface CardRefund {
  id: string
  status: CardRefundStatus
  amount: string
  reason: CardRefundReason
  note: string | null
  stripeRefundId: string | null
  refundPaymentId: string | null
  feeRefunded: string | null
  createdAt: string
  /** D661: `true` = se devolvió a saldo a favor (nace `RESOLVED`, sin Stripe). Opcional: un servidor viejo no lo manda. */
  toStoreCredit?: boolean
  /** Sólo si falló DESPUÉS de hecha: «Devolver por otro medio» mientras `resolvedAt` sea null. */
  reversal: {
    failureReason: string | null
    detectedAt: string
    /** `STRIPE` (directo en su Stripe) sólo en una liga de pago (hz:866db0a4:D5). */
    resolvedMethod: CardRefundResolveMethod | 'STRIPE' | null
    resolvedAt: string | null
    resolvedNote: string | null
  } | null
}

/** `status` es el desenlace grueso (en una repetición dice `RECORDED` también para `REVERSED`/`RESOLVED`): el texto sale de `cardRefundStatus`. */
export interface CardRefundResult {
  status: 'RECORDED' | 'PENDING' | 'FAILED' | 'UNKNOWN'
  cardRefundStatus: CardRefundStatus
  cardRefundId: string
  refundId: string | null
  replay: boolean
}
