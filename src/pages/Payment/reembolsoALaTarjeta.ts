/** hz:866db0a4:D5 · Lo que comparten la ventana de reembolso y el detalle del cobro cuando el dinero regresa a la tarjeta (Stripe). */
import type { QueryClient } from '@tanstack/react-query'
import i18next from 'i18next'
import { releerVentasYPagos } from '@/hooks/use-socket-events'
import { esIdiomaEspanol, textoDelServidorEnIdioma } from '@/pages/GiftCards/giftCardText'
import type { CardRefund, CardRefundStatus } from '@/types/onlineOrdering'

/** En qué quedó cada reembolso a la tarjeta: la clave de sus textos (`refund.card.outcome.*`). */
const DESENLACE: Record<CardRefundStatus, 'enCamino' | 'hecho' | 'fallo' | 'rebotado' | 'cerrado'> = {
  REQUESTED: 'enCamino',
  SENDING: 'enCamino',
  PENDING: 'enCamino',
  SUCCEEDED: 'enCamino', // Stripe ya lo hizo, falta anotarlo en Avoqado
  RECORDED: 'hecho',
  FAILED: 'fallo',
  CANCELED: 'fallo',
  REVERSED: 'rebotado',
  RESOLVED: 'cerrado',
}
/** Un estado que este panel no conoce cuenta como en camino: nunca se ofrece otro reembolso a ciegas. */
export const desenlace = (r: Pick<CardRefund, 'status'>) => DESENLACE[r.status] ?? 'enCamino'

export const codigoDelError = (err: unknown): string | undefined => {
  const code = (err as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code
  return typeof code === 'string' ? code : undefined
}

/** `EXTERNAL_REFUND_DETECTED` · en pesos, lo que ya regresó por su Stripe y aquí no está anotado. */
export const faltaAnotar = (err: unknown): number | undefined => {
  const cents = (err as { response?: { data?: { details?: { sinAnotarCents?: unknown } } } } | null)?.response?.data?.details
    ?.sinAnotarCents
  return typeof cents === 'number' && cents > 0 ? cents / 100 : undefined
}

type T = (clave: string) => string
/** El texto de un rechazo: en español el del SERVIDOR (trae el importe); en otro idioma, el del panel por su `code`. */
export function textoDelRechazo(err: unknown, t: T, tGiftCards: T): string | undefined {
  const clave = `refund.card.errors.${codigoDelError(err)}`
  const delPanel = i18next.exists(`payment:${clave}`) ? t(clave) : undefined
  const delServidor = textoDelServidorEnIdioma(err, tGiftCards)
  return esIdiomaEspanol() ? (delServidor ?? delPanel) : (delPanel ?? delServidor)
}

/** Todo lo que enseña este cobro o sus reembolsos: el detalle, y la lista de Pagos con sus pestañas y tarjetas. */
export const releerElCobro = (qc: QueryClient, venueId: string, paymentId: string) => {
  releerVentasYPagos(qc, venueId)
  return Promise.all(
    [
      ['payment', paymentId],
      ['refunds', paymentId],
      ['payments', venueId],
    ].map(queryKey => qc.invalidateQueries({ queryKey })),
  )
}

/** Cada cuánto se vuelve a preguntar por este cobro: sólo con uno en camino. Lo normal son segundos; si le falta saldo a su Stripe, días. */
export function cadaCuantoReleer(refunds: CardRefund[] | undefined): number | false {
  const enCamino = refunds?.find(r => desenlace(r) === 'enCamino')
  if (!enCamino) return false
  return Date.now() - Date.parse(enCamino.createdAt) < 2 * 60_000 ? 5_000 : 60_000
}
