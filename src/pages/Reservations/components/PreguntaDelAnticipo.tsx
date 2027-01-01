import { Loader2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/use-access'
import { cn } from '@/lib/utils'
import reservationService from '@/services/reservation.service'
import type { DepositAnswer, DepositDecision, Reservation } from '@/types/reservation'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { avisoDeDevolucion, avisoSinGuardar } from '../avisoDeDevolucion'
import { comoLoDejo, comoQuedo, depositoAlNoVenir, palabraDelDeposito, useDestino } from '../destinoDelDeposito'
import { useAccionDelAnticipo, type Aviso, type PropsDelAnticipo } from '../useAccionDelAnticipo'
import { DepositoAlNoVenir, DestinoDelDeposito } from './DestinoDelDeposito'
import { AMBER_PANEL } from './UndoNoShow'
import { Ventana } from './Ventana'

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

/**
 * hz:0e9fdf20:D1: el anticipo quedó pagado y nadie sabe si en la caja se descontó. El sistema no decide sobre ese dinero: pregunta.
 * hz:0e9fdf20:D4: también lo pagado al reservar. Si el SERVIDOR manda `depositDecision`, sólo se ofrece lo que trae. En una cancelada o
 * en «No se presentó», primero qué se hace con el dinero; lo de la caja, detrás de «Sí vino».
 */
export function PreguntaDelAnticipo({ canUndoCheckIn, ...props }: PropsDelAnticipo & { canUndoCheckIn: boolean }) {
  const { venueId, reservation } = props
  const { t } = useTranslation('reservations')
  const { can } = useAccess()
  const { formatTime } = useVenueDateTime()
  const [elegida, setElegida] = useState<Respuesta['cual'] | null>(null)
  /** Lo que dice la ventana abierta, guardado al tocar: si la ficha se repinta en el mismo estado, no se cierra ni cambia. */
  const [porConfirmar, setPorConfirmar] = useState('')
  const { destino, setDestino, horaVista, alAbrir } = useDestino(reservation.startsAt)
  const [siVino, setSiVino] = useState(false)
  const empezarDeNuevo = () => {
    setElegida(null)
    setDestino(null)
    setSiVino(false)
  }
  const { ocupado, apagado, correr, pintar, contestada } = useAccionDelAnticipo(props, empezarDeNuevo)
  // Si la cita cambió de estado, lo marcado era para otra pregunta. No con `key`: se perdería el candado del doble clic.
  const [estadoAntes, setEstadoAntes] = useState(reservation.status)
  if (reservation.status !== estadoAntes) {
    setEstadoAntes(reservation.status)
    empezarDeNuevo()
  }

  const { id, status, startsAt, depositQuestion, depositDecision: decision } = reservation
  const pregunta = decision === undefined ? depositQuestion : decision?.options.length && decision
  if (!pregunta) return null

  const cuanto = { amount: Currency(Number(pregunta.amount)), ...palabraDelDeposito(t, reservation) }
  const cuentaSinAnticipo = depositQuestion?.orderWithoutDeposit
  /** Un SERVIDOR anterior no lo dice: se decide como en D1. */
  const sePuede = (opcion: DepositDecision['options'][number], sinDecision = true) => decision?.options.includes(opcion) ?? sinDecision
  // La llegada que corrige un «No se presentó» ya no se deshace; en una Completada tampoco hay cómo cambiar la respuesta.
  const porque = status === 'NO_SHOW' ? 'cannotUndo' : status === 'COMPLETED' ? 'cannotChange' : null
  const sinRegreso = porque ? ` ${t(`detail.depositQuestion.${porque}`)}` : ''
  // Si ya llegó, el SERVIDOR no marca la llegada otra vez.
  const yaLlego = status === 'CHECKED_IN' || status === 'COMPLETED'
  const sinDevolver = t(`detail.depositQuestion.remainder.${yaLlego ? 'hintArrived' : 'hint'}`)

  // hz:0e9fdf20:D24: devolver lo de la caja sólo se puede ahí, donde está el dinero.
  const how = comoLoDejo(t, reservation)
  const enLaCaja = how && <p>{t('detail.depositQuestion.atRegister', { how })}</p>

  const puedeCancelar = can('reservations:cancel')
  const alNoVenir = depositoAlNoVenir(decision, destino, puedeCancelar)

  const todas: Respuesta[] = [
    {
      cual: 'notCharged',
      sale: sePuede('NOT_CHARGED', status !== 'COMPLETED' && !cuentaSinAnticipo),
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
        pintar({ ...contestada, status: llegada.status })
        return { title: t('toasts.checkInSuccess') }
      },
    },
    {
      cual: 'remainder',
      sale: sePuede('CHARGED_REMAINDER'),
      renglon: sinDevolver,
      confirma: () => sinRegreso && `${sinDevolver}.${sinRegreso}`,
      contestar: async () => {
        const { reservation: nueva } = await reservationService.settleDepositRequest(venueId, id)
        pintar({ ...contestada, ...nueva })
        return { title: t('detail.prepayment.settled') }
      },
    },
    {
      cual: 'all',
      sale: sePuede('CHARGED_ALL') && puedeCancelar,
      confirma: () => t('detail.depositQuestion.confirmAll', cuanto) + sinRegreso,
      esperando: t('detail.prepayment.refundSending'),
      contestar: async () => {
        const { reservation: nueva } = await reservationService.refundDepositRequest(venueId, id, true)
        pintar({ ...contestada, ...nueva })
        return avisoDeDevolucion(t, nueva.refundStatus)
      },
    },
    {
      cual: 'noShow',
      sale: sePuede('NO_SHOW') && !yaLlego,
      confirma: () => t('detail.noShow.description'),
      esperando: t('detail.noShow.marking'),
      contestar: async () => {
        const { deposit } = alNoVenir
        const marcada = await (deposit
          ? reservationService.markNoShow(venueId, id, true, deposit, horaVista)
          : reservationService.markNoShow(venueId, id, true))
        pintar({ ...contestada, ...comoQuedo(marcada) })
        const title = t('toasts.noShowSuccess')
        return (deposit && avisoSinGuardar(t, marcada, title, deposit)) || { title }
      },
    },
  ]

  const deLaCaja = todas.filter(respuesta => respuesta.sale)

  // Aquí «Sí vino: ya se los descontamos» y devolverle a quien no vino piden también modificar. Sin ese permiso, en «No se presentó»
  // sólo quedaría quedarse con el dinero: mejor que conteste un gerente.
  const puedeModificar = can('reservations:update')
  const puedeDecidir = puedeCancelar && (puedeModificar || status !== 'NO_SHOW')
  // Si ya llegó, lo que queda es la caja: lo de su dinero era de cuando no había venido.
  const destinos = (['REFUND', 'KEEP', 'SETTLED'] as const).filter(
    opcion => !yaLlego && sePuede(opcion, false) && (opcion !== 'SETTLED' || puedeModificar),
  )
  if (destinos.length && !(siVino && deLaCaja.length)) {
    const contestado = destinos.find(opcion => opcion === destino)
    const enviar: Record<DepositAnswer, () => Promise<Reservation>> = {
      // Si a quien no vino la marcaron «Sí llegó» en ese rato, esto contesta error; la otra ruta le cancelaría su cuenta.
      REFUND: async () =>
        status === 'NO_SHOW'
          ? reservationService.markNoShow(venueId, id, undefined, 'REFUND')
          : (await reservationService.refundDepositRequest(venueId, id)).reservation,
      KEEP: async () => (await reservationService.keepDeposit(venueId, id)).reservation,
      SETTLED: async () => (await reservationService.settleDepositRequest(venueId, id)).reservation,
    }
    const guardar = (cual: DepositAnswer) =>
      correr(async () => {
        const quedo = await enviar[cual]()
        const sinGuardar = avisoSinGuardar(t, quedo)
        if (sinGuardar) return sinGuardar
        pintar({ ...contestada, ...comoQuedo(quedo) })
        // Cómo quedó, no qué se pidió: si otra persona acababa de contestar que se los queda, no hay ninguna devolución.
        if (quedo.refundStatus) return avisoDeDevolucion(t, quedo.refundStatus)
        return { title: t(quedo.depositSettledAt ? 'detail.prepayment.settled' : `depositStatus.${quedo.depositStatus}`) }
      })
    const queHacemos = t('detail.depositDecision.title', cuanto)
    return (
      <section aria-label={queHacemos} className={cn(AMBER_PANEL, 'mb-4 space-y-3')}>
        {puedeDecidir ? (
          <>
            <DestinoDelDeposito reservation={reservation} opciones={destinos} valor={destino} onCambio={setDestino} disabled={apagado} />
            <Button
              size="sm"
              disabled={apagado || !contestado}
              onClick={() => contestado && guardar(contestado)}
              data-tour="reservation-deposit-save"
            >
              {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {ocupado ? t('detail.depositQuestion.registering') : t('detail.depositDecision.save')}
            </Button>
          </>
        ) : (
          <>
            <p className="font-medium">{queHacemos}</p>
            <p>{t('detail.depositQuestion.askManager')}</p>
          </>
        )}
        {enLaCaja}
        {deLaCaja.length > 0 && puedeModificar && (
          <div>
            <Button size="sm" variant="outline" disabled={apagado} onClick={() => setSiVino(true)} data-tour="reservation-deposit-came">
              {t('detail.depositDecision.came')}
            </Button>
          </div>
        )}
      </section>
    )
  }

  const titulo = t('detail.depositQuestion.title', cuanto)
  // En una mesa no hay cuenta que abrir con él descontado: lo descuenta quien cobra.
  const loDescuentaLaCaja =
    decision && ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(status) && !sePuede('NOT_CHARGED') && !cuentaSinAnticipo
  return (
    <section aria-label={titulo} className={cn(AMBER_PANEL, 'mb-4 space-y-3')}>
      <p className="font-medium">{titulo}</p>
      {cuentaSinAnticipo && (
        <p>
          {t('detail.depositQuestion.orderWithoutDeposit', { ...cuanto, folio: cuentaSinAnticipo.orderNumber })}
          {canUndoCheckIn && ` ${t('detail.depositQuestion.undoCheckIn')}`}
        </p>
      )}
      {!puedeModificar ? (
        <p>{t('detail.depositQuestion.askManager')}</p>
      ) : (
        <div className="space-y-2">
          {loDescuentaLaCaja && <p>{t('detail.depositQuestion.discountFirst', cuanto)}</p>}
          {deLaCaja.map(({ cual, renglon, confirma, esperando = t('detail.depositQuestion.registering'), contestar }) => {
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
                    alAbrir()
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
                  falta={cual === 'noShow' && alNoVenir.falta}
                  onAceptar={() => correr(contestar)}
                >
                  {cual === 'noShow' && (
                    <DepositoAlNoVenir
                      reservation={reservation}
                      puedeDecidir={puedeCancelar}
                      valor={destino}
                      onCambio={setDestino}
                      disabled={ocupado}
                    />
                  )}
                </Ventana>
              </Fragment>
            )
          })}
          {enLaCaja}
          {!puedeCancelar && sePuede('CHARGED_ALL') && <p>{t('detail.depositQuestion.askManagerIfAll')}</p>}
          {destinos.length > 0 && (
            <Button size="sm" variant="ghost" disabled={apagado} onClick={() => setSiVino(false)} data-tour="reservation-deposit-back">
              {t('detail.depositDecision.back')}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
