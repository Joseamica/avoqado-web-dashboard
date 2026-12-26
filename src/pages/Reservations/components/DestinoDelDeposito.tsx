import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { DepositAnswer, Reservation } from '@/types/reservation'
import { Currency } from '@/utils/currency'

import { depositoAlCancelar } from '../destinoDelDeposito'

interface DestinoDelDepositoProps {
  reservation: Reservation
  opciones: DepositAnswer[]
  valor: DepositAnswer | null
  onCambio: (valor: DepositAnswer) => void
  disabled?: boolean
}

/** hz:0e9fdf20:D4: «¿Qué hacemos con sus $300?». Nada viene marcado: es dinero del cliente y lo decide una persona. */
export function DestinoDelDeposito({ reservation, opciones, valor, onCambio, disabled }: DestinoDelDepositoProps) {
  const { t } = useTranslation('reservations')
  const base = useId()
  const correo = reservation.customer?.email || reservation.guestEmail
  const textos: Record<DepositAnswer, { label: string; hint: string }> = {
    REFUND: { label: t('detail.depositDecision.refund.label'), hint: t('detail.depositDecision.refund.hint') },
    KEEP: {
      label: t('detail.depositDecision.keep.label'),
      hint: t(correo ? 'detail.depositDecision.keep.email' : 'detail.depositDecision.keep.noEmail'),
    },
    SETTLED: { label: t('detail.depositDecision.settled.label'), hint: t('detail.depositDecision.settled.hint') },
  }
  return (
    <div className="space-y-2">
      <p id={base} className="text-sm font-medium">
        {t('detail.depositDecision.title', { amount: Currency(Number(reservation.depositDecision?.amount)) })}
      </p>
      <RadioGroup aria-labelledby={base} value={valor ?? ''} onValueChange={v => onCambio(v as DepositAnswer)} disabled={disabled}>
        {opciones.map(opcion => (
          <Label
            key={opcion}
            htmlFor={`${base}-${opcion}`}
            className="flex cursor-pointer items-center gap-3 rounded-lg border border-input p-3 hover:bg-muted/40"
          >
            <RadioGroupItem value={opcion} id={`${base}-${opcion}`} data-tour={`reservation-deposit-${opcion.toLowerCase()}`} />
            <span className="space-y-1">
              <span className="block">{textos[opcion].label}</span>
              <span className="block text-xs font-normal text-muted-foreground">{textos[opcion].hint}</span>
            </span>
          </Label>
        ))}
      </RadioGroup>
    </div>
  )
}

/** Dentro de una ventana que marca «No se presentó»: nada, la pregunta, o que queda sin decidir y quién la contesta. */
export function DepositoAlNoVenir({ puedeDecidir, ...props }: Omit<DestinoDelDepositoProps, 'opciones'> & { puedeDecidir: boolean }) {
  const { t } = useTranslation('reservations')
  const decision = props.reservation.depositDecision
  if (!decision?.noShowOptions.length) return null
  if (puedeDecidir) return <DestinoDelDeposito {...props} opciones={decision.noShowOptions} />
  return <p className="text-sm">{t('detail.depositDecision.leftOpen', { amount: Currency(Number(decision.amount)) })}</p>
}

/** Dentro de una ventana que cancela: nada, «Se le devuelven $300 a su tarjeta.» o la pregunta. */
export function DepositoAlCancelar(props: Omit<DestinoDelDepositoProps, 'opciones'>) {
  const { t } = useTranslation('reservations')
  const decision = props.reservation.depositDecision
  if (!decision?.onCancel) return null
  const { opciones } = depositoAlCancelar(decision, props.valor)
  if (opciones.length) return <DestinoDelDeposito {...props} opciones={opciones} />
  return <p className="text-sm">{t('detail.depositDecision.willRefund', { amount: Currency(Number(decision.amount)) })}</p>
}
