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
import { MONTO_VALIDO } from '@/pages/StaffPay/rangos'
import reservationService from '@/services/reservation.service'
import type { Reservation } from '@/types/reservation'
import { Currency } from '@/utils/currency'

/** El anticipo más chico que acepta el SERVIDOR (él lo vuelve a revisar). */
const MINIMO = 10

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
  const queryClient = useQueryClient()
  const conCandado = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const [ventana, setVentana] = useState<'pedir' | null>(null)
  const [importe, setImporte] = useState('')
  const [revisado, setRevisado] = useState(false)
  const [porWhatsApp, setPorWhatsApp] = useState(true)

  const { id, status, depositRequestedAt, depositRequestable, depositStatus } = reservation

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
  const maximo = Number(depositRequestable?.max)
  const valido = MONTO_VALIDO.test(importe) && Number(importe) >= MINIMO && Number(importe) <= maximo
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

  if (depositRequestedAt) {
    return (
      <Tarjeta titulo={t('detail.prepayment.titleAmount', { amount: Currency(reservation.depositAmount) })}>
        <p>{t(`depositStatus.${depositStatus}`)}</p>
      </Tarjeta>
    )
  }

  const sePuedeOfrecer = !!depositRequestable && !reservation.depositAmount && (status === 'PENDING' || status === 'CONFIRMED')
  if (!sePuedeOfrecer || !can('reservations:update')) return null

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
      {/* ponytail: el SERVIDOR sólo manda el texto del motivo; con su código esto dejaría de depender de cómo lo escribe. */}
      {!depositRequestable.ok && /cobros en línea/i.test(depositRequestable.motivo ?? '') && (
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
                {t('detail.prepayment.invalidAmount', { min: Currency(MINIMO), max: Currency(maximo) })}
              </p>
            ) : (
              <p className="text-muted-foreground">{t('detail.prepayment.max', { amount: Currency(maximo) })}</p>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="anticipo-whatsapp">{t('detail.prepayment.sendWhatsApp')}</Label>
            <Switch id="anticipo-whatsapp" checked={mandar} onCheckedChange={setPorWhatsApp} disabled={!telefono || ocupado} />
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
