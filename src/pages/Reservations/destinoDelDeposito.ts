import type { TFunction } from 'i18next'
import { useState } from 'react'

import type { DepositAnswer, DepositDecision, Reservation } from '@/types/reservation'

/**
 * hz:0e9fdf20:D4: qué viaja al cancelar, según lo que está pintado: si la ventana dijo «Se le devuelven», eso se manda, aunque el
 * SERVIDOR ya fuera a preguntar. `falta`: se pregunta (`opciones`) y nadie ha contestado algo que todavía se pueda. Si ya había contestado
 * y al releer sólo queda devolverle, se le vuelve a preguntar: pudo elegir otra cosa.
 */
export function depositoAlCancelar(
  d: Reservation['depositDecision'],
  valor: DepositAnswer | null,
): { deposit?: DepositAnswer; falta: boolean; opciones: DepositAnswer[] } {
  if (!d?.onCancel) return { falta: false, opciones: [] }
  if (d.onCancel === 'REFUND' && !valor) return { deposit: 'REFUND', falta: false, opciones: [] }
  const opciones: DepositAnswer[] = d.onCancel === 'ASK' ? d.cancelOptions : ['REFUND']
  const deposit = opciones.find(opcion => opcion === valor)
  return { deposit, falta: !deposit, opciones }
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

/**
 * hz:0e9fdf20:D4: lo marcado en la ventana abierta, y la hora de la cita cuando se abrió. Esa hora viaja con la respuesta: si la reagendaron
 * mientras tanto, el SERVIDOR no hace nada y lo dice. Si la ficha ya enseña otra, lo marcado se borra: era para la de antes.
 */
export function useDestino(startsAt?: string) {
  const [destino, setDestino] = useState<DepositAnswer | null>(null)
  const [horaVista, setHoraVista] = useState(startsAt)
  const [horaPintada, setHoraPintada] = useState(startsAt)
  if (startsAt !== horaPintada) {
    setHoraPintada(startsAt)
    setDestino(null)
  }
  const alAbrir = () => {
    setDestino(null)
    setHoraVista(startsAt)
  }
  return { destino, setDestino, horaVista, alAbrir }
}

/** «Devolver» se ofrece aparte. Un SERVIDOR anterior no lo dice: ahí, como en D1, sólo lo que pidió el personal. */
export const seDevuelve = (r: Reservation): boolean =>
  r.depositRefundable ??
  (!!r.depositRequestedAt && r.depositStatus === 'PAID' && !r.refundStatus && !r.depositSettledAt && r.status !== 'CANCELLED')

/** Lo que pide el personal es un «anticipo»; lo que se paga al reservar en línea, un «depósito». */
export function palabraDelDeposito(
  t: TFunction<'reservations'>,
  r: Pick<Reservation, 'depositRequestedAt'>,
): { Word: string; word: string } {
  const Word = t(r.depositRequestedAt ? 'detail.prepayment.title' : 'detail.deposit.title')
  return { Word, word: Word.toLowerCase() }
}

/** hz:0e9fdf20:D24: «en efectivo» o «por transferencia», si lo dejó en la caja del punto de venta y nadie ha dicho qué se hace con eso. */
export const comoLoDejo = (t: TFunction<'reservations'>, r: Reservation): string | null =>
  r.depositPaidWith && r.depositStatus === 'PAID' && !r.refundStatus && !r.depositSettledAt
    ? t(`detail.prepayment.how.${r.depositPaidWith}`)
    : null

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
