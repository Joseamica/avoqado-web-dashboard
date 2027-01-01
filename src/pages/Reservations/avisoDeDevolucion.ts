import type { TFunction } from 'i18next'

import type { DepositAnswer, Reservation } from '@/types/reservation'

import type { Aviso } from './useAccionDelAnticipo'

/**
 * hz:0e9fdf20:D5: su banco manda sobre este pago, o `null`. En la ficha va primero: `depositSettledAt` lo taparía con «Ya se descontó en la
 * caja». «Reembolsado» sin `refundStatus` no lo devolvió el negocio: se lo regresó su banco.
 */
export function loQueDiceSuBanco(
  t: TFunction<'reservations'>,
  { status, depositStatus, refundStatus }: Pick<Reservation, 'status' | 'depositStatus' | 'refundStatus'>,
): string | null {
  const dice =
    depositStatus === 'DISPUTED'
      ? 'detail.deposit.disputed'
      : depositStatus === 'REFUNDED' && !refundStatus && 'detail.deposit.returnedByBank'
  if (!dice) return null
  return status === 'PENDING' || status === 'CONFIRMED' ? `${t(dice)} ${t('detail.deposit.chargeInFull')}` : t(dice)
}

const YA_HABIAN_CONTESTADO = { REFUND: 'alreadyRefunding', KEEP: 'alreadyKept', SETTLED: 'alreadySettled' } as const

/**
 * hz:0e9fdf20:D4: lo que hay que decir cuando el SERVIDOR contesta 200 y su dinero no quedó como se pidió. Si no quedó nada decidido: a
 * quien contestó le acaban de quitar el permiso, o esa respuesta ya no se podía. Con `mandado`, también si otra persona contestó antes
 * (vale lo de ella) o si el banco rechazó la devolución: a nadie se le promete un dinero que no va. `null`: quedó como se pidió. `hecho`:
 * lo que sí quedó («Reservación cancelada»), que va primero para que no parezca que tampoco.
 */
export function avisoSinGuardar(
  t: TFunction<'reservations'>,
  reservation: Reservation,
  hecho?: string,
  mandado?: DepositAnswer,
): Aviso | null {
  const { depositStatus, refundStatus, depositSettledAt } = reservation
  const delBanco = loQueDiceSuBanco(t, reservation)
  // La devolución va primero: con «Le cobramos todo» quedan las dos, y se le devuelven.
  const quedo = refundStatus ? 'REFUND' : depositSettledAt ? 'SETTLED' : depositStatus === 'FORFEITED' ? 'KEEP' : null
  const queDecir = () => {
    if (delBanco) return delBanco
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
