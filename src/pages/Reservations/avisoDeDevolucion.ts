import type { TFunction } from 'i18next'

import type { DepositAnswer, Reservation } from '@/types/reservation'

import type { Aviso } from './useAccionDelAnticipo'

const YA_HABIAN_CONTESTADO = { REFUND: 'alreadyRefunding', KEEP: 'alreadyKept', SETTLED: 'alreadySettled' } as const

/**
 * hz:0e9fdf20:D4: lo que hay que decir cuando el SERVIDOR contesta 200 y su dinero no quedó como se pidió. Si no quedó nada decidido: a
 * quien contestó le acaban de quitar el permiso, o esa respuesta ya no se podía. Con `mandado`, también si otra persona contestó antes
 * (vale lo de ella) o si el banco rechazó la devolución: a nadie se le promete un dinero que no va. `null`: quedó como se pidió. `hecho`:
 * lo que sí quedó («Reservación cancelada»), que va primero para que no parezca que tampoco.
 */
export function avisoSinGuardar(
  t: TFunction<'reservations'>,
  { depositStatus, refundStatus, depositSettledAt }: Reservation,
  hecho?: string,
  mandado?: DepositAnswer,
): Aviso | null {
  // La devolución va primero: con «Le cobramos todo» quedan las dos, y se le devuelven.
  const quedo = refundStatus ? 'REFUND' : depositSettledAt ? 'SETTLED' : depositStatus === 'FORFEITED' ? 'KEEP' : null
  const queDecir = () => {
    if (mandado && refundStatus === 'FAILED') return t('detail.prepayment.refundRejected')
    if (!quedo) return depositStatus === 'PAID' ? t('detail.depositDecision.notSaved') : null
    return mandado && mandado !== quedo ? t(`detail.depositDecision.${YA_HABIAN_CONTESTADO[quedo]}`) : null
  }
  const dice = queDecir()
  if (!dice) return null
  return { ...(hecho ? { title: hecho, description: dice } : { title: dice }), variant: 'destructive' }
}

/** hz:0e9fdf20:D1: pedir la devolución contesta 200 aunque el banco la rechace o siga en proceso: lo que se dice sale de `refundStatus`. */
export function avisoDeDevolucion(t: TFunction<'reservations'>, refundStatus: Reservation['refundStatus']): Aviso {
  if (refundStatus === 'FAILED') return { title: t('detail.prepayment.refundRejected'), variant: 'destructive' }
  return { title: t(refundStatus === 'SUCCEEDED' ? 'detail.prepayment.refunded' : 'detail.prepayment.refunding') }
}
