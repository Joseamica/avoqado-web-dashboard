import { useMutation, useQueryClient } from '@tanstack/react-query'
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
import { Switch } from '@/components/ui/switch'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { cn } from '@/lib/utils'
import { MONTO_VALIDO } from '@/pages/StaffPay/rangos'
import reservationService from '@/services/reservation.service'
import type { Reservation } from '@/types/reservation'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import { avisoDeDevolucion } from '../avisoDeDevolucion'
import { useMesaDelGiro } from '../mesa-del-giro'

/** Sin tope, una relectura que nunca contesta dejaría el botón en «Mandando…» para siempre. */
const TOPE_DE_RELECTURA_MS = 10_000

type Aviso = { title: string; variant?: 'destructive' }

interface Props {
  venueId: string
  reservation: Reservation
  /** El SERVIDOR contestó: hay que volver a leer la reserva. */
  onCambio: () => void
  /** No contestó: no se sabe si quedó. */
  onDudosa: (id: string) => void
}

/** hz:0e9fdf20:D1: el anticipo que pide el personal. El depósito de una reserva en línea sigue en su tarjeta «Depósito». */
export function AnticipoCard({ venueId, reservation, onCambio, onDudosa }: Props) {
  const { t } = useTranslation('reservations')
  const { toast } = useToast()
  const { can } = useAccess()
  const { fullBasePath } = useCurrentVenue()
  const { esComida } = useMesaDelGiro()
  const { formatDate, formatTime } = useVenueDateTime()
  const queryClient = useQueryClient()
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const [ventana, setVentana] = useState<'pedir' | 'quitar' | 'devolver' | null>(null)
  const [importe, setImporte] = useState('')
  const [revisado, setRevisado] = useState(false)
  const [porWhatsApp, setPorWhatsApp] = useState(true)
  const [ligaEscrita, setLigaEscrita] = useState(false)

  const { id, status, depositRequestedAt, depositRequestable, depositStatus, depositPayUrl, depositLinkSentAt } = reservation
  const { depositPaidAt, depositPayable, depositSettledAt, refundStatus } = reservation
  const puedeModificar = can('reservations:update')
  const porVenir = status === 'PENDING' || status === 'CONFIRMED'

  const mutation = useMutation({
    mutationFn: (hacer: () => Promise<Aviso>) => hacer(),
    networkMode: 'always',
    onSuccess: aviso => {
      setVentana(null)
      toast(aviso)
      onCambio()
    },
    onError: (error: any) => {
      setVentana(null)
      if (esRespuestaDudosa(error)) return onDudosa(id)
      toast({ title: error.response.data?.message || t('toasts.error'), variant: 'destructive' })
      onCambio()
    },
  })
  const ocupado = mutation.isPending
  const correr = (hacer: () => Promise<Aviso>) => void conCandado(() => mutation.mutateAsync(hacer)).catch(() => undefined)
  /** Lo que contestó el SERVIDOR se ve ya, sin esperar a la relectura. */
  const pintar = (nueva: Reservation) =>
    queryClient.setQueryData<Reservation>(['reservation', venueId, id], prev => prev && { ...prev, ...nueva })

  const telefono = reservation.customer?.phone || reservation.guestPhone
  const mandar = porWhatsApp && !!telefono
  const minimo = Number(depositRequestable?.min)
  const maximo = Number(depositRequestable?.max)
  const valido = MONTO_VALIDO.test(importe) && Number(importe) >= minimo && Number(importe) <= maximo
  const pedir = () => {
    if (!valido) return setRevisado(true)
    correr(async () => {
      const { reservation: nueva, whatsapp } = await reservationService.requestDeposit(venueId, id, {
        amount: Number(importe),
        sendWhatsApp: mandar,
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
      pintar(nueva)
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
    const seDevuelve = pagadoSinUsar && !reservation.depositQuestion && status !== 'CANCELLED' && can('reservations:cancel')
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
            <Button size="sm" onClick={mandarLiga} disabled={ocupado} data-tour="reservation-prepayment-send">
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
              disabled={ocupado}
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
              disabled={ocupado}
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
          abierta={ventana === 'devolver'}
          onCerrar={() => setVentana(null)}
          titulo={t('detail.prepayment.refund')}
          descripcion={
            t('detail.prepayment.refundDescription', cuanto) +
            (status === 'CHECKED_IN' || status === 'COMPLETED' ? ` ${t('detail.prepayment.refundCancelsBill')}` : '')
          }
          boton={t('detail.prepayment.refund')}
          esperando={t('detail.prepayment.refundSending')}
          ocupado={ocupado}
          onAceptar={devolver}
        />
      </Tarjeta>
    )
  }

  if (!depositRequestable || reservation.depositAmount || !porVenir || !puedeModificar) return null
  // En comida, una reserva sin servicio es una mesa: no tiene de dónde descontar el anticipo.
  if (esComida && !reservation.product && !reservation.services?.length && !reservation.classSessionId) return null

  return (
    <Tarjeta titulo={t('detail.prepayment.title')}>
      <Button
        variant="outline"
        disabled={!depositRequestable.ok}
        onClick={() => {
          setImporte('')
          setRevisado(false)
          setPorWhatsApp(true)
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
        abierta={ventana === 'pedir'}
        onCerrar={() => setVentana(null)}
        titulo={t('detail.prepayment.request')}
        descripcion={t('detail.prepayment.requestDescription')}
        boton={t('detail.prepayment.request')}
        esperando={t('detail.prepayment.requesting')}
        ocupado={ocupado}
        onAceptar={pedir}
      >
        <div className="space-y-2">
          <Label htmlFor="anticipo-importe">{t('detail.prepayment.amount')}</Label>
          <Input
            id="anticipo-importe"
            className="h-12 text-base"
            inputMode="decimal"
            autoComplete="off"
            value={importe}
            onChange={e => {
              setImporte(e.target.value.trim())
              setRevisado(false)
            }}
            onBlur={() => setRevisado(importe !== '')}
            disabled={ocupado}
            aria-invalid={revisado && !valido}
            aria-describedby="anticipo-importe-ayuda"
            data-tour="reservation-prepayment-amount"
          />
          <div id="anticipo-importe-ayuda" className="text-xs">
            {revisado && !valido ? (
              <p role="alert" className="text-destructive">
                {t('detail.prepayment.invalidAmount', { min: Currency(minimo), max: Currency(maximo) })}
              </p>
            ) : (
              <p className="text-muted-foreground">{t('detail.prepayment.max', { amount: Currency(maximo) })}</p>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="anticipo-whatsapp">{t('detail.prepayment.sendWhatsApp')}</Label>
            <Switch
              id="anticipo-whatsapp"
              checked={mandar}
              onCheckedChange={setPorWhatsApp}
              disabled={!telefono || ocupado}
              data-tour="reservation-prepayment-whatsapp"
            />
          </div>
          {!telefono && <p className="text-xs text-muted-foreground">{t('detail.prepayment.noPhone')}</p>}
        </div>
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
  abierta: boolean
  onCerrar: () => void
  titulo: string
  descripcion: string
  boton: string
  esperando: string
  ocupado: boolean
  onAceptar: () => void
  children?: ReactNode
}

/** Como las otras confirmaciones de la ficha: mientras el SERVIDOR no contesta, se queda abierta con su botón apagado. */
function Ventana({ abierta, onCerrar, titulo, descripcion, boton, esperando, ocupado, onAceptar, children }: VentanaProps) {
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
            disabled={ocupado}
          >
            {ocupado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {ocupado ? esperando : boton}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
