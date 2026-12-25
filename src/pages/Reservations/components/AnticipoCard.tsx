import { useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import reservationService from '@/services/reservation.service'
import { VenueType } from '@/types'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { avisoDeDevolucion } from '../avisoDeDevolucion'
import { useMesaDelGiro } from '../mesa-del-giro'
import { SE_PUEDE_PEDIR_ANTICIPO } from '../pedirAnticipo'
import { useAccionDelAnticipo, type PropsDelAnticipo } from '../useAccionDelAnticipo'
import { ANTICIPO_EN_BLANCO, CamposDelAnticipo, importeValido } from './CamposDelAnticipo'

/** Sin tope, una relectura que nunca contesta dejaría el botón en «Mandando…» para siempre. */
const TOPE_DE_RELECTURA_MS = 10_000

/** hz:0e9fdf20:D1: el anticipo que pide el personal. El depósito de una reserva en línea sigue en su tarjeta «Depósito». */
export function AnticipoCard(props: PropsDelAnticipo) {
  const { venueId, reservation } = props
  const { t } = useTranslation('reservations')
  const { toast } = useToast()
  const { can } = useAccess()
  const { fullBasePath, venue } = useCurrentVenue()
  const { esComida } = useMesaDelGiro()
  const { formatDate, formatTime } = useVenueDateTime()
  const queryClient = useQueryClient()
  const [ventana, setVentana] = useState<'pedir' | 'quitar' | 'devolver' | null>(null)
  const [capturado, setCapturado] = useState(ANTICIPO_EN_BLANCO)
  const [ligaEscrita, setLigaEscrita] = useState(false)

  const { id, status, depositRequestedAt, depositRequestable, depositStatus, depositPayUrl, depositLinkSentAt } = reservation
  const { depositPaidAt, depositPayable, depositSettledAt, refundStatus } = reservation
  const puedeModificar = can('reservations:update')
  const porVenir = status === 'PENDING' || status === 'CONFIRMED'

  const { ocupado, apagado, correr, pintar, contestada } = useAccionDelAnticipo(props, () => setVentana(null))

  const telefono = reservation.customer?.phone || reservation.guestPhone
  const minimo = Number(depositRequestable?.min)
  const maximo = Number(depositRequestable?.max)
  const pedir = () => {
    if (!importeValido(capturado.importe, minimo, maximo)) return setCapturado({ ...capturado, revisado: true })
    correr(async () => {
      const { reservation: nueva, whatsapp } = await reservationService.requestDeposit(venueId, id, {
        amount: Number(capturado.importe),
        sendWhatsApp: capturado.porWhatsApp && !!telefono,
      })
      pintar(nueva)
      if (whatsapp === 'SENT') return { title: t('detail.prepayment.requestedSent') }
      return { title: t(whatsapp === 'NOT_SENT' ? 'detail.prepayment.requestedCopy' : 'detail.prepayment.requestedNotSent') }
    })
  }

  const mandarLiga = () =>
    correr(async () => {
      const { whatsapp } = await reservationService.sendDepositLink(venueId, id)
      // No contesta la hora de «Enviada»: el botón se suelta ya con ella, para que nadie mande otra creyendo que no salió.
      await Promise.race([
        queryClient.invalidateQueries({ queryKey: ['reservation', venueId, id] }),
        new Promise(fin => setTimeout(fin, TOPE_DE_RELECTURA_MS)),
      ])
      if (whatsapp === 'SENT') return { title: t('detail.prepayment.sent') }
      return { title: t('detail.prepayment.notSent'), variant: 'destructive' }
    })
  const copiarLiga = async (liga: string) => {
    try {
      await navigator.clipboard.writeText(liga)
      toast({ title: t('detail.prepayment.copied') })
    } catch {
      setLigaEscrita(true)
    }
  }
  const quitar = () =>
    correr(async () => {
      pintar((await reservationService.removeDepositRequest(venueId, id)).reservation)
      return { title: t('detail.prepayment.removed') }
    })
  const devolver = () =>
    correr(async () => {
      const { reservation: nueva } = await reservationService.refundDepositRequest(venueId, id)
      pintar({ ...contestada, ...nueva })
      return avisoDeDevolucion(t, nueva.refundStatus)
    })

  if (depositRequestedAt) {
    const sinPagar = depositStatus === 'PENDING'
    // Cancelada, terminada (D681) o si ya llegó, esa liga ya no se puede pagar: nadie espera el pago.
    const esperandoPago = sinPagar && porVenir && depositPayable?.ok !== false
    // Si ya llegó, el SERVIDOR contesta ARRIVED aunque también haya terminado; y terminada ya no deja quitarlo.
    const yaTermino =
      depositPayable?.motivo === 'ENDED' || (depositPayable?.motivo === 'ARRIVED' && new Date(reservation.endsAt) <= new Date())
    const pagadoSinUsar = depositStatus === 'PAID' && !refundStatus && !depositSettledAt
    const seDevuelve = pagadoSinUsar && status !== 'CANCELLED' && can('reservations:cancel')
    const cuanto = { amount: Currency(reservation.depositAmount) }
    const estado = () => {
      if (esperandoPago) return t('detail.prepayment.unpaid')
      if (sinPagar && porVenir) return t(`detail.prepayment.notPayable.${depositPayable?.motivo}`, t('depositStatus.PENDING'))
      // Antes que «Ya se descontó en la caja»: si ahí le cobraron todo, trae las dos cosas y lo que importa es su devolución.
      if (refundStatus) return avisoDeDevolucion(t, refundStatus).title
      if (depositSettledAt) return t('detail.prepayment.settled')
      if (pagadoSinUsar && depositPaidAt)
        return t(porVenir ? 'detail.prepayment.paidUpcoming' : 'detail.prepayment.paid', { date: formatDate(depositPaidAt) })
      return t(`depositStatus.${depositStatus}`)
    }
    return (
      <Tarjeta titulo={t('detail.prepayment.titleAmount', cuanto)}>
        <p className={cn(refundStatus === 'FAILED' && 'text-destructive')}>{estado()}</p>
        {esperandoPago && (
          <>
            <p className="text-muted-foreground">{t('detail.prepayment.notCancelled')}</p>
            <p className="text-muted-foreground">
              {depositLinkSentAt
                ? t('detail.prepayment.linkSentAt', { date: formatDate(depositLinkSentAt), time: formatTime(depositLinkSentAt) })
                : t('detail.prepayment.linkNotSent')}
            </p>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {esperandoPago && puedeModificar && (
            <Button size="sm" onClick={mandarLiga} disabled={apagado} data-tour="reservation-prepayment-send">
              {ocupado && !ventana && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {ocupado && !ventana
                ? t('detail.prepayment.sending')
                : t(depositLinkSentAt ? 'detail.prepayment.resend' : 'detail.prepayment.send')}
            </Button>
          )}
          {depositPayUrl && (
            <Button size="sm" variant="outline" onClick={() => void copiarLiga(depositPayUrl)} data-tour="reservation-prepayment-copy">
              {t('detail.prepayment.copy')}
            </Button>
          )}
          {sinPagar && puedeModificar && (porVenir || status === 'CHECKED_IN') && !yaTermino && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setVentana('quitar')}
              disabled={apagado}
              data-tour="reservation-prepayment-remove"
            >
              {t('detail.prepayment.remove')}
            </Button>
          )}
          {seDevuelve && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setVentana('devolver')}
              disabled={apagado}
              data-tour="reservation-prepayment-refund"
            >
              {t('detail.prepayment.refund')}
            </Button>
          )}
        </div>
        {ligaEscrita && depositPayUrl && (
          <div className="space-y-1">
            <Label htmlFor="anticipo-liga">{t('detail.prepayment.copyFailed')}</Label>
            <Input id="anticipo-liga" readOnly value={depositPayUrl} onFocus={e => e.currentTarget.select()} />
          </div>
        )}

        <Ventana
          tour="reservation-prepayment-remove"
          abierta={ventana === 'quitar'}
          onCerrar={() => setVentana(null)}
          titulo={t('detail.prepayment.remove')}
          descripcion={t('detail.prepayment.removeDescription')}
          boton={t('detail.prepayment.remove')}
          esperando={t('detail.prepayment.removing')}
          ocupado={ocupado}
          onAceptar={quitar}
        />
        <Ventana
          tour="reservation-prepayment-refund"
          abierta={ventana === 'devolver'}
          onCerrar={() => setVentana(null)}
          titulo={t('detail.prepayment.refund')}
          descripcion={
            t('detail.prepayment.refundDescription', cuanto) +
            // Con «¿Qué pasó en la caja?» abierta, ninguna cuenta trae el anticipo.
            ((status === 'CHECKED_IN' || status === 'COMPLETED') && !reservation.depositQuestion
              ? ` ${t('detail.prepayment.refundCancelsBill')}`
              : '')
          }
          boton={t('detail.prepayment.refund')}
          esperando={t('detail.prepayment.refundSending')}
          ocupado={ocupado}
          onAceptar={devolver}
        />
      </Tarjeta>
    )
  }

  if (!SE_PUEDE_PEDIR_ANTICIPO || !depositRequestable || reservation.depositAmount || !porVenir || !puedeModificar) return null
  // En comida o en un antro, una reserva sin servicio es una mesa: no tiene de dónde descontar el anticipo.
  const esMesa = esComida || venue?.type === VenueType.NIGHTCLUB
  if (esMesa && !reservation.product && !reservation.services?.length && !reservation.classSessionId) return null

  return (
    <Tarjeta titulo={t('detail.prepayment.title')}>
      <Button
        variant="outline"
        disabled={!depositRequestable.ok || apagado}
        onClick={() => {
          setCapturado(ANTICIPO_EN_BLANCO)
          setVentana('pedir')
        }}
        data-tour="reservation-prepayment-request"
      >
        {t('detail.prepayment.request')}
      </Button>
      {!depositRequestable.ok && <p className="text-muted-foreground">{depositRequestable.motivo}</p>}
      {depositRequestable.code === 'DEPOSIT_ONLINE_CHARGES_REQUIRED' && (
        <Link
          to={`${fullBasePath}/settings/integrations`}
          className="inline-block font-medium text-primary underline-offset-4 hover:underline"
        >
          {t('detail.prepayment.connect')}
        </Link>
      )}

      <Ventana
        tour="reservation-prepayment-request"
        abierta={ventana === 'pedir'}
        onCerrar={() => setVentana(null)}
        titulo={t('detail.prepayment.request')}
        descripcion={t('detail.prepayment.requestDescription')}
        boton={t('detail.prepayment.request')}
        esperando={t('detail.prepayment.requesting')}
        ocupado={ocupado}
        onAceptar={pedir}
      >
        <CamposDelAnticipo
          capturado={capturado}
          onCambio={setCapturado}
          minimo={minimo}
          maximo={maximo}
          conTelefono={!!telefono}
          ocupado={ocupado}
        />
      </Ventana>
    </Tarjeta>
  )
}

function Tarjeta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
      <h3 className="font-semibold mb-4">{titulo}</h3>
      <div className="space-y-3 text-sm">{children}</div>
    </div>
  )
}

interface VentanaProps {
  /** `data-tour` del botón que la abre; el de aceptar lleva `-confirm`. */
  tour: string
  abierta: boolean
  onCerrar: () => void
  titulo: string
  descripcion: string
  boton: string
  esperando: string
  ocupado: boolean
  /** Falta contestar algo: todavía no se puede aceptar. */
  falta?: boolean
  onAceptar: () => void
  children?: ReactNode
}

/** Como las otras confirmaciones de la ficha: mientras el SERVIDOR no contesta, se queda abierta con su botón apagado. */
export function Ventana(props: VentanaProps) {
  const { tour, abierta, onCerrar, titulo, descripcion, boton, esperando, ocupado, falta, onAceptar, children } = props
  const { t: tCommon } = useTranslation()
  return (
    <AlertDialog open={abierta} onOpenChange={open => !open && !ocupado && onCerrar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription>{descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={ocupado}>{tCommon('cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={e => {
              e.preventDefault()
              onAceptar()
            }}
            disabled={ocupado || falta}
            data-tour={`${tour}-confirm`}
          >
            {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {ocupado ? esperando : boton}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
