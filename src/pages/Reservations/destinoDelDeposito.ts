import type { DepositAnswer, Reservation } from '@/types/reservation'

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

/** La cita cuando ya se contestó por su dinero, mientras se relee. Lo que el SERVIDOR no manda sigue sin venir. */
export const yaContestada = (r: Reservation): Partial<Reservation> => ({
  depositQuestion: null,
  depositDecision: r.depositDecision && null,
  depositRefundable: r.depositRefundable && false,
})
