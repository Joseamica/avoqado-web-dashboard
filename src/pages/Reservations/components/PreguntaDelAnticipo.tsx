import { Loader2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { cn } from '@/lib/utils'
import reservationService from '@/services/reservation.service'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { avisoDeDevolucion } from '../avisoDeDevolucion'
import { useAccionDelAnticipo, type Aviso, type PropsDelAnticipo } from '../useAccionDelAnticipo'
import { Ventana } from './AnticipoCard'
import { AMBER_PANEL } from './UndoNoShow'

/** Con más que esto por delante, «Todavía no le cobramos» puede ser cierto sin que el cliente haya llegado. */
const UNA_HORA_MS = 60 * 60_000

interface Respuesta {
  cual: 'notCharged' | 'remainder' | 'all' | 'noShow'
  sale: boolean
  /** Su renglón chico, si no es el de siempre. */
  renglon?: string
  /** Lo que se le pregunta antes; vacío, el toque ya contesta. Se decide al TOCAR: con la ficha abierta, la hora de pintar ya pasó. */
  confirma: () => string
  esperando?: string
  contestar: () => Promise<Aviso>
}

/** hz:0e9fdf20:D1: el anticipo quedó pagado y nadie sabe si en la caja se descontó. El sistema no decide sobre ese dinero: pregunta. */
export function PreguntaDelAnticipo({ canUndoCheckIn, ...props }: PropsDelAnticipo & { canUndoCheckIn: boolean }) {
  const { venueId, reservation } = props
  const { t } = useTranslation('reservations')
  const { can } = useAccess()
  const { formatTime } = useVenueDateTime()
  const [elegida, setElegida] = useState<Respuesta['cual'] | null>(null)
  /** Lo que dice la ventana abierta, guardado al tocar: si la ficha se repinta, no se cierra ni cambia. */
  const [porConfirmar, setPorConfirmar] = useState('')
  const { ocupado, apagado, correr, pintar } = useAccionDelAnticipo(props, () => setElegida(null))

  const { id, status, startsAt, depositQuestion: pregunta } = reservation
  if (!pregunta) return null

  const cuanto = { amount: Currency(Number(pregunta.amount)) }
  const titulo = t('detail.depositQuestion.title', cuanto)
  const cuentaSinAnticipo = pregunta.orderWithoutDeposit
  // La llegada que corrige un «No se presentó» ya no se deshace; en una Completada tampoco hay cómo cambiar la respuesta.
  const porque = status === 'NO_SHOW' ? 'cannotUndo' : status === 'COMPLETED' ? 'cannotChange' : null
  const sinRegreso = porque ? ` ${t(`detail.depositQuestion.${porque}`)}` : ''
  // Si ya llegó, el SERVIDOR no marca la llegada otra vez.
  const yaLlego = status === 'CHECKED_IN' || status === 'COMPLETED'
  const sinDevolver = t(`detail.depositQuestion.remainder.${yaLlego ? 'hintArrived' : 'hint'}`)

  const todas: Respuesta[] = [
    {
      cual: 'notCharged',
      sale: status !== 'COMPLETED' && !cuentaSinAnticipo,
      confirma: () =>
        !yaLlego && new Date(startsAt).getTime() - Date.now() > UNA_HORA_MS
          ? t('detail.depositQuestion.confirmEarly', { time: formatTime(startsAt) })
          : '',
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
      renglon: sinDevolver,
      confirma: () => sinRegreso && `${sinDevolver}.${sinRegreso}`,
      contestar: async () => {
        const { reservation: nueva } = await reservationService.settleDepositRequest(venueId, id)
        pintar({ depositQuestion: null, ...nueva })
        return { title: t('detail.prepayment.settled') }
      },
    },
    {
      cual: 'all',
      sale: can('reservations:cancel'),
      confirma: () => t('detail.depositQuestion.confirmAll', cuanto) + sinRegreso,
      esperando: t('detail.prepayment.refundSending'),
      contestar: async () => {
        const { reservation: nueva } = await reservationService.refundDepositRequest(venueId, id, true)
        pintar({ depositQuestion: null, ...nueva })
        return avisoDeDevolucion(t, nueva.refundStatus)
      },
    },
    {
      cual: 'noShow',
      sale: !yaLlego,
      confirma: () => t('detail.noShow.description'),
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
            .map(({ cual, renglon, confirma, esperando = t('detail.depositQuestion.registering'), contestar }) => {
              const texto = t(`detail.depositQuestion.${cual}.label`)
              return (
                <Fragment key={cual}>
                  <Button
                    variant="outline"
                    className="h-auto w-full flex-col items-start gap-0.5 whitespace-normal py-2 text-left"
                    disabled={apagado}
                    onClick={() => {
                      const antes = confirma()
                      setElegida(cual)
                      setPorConfirmar(antes)
                      if (!antes) correr(contestar)
                    }}
                    data-tour={`reservation-prepayment-answer-${cual}`}
                  >
                    <span className="flex items-center font-medium">
                      {ocupado && elegida === cual && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {ocupado && elegida === cual ? esperando : texto}
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {renglon ?? t(`detail.depositQuestion.${cual}.hint`, cuanto)}
                    </span>
                  </Button>
                  <Ventana
                    tour={`reservation-prepayment-answer-${cual}`}
                    abierta={elegida === cual && !!porConfirmar}
                    onCerrar={() => setElegida(null)}
                    titulo={texto}
                    descripcion={porConfirmar}
                    boton={texto}
                    esperando={esperando}
                    ocupado={ocupado}
                    onAceptar={() => correr(contestar)}
                  />
                </Fragment>
              )
            })}
          {!can('reservations:cancel') && <p>{t('detail.depositQuestion.askManagerIfAll')}</p>}
        </div>
      )}
    </section>
  )
}
