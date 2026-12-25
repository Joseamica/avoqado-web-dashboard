/**
 * Pedidos en línea (panel). El servidor envuelve en `{ success, data }`.
 * Dos formas de error: transiciones `{success:false, code, error, status}` y el manejador global `{message, code?, details?}`
 * → `serverMessage` lee las dos.
 */
import api from '@/api'
import type {
  ActionResult,
  CardRefund,
  CardRefundDestino,
  CardRefundReason,
  CardRefundResolveMethod,
  CardRefundResult,
  CreditoAlDevolver,
  EfectoDeDevolucion,
  Inbox,
  GuardadoCancelOutcome,
  InboxOrder,
  MenuCategoriesSummary,
  MenuProductsPage,
  OnlineOrderingSettings,
  OnlineOrderingSettingsInput,
  OnlineOrderingSettingsSaved,
  PauseMinutes,
  RejectReason,
  ToPayResponse,
} from '@/types/onlineOrdering'

const base = (venueId: string) => `/api/v1/dashboard/venues/${venueId}/online-ordering`

export const onlineOrderingKeys = {
  settings: (v: string) => ['online-ordering', v, 'settings'] as const,
  /** D662: el estado de la tienda que Configuración vuelve a leer sola (no es hija de `settings`: no pisa el formulario). */
  storeStatus: (v: string) => ['online-ordering', v, 'store-status'] as const,
  categories: (v: string) => ['online-ordering', v, 'menu', 'categories'] as const,
  products: (v: string, q: object) => ['online-ordering', v, 'menu', 'products', q] as const,
  toPay: (v: string) => ['online-ordering', v, 'to-pay'] as const,
  inbox: (v: string) => ['online-ordering', v, 'inbox'] as const,
  order: (v: string, orderId: string) => ['online-ordering', v, 'order', orderId] as const,
  cardRefunds: (v: string, orderId: string) => ['online-ordering', v, 'order', orderId, 'card-refunds'] as const,
}

/**
 * D662 v4: `pausaSola=1` le dice al SERVIDOR que este panel entiende la pausa sola (sin él, le manda la forma de la pestaña vieja). Va en
 * la URL y no en una cabecera: el CORS del SERVIDOR no deja pasar cabeceras nuevas. `enviadoEn` (reloj del navegador, al salir) sirve
 * para volver a leer justo después de la próxima hora límite.
 */
export const getSettings = async (venueId: string): Promise<OnlineOrderingSettings> => {
  const enviadoEn = Date.now()
  const data: OnlineOrderingSettings = (await api.get(`${base(venueId)}/settings`, { params: { pausaSola: '1' } })).data.data
  return { ...data, enviadoEn }
}

/**
 * D661 · Ruling 64: este PUT NO se repite solo tras un corte (sólo él; el cliente global sigue igual). Un reenvío tardío de «prender la
 * tarjeta» llegaba después de que otra pestaña la apagó y la volvía a prender; la pantalla relee lo guardado antes de decir nada.
 */
export const updateSettings = async (venueId: string, patch: Partial<OnlineOrderingSettingsInput>): Promise<OnlineOrderingSettingsSaved> =>
  (await api.put(`${base(venueId)}/settings`, patch, { repetible: false })).data.data

export const getMenuCategories = async (venueId: string): Promise<MenuCategoriesSummary> =>
  (await api.get(`${base(venueId)}/menu/categories`)).data.data

export const getMenuProducts = async (
  venueId: string,
  q: { categoryId?: string; search?: string; cursor?: string; limit?: number },
): Promise<MenuProductsPage> => (await api.get(`${base(venueId)}/menu/products`, { params: q })).data.data

export const setMenuAvailability = async (
  venueId: string,
  body: { availableOnline: boolean; productIds?: string[]; categoryIds?: string[]; allProducts?: boolean },
): Promise<{ updated: number }> => (await api.put(`${base(venueId)}/menu/availability`, body)).data.data

/**
 * `tray:true` = la bandeja en primer plano: la cabecera le dice al servidor que mantenga abierta la tienda. `cursorEnEspera` pide la
 * siguiente página de `pagadosEnEspera` (hz:be9ff982:D1), que tiene su propio cursor.
 */
export const getInbox = async (
  venueId: string,
  opts: { tray: boolean; status?: 'all' | 'active'; cursor?: string; cursorEnEspera?: string },
): Promise<Inbox> => {
  const enviadoEn = Date.now()
  const data: Inbox = (
    await api.get(`${base(venueId)}/orders`, {
      params: {
        status: opts.status ?? 'all',
        pausaSola: '1',
        ...(opts.cursor ? { cursor: opts.cursor } : {}),
        ...(opts.cursorEnEspera ? { cursorEnEspera: opts.cursorEnEspera } : {}),
      },
      ...(opts.tray ? { headers: { 'x-online-orders-tray': '1' } } : {}),
    })
  ).data.data
  return { ...data, enviadoEn }
}

/**
 * Folios de «Nadie»: por pagar y por entregar. Sin cabecera de latido a propósito. `section`+`cursor` piden la siguiente página.
 * hz:a5bfc2b4:D1: `salidas=1` pide también los ya pagados que esperan su hora (en la URL, como `pausaSola`); un servidor viejo lo ignora.
 */
export const getToPay = async (
  venueId: string,
  params?: { section?: 'toPay' | 'toDeliver' | 'alLlegar'; cursor?: string },
): Promise<ToPayResponse> => (await api.get(`${base(venueId)}/orders/to-pay`, { params: { ...params, salidas: 1 } })).data.data

/** «Se prepara al llegar»: cancela un guardado. El desenlace dice qué pasó de verdad (puede haber llegado o vencido antes). */
export const cancelarGuardado = async (venueId: string, guardadoId: string): Promise<{ outcome: GuardadoCancelOutcome }> =>
  (await api.post(`${base(venueId)}/guardados/${guardadoId}/cancel`)).data.data

const act = async (venueId: string, orderId: string, action: string, body: object = {}): Promise<ActionResult> =>
  (await api.post(`${base(venueId)}/orders/${orderId}/${action}`, body)).data.data

export const acceptOrder = (venueId: string, orderId: string, estimatedMinutes: number) =>
  act(venueId, orderId, 'accept', { estimatedMinutes })
export const rejectOrder = (venueId: string, orderId: string, reason: RejectReason, note?: string) =>
  act(venueId, orderId, 'reject', note ? { reason, note } : { reason })
export const markReady = (venueId: string, orderId: string) => act(venueId, orderId, 'ready')
export const markDelivered = (venueId: string, orderId: string) => act(venueId, orderId, 'delivered')
/** hz:be9ff982:D1 · «Ya se entregó» de un pagado que venció sin llegada registrada: descuenta inventario, sin cocina ni dinero. */
export const markDeliveredWithoutArrival = (venueId: string, orderId: string) => act(venueId, orderId, 'entregado-sin-llegada')
export const cancelOrder = (venueId: string, orderId: string) => act(venueId, orderId, 'cancel')

export const pauseOrdering = async (
  venueId: string,
  minutes: PauseMinutes,
): Promise<{ pausedUntil: string | null; manualPause: boolean }> => (await api.post(`${base(venueId)}/pause`, { minutes })).data.data

/**
 * UN pedido en línea por el id de su cuenta, con la forma de la bandeja (la bandeja sólo guarda 24 h). `null` = 404: la cuenta no es
 * pedido en línea.
 */
export const getOnlineOrder = async (venueId: string, orderId: string): Promise<InboxOrder | null> => {
  try {
    return (await api.get(`${base(venueId)}/orders/${orderId}`)).data.data
  } catch (error) {
    if ((error as { response?: { status?: number } } | undefined)?.response?.status === 404) return null
    throw error
  }
}

/** hz:be9ff982:D1 · `efecto` va junto a `data`: qué le pasa al pedido si se reembolsa ahora. No viene en «Mi equipo» ni en un servidor viejo.
 * hz:24d26862:D8 · `credito`: qué pasa con lo que pagó con un paquete; no viene si no usó ninguno. */
export const listCardRefunds = async (
  venueId: string,
  orderId: string,
): Promise<{ refunds: CardRefund[]; efecto?: EfectoDeDevolucion; credito?: CreditoAlDevolver }> => {
  const { data, efecto, credito } = (await api.get(`${base(venueId)}/orders/${orderId}/card-refunds`)).data
  return { refunds: data, efecto, credito }
}

/**
 * 🔴 `amount` en PESOS como texto («120.50»), nunca centavos. La llave y `expectedLatestRefundId` (la última devolución que vio el
 * operador, `null` si ninguna) son los del intento: los MISMOS en sus reintentos. D661: `destino` sólo en un pedido de «Nadie»
 * (sin él, el servidor devuelve a la tarjeta, como siempre). Ruling 61: sin el reenvío automático de `api.ts` (sólo esta petición):
 * una respuesta perdida queda en duda y la hoja sólo deja «Reintentar» lo mismo. hz:be9ff982:D1: `efecto`, el que el operador vio al
 * confirmar (siempre que la lectura lo trajo).
 */
export const createCardRefund = async (
  venueId: string,
  orderId: string,
  body: {
    amount: string
    reason: CardRefundReason
    note?: string
    expectedLatestRefundId: string | null
    destino?: CardRefundDestino
    efecto?: EfectoDeDevolucion
  },
  idempotencyKey: string,
): Promise<CardRefundResult> =>
  (
    await api.post(`${base(venueId)}/orders/${orderId}/card-refund`, body, {
      headers: { 'Idempotency-Key': idempotencyKey },
      repetible: false,
    })
  ).data.data

export const resolveCardRefund = async (
  venueId: string,
  orderId: string,
  refundId: string,
  body: { method: CardRefundResolveMethod; note?: string },
): Promise<{ status: 'RESOLVED'; replay: boolean }> =>
  (await api.post(`${base(venueId)}/orders/${orderId}/card-refund/${refundId}/resolve`, body, { repetible: true })).data.data

/** `fallback` ya viene traducido por la UI (`t('…')`): nada de texto fijo en español aquí. */
export function serverMessage(error: unknown, fallback: string): string {
  const data = (error as { response?: { data?: { error?: unknown; message?: unknown } } } | undefined)?.response?.data
  const msg = data?.error ?? data?.message
  return typeof msg === 'string' && msg ? msg : fallback
}
