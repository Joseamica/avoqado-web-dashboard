import { Loader2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { cn } from '@/lib/utils'
import reservationService from '@/services/reservation.service'
import { Currency } from '@/utils/currency'

import { avisoDeDevolucion } from '../avisoDeDevolucion'
import { useAccionDelAnticipo, type Aviso, type PropsDelAnticipo } from '../useAccionDelAnticipo'
import { Ventana } from './AnticipoCard'
import { AMBER_PANEL } from './UndoNoShow'

interface Respuesta {
  cual: 'notCharged' | 'remainder' | 'all' | 'noShow'
  sale: boolean
  /** Lo que se le pregunta antes; sin esto, el toque ya contesta. */
  confirma?: string
  esperando?: string
  contestar: () => Promise<Aviso>
}

/** hz:0e9fdf20:D1: el anticipo quedó pagado y nadie sabe si en la caja se descontó. El sistema no decide sobre ese dinero: pregunta. */
export function PreguntaDelAnticipo({ canUndoCheckIn, ...props }: PropsDelAnticipo & { canUndoCheckIn: boolean }) {
  const { venueId, reservation } = props
  const { t } = useTranslation('reservations')
  const { can } = useAccess()
  const [elegida, setElegida] = useState<Respuesta['cual'] | null>(null)
  const { ocupado, apagado, correr, pintar } = useAccionDelAnticipo(props, () => setElegida(null))

  const { id, status, depositQuestion: pregunta } = reservation
  if (!pregunta) return null

  const cuanto = { amount: Currency(Number(pregunta.amount)) }
  const titulo = t('detail.depositQuestion.title', cuanto)
  const cuentaSinAnticipo = pregunta.orderWithoutDeposit
  // La llegada que corrige un «No se presentó» ya no se deshace.
  const sinRegreso = status === 'NO_SHOW' ? ` ${t('detail.depositQuestion.cannotUndo')}` : ''

  const todas: Respuesta[] = [
    {
      cual: 'notCharged',
      sale: status !== 'COMPLETED' && !cuentaSinAnticipo,
      contestar: async () => {
        const llegada = await reservationService.checkIn(venueId, id, true)
        // Llegó, pero sin cuenta: la pregunta sigue abierta para que lo intente otra vez.
        if (llegada.orderError) {
          pintar({ status: llegada.status })
          return { title: t('detail.depositQuestion.orderNotOpened'), variant: 'destructive' }
        }
        pintar({ status: llegada.status, depositQuestion: null })
        return { title: t('toasts.checkInSuccess') }
      },
    },
    {
      cual: 'remainder',
      sale: true,
      confirma: sinRegreso && `${t('detail.depositQuestion.remainder.hint')}.${sinRegreso}`,
      contestar: async () => {
        const { reservation: nueva } = await reservationService.settleDepositRequest(venueId, id)
        pintar({ depositQuestion: null, ...nueva })
        return { title: t('detail.prepayment.settled') }
      },
    },
    {
      cual: 'all',
      sale: can('reservations:cancel'),
      confirma: t('detail.depositQuestion.confirmAll', cuanto) + sinRegreso,
      esperando: t('detail.prepayment.refundSending'),
      contestar: async () => {
        const { reservation: nueva } = await reservationService.refundDepositRequest(venueId, id, true)
        pintar({ depositQuestion: null, ...nueva })
        return avisoDeDevolucion(t, nueva.refundStatus)
      },
    },
    {
      cual: 'noShow',
      sale: status !== 'CHECKED_IN' && status !== 'COMPLETED',
      confirma: t('detail.noShow.description'),
      esperando: t('detail.noShow.marking'),
      contestar: async () => {
        const marcada = await reservationService.markNoShow(venueId, id, true)
        pintar({ status: marcada.status, depositQuestion: null })
        return { title: t('toasts.noShowSuccess') }
      },
    },
  ]

  return (
    <section aria-label={titulo} className={cn(AMBER_PANEL, 'mb-4 space-y-3')}>
      <p className="font-medium">{titulo}</p>
      {cuentaSinAnticipo && (
        <p>
          {t('detail.depositQuestion.orderWithoutDeposit', { folio: cuentaSinAnticipo.orderNumber })}
          {canUndoCheckIn && ` ${t('detail.depositQuestion.undoCheckIn')}`}
        </p>
      )}
      {!can('reservations:update') ? (
        <p>{t('detail.depositQuestion.askManager')}</p>
      ) : (
        <div className="space-y-2">
          {todas
            .filter(respuesta => respuesta.sale)
            .map(({ cual, confirma, esperando = t('detail.depositQuestion.registering'), contestar }) => {
              const texto = t(`detail.depositQuestion.${cual}.label`)
              return (
                <Fragment key={cual}>
                  <Button
                    variant="outline"
                    className="h-auto w-full flex-col items-start gap-0.5 whitespace-normal py-2 text-left"
                    disabled={apagado}
                    onClick={() => {
                      setElegida(cual)
                      if (!confirma) correr(contestar)
                    }}
                    data-tour={`reservation-prepayment-answer-${cual}`}
                  >
                    <span className="flex items-center font-medium">
                      {ocupado && elegida === cual && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {ocupado && elegida === cual ? esperando : texto}
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">{t(`detail.depositQuestion.${cual}.hint`, cuanto)}</span>
                  </Button>
                  {confirma && (
                    <Ventana
                      tour={`reservation-prepayment-answer-${cual}`}
                      abierta={elegida === cual}
                      onCerrar={() => setElegida(null)}
                      titulo={texto}
                      descripcion={confirma}
                      boton={texto}
                      esperando={esperando}
                      ocupado={ocupado}
                      onAceptar={() => correr(contestar)}
                    />
                  )}
                </Fragment>
              )
            })}
        </div>
      )}
    </section>
  )
}
