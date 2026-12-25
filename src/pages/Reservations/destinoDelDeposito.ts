import type { TFunction } from 'i18next'

import type { DepositAnswer, DepositDecision, Reservation } from '@/types/reservation'

/**
 * hz:0e9fdf20:D4: qué viaja al cancelar, según lo que está pintado: si la ventana dijo «Se le devuelven», eso se manda, aunque el
 * SERVIDOR ya fuera a preguntar. `falta`: se pregunta y nadie ha contestado algo que todavía se pueda.
 */
export function depositoAlCancelar(
  d: Reservation['depositDecision'],
  valor: DepositAnswer | null,
): { deposit?: DepositAnswer; falta: boolean } {
  if (d?.onCancel === 'REFUND') return { deposit: 'REFUND', falta: false }
  if (d?.onCancel !== 'ASK') return { falta: false }
  return valor && d.cancelOptions.includes(valor) ? { deposit: valor, falta: false } : { falta: true }
}

/**
 * hz:0e9fdf20:D4: lo mismo al marcar «No se presentó» o contestar «No vino». Decidir sobre ese dinero pide `reservations:cancel`; quien no
 * lo tiene la marca igual, y queda sin decidir.
 */
export function depositoAlNoVenir(
  d: Reservation['depositDecision'],
  valor: DepositAnswer | null,
  puedeDecidir: boolean,
): { deposit?: DepositDecision['noShowOptions'][number]; falta: boolean } {
  if (!puedeDecidir || !d?.noShowOptions.length) return { falta: false }
  const deposit = d.noShowOptions.find(opcion => opcion === valor)
  return { deposit, falta: !deposit }
}

/** Lo que pide el personal es un «anticipo»; lo que se paga al reservar en línea, un «depósito». */
export function palabraDelDeposito(
  t: TFunction<'reservations'>,
  r: Pick<Reservation, 'depositRequestedAt'>,
): { Word: string; word: string } {
  const Word = t(r.depositRequestedAt ? 'detail.prepayment.title' : 'detail.deposit.title')
  return { Word, word: Word.toLowerCase() }
}

/** Cómo quedaron la cita y su dinero, según la respuesta del SERVIDOR. La de marcar y la de cancelar no traen nada de `yaContestada`. */
export const comoQuedo = ({ status, depositStatus, refundStatus, refundFailedReason, depositSettledAt }: Reservation) => ({
  status,
  depositStatus,
  refundStatus,
  refundFailedReason,
  depositSettledAt,
})

/** La cita cuando ya se contestó por su dinero, mientras se relee. Lo que el SERVIDOR no manda sigue sin venir. */
export const yaContestada = (r: Reservation): Partial<Reservation> => ({
  depositQuestion: null,
  depositDecision: r.depositDecision && null,
  depositRefundable: r.depositRefundable && false,
})
