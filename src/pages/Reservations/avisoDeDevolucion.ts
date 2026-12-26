import type { TFunction } from 'i18next'

import type { DepositAnswer, Reservation } from '@/types/reservation'

import type { Aviso } from './useAccionDelAnticipo'

/**
 * hz:0e9fdf20:D4: se contestó qué hacer con su dinero y el SERVIDOR lo dejó como estaba (contesta 200): a quien contestó le acaban de
 * quitar el permiso, o esa respuesta ya no se podía. `null`: sí quedó algo decidido. `hecho`: lo que sí quedó («Reservación cancelada»),
 * que va primero para que no parezca que tampoco. `mandado`: si otra persona contestó antes, vale lo de ella y se dice, para que a nadie
 * se le prometa una devolución que no va.
 */
export function avisoSinGuardar(
  t: TFunction<'reservations'>,
  { depositStatus, refundStatus, depositSettledAt }: Reservation,
  hecho?: string,
  mandado?: DepositAnswer,
): Aviso | null {
  const queda = () => {
    if (mandado === 'KEEP' && refundStatus) return 'alreadyRefunding'
    if (mandado === 'REFUND' && depositStatus === 'FORFEITED') return 'alreadyKept'
    return depositStatus !== 'PAID' || refundStatus || depositSettledAt ? null : 'notSaved'
  }
  const cual = queda()
  if (!cual) return null
  const dice = t(`detail.depositDecision.${cual}`)
  return { ...(hecho ? { title: hecho, description: dice } : { title: dice }), variant: 'destructive' }
}

/** hz:0e9fdf20:D1: pedir la devolución contesta 200 aunque el banco la rechace o siga en proceso: lo que se dice sale de `refundStatus`. */
export function avisoDeDevolucion(t: TFunction<'reservations'>, refundStatus: Reservation['refundStatus']): Aviso {
  if (refundStatus === 'FAILED') return { title: t('detail.prepayment.refundRejected'), variant: 'destructive' }
  return { title: t(refundStatus === 'SUCCEEDED' ? 'detail.prepayment.refunded' : 'detail.prepayment.refunding') }
}
