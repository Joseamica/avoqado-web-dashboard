import type { TFunction } from 'i18next'

import type { Reservation } from '@/types/reservation'

/**
 * hz:0e9fdf20:D4: se contestó qué hacer con su dinero y el SERVIDOR lo dejó como estaba (contesta 200): a quien contestó le acaban de
 * quitar el permiso, o esa respuesta ya no se podía. `null`: sí quedó algo decidido.
 */
export function avisoSinGuardar(
  t: TFunction<'reservations'>,
  { depositStatus, refundStatus, depositSettledAt }: Reservation,
): { title: string; variant: 'destructive' } | null {
  if (depositStatus !== 'PAID' || refundStatus || depositSettledAt) return null
  return { title: t('detail.depositDecision.notSaved'), variant: 'destructive' }
}

/** hz:0e9fdf20:D1: pedir la devolución contesta 200 aunque el banco la rechace o siga en proceso: lo que se dice sale de `refundStatus`. */
export function avisoDeDevolucion(
  t: TFunction<'reservations'>,
  refundStatus: Reservation['refundStatus'],
): { title: string; variant?: 'destructive' } {
  if (refundStatus === 'FAILED') return { title: t('detail.prepayment.refundRejected'), variant: 'destructive' }
  return { title: t(refundStatus === 'SUCCEEDED' ? 'detail.prepayment.refunded' : 'detail.prepayment.refunding') }
}
