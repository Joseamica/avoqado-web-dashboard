import api from '@/api'
import { DatoOculto, useContacto } from '@/components/ContactoOculto'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { nombreDeMarca } from '@/lib/nombreDeMarca'
import { FaltaParaFacturarDialog } from '@/pages/Cfdi/components/FaltaParaFacturarDialog'
import { useFaltaParaFacturar } from '@/pages/Cfdi/components/faltaParaFacturar'
import { IssueCfdiDialog } from '@/pages/Cfdi/components/IssueCfdiDialog'
import { correoValido } from '@/pages/GiftCards/giftCardText'
import { CorreoDelTicket } from '@/pages/Payment/components/CorreoDelTicket'
import { etiquetaDeMetodo } from '@/pages/Payment/etiquetaDeMetodo'
import { fallo } from '@/pages/Payment/paymentSummary'
import { clienteDeLaVenta } from '@/pages/Order/clienteDeLaVenta'
import type { Order } from '@/types'
import { Currency } from '@/utils/currency'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAccionesDeLaVenta } from './useAccionesDeLaVenta'

interface Props {
  order: Order
  open: boolean
  onOpenChange: (open: boolean) => void
  fullBasePath: string
}

type View = 'menu' | 'select-for-view' | 'select-for-receipt' | 'send-receipt'

export function OrderActionsSheet({ order, open, onOpenChange, fullBasePath }: Props) {
  const { t } = useTranslation('orders')
  const { t: tPayment } = useTranslation('payment')
  const { t: tCfdi } = useTranslation('cfdi')
  const { t: tCommon } = useTranslation('common')
  const { venueId } = useCurrentVenue()
  const { verPagos, facturar } = useAccionesDeLaVenta()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [view, setView] = useState<View>('menu')
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null)
  const [email, setEmail] = useState(order.customerEmail ?? '')
  const [correoMalo, setCorreoMalo] = useState(false)
  const [issueCfdiOpen, setIssueCfdiOpen] = useState(false)

  const faltaParaFacturar = useFaltaParaFacturar({ enabled: facturar && (open || issueCfdiOpen), abierto: issueCfdiOpen })

  const payments = order.payments ?? []
  // Sin ver su correo se manda la ficha y el SERVIDOR pone el correo; uno escrito a mano gana (hz:e255fb63:D1).
  const { nombre } = useContacto()
  const cliente = clienteDeLaVenta(order)
  const deCorreoOculto = cliente?.contactoOculto?.correo ? cliente : null
  const hasOne = payments.length === 1
  const conTicket = payments.filter(p => !fallo(p)) // un cobro que falló no tiene ticket que mandar
  const reset = () => {
    setView('menu')
    setSelectedPaymentId(null)
    setEmail(order.customerEmail ?? '')
    setCorreoMalo(false)
  }

  // Doble toque: `isPending` llega tarde y al cliente le llegaban dos correos iguales (hz:828283a6:D5).
  const enviarUnaVez = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const sendMutation = useMutation({
    mutationFn: async ({ paymentId, ...destino }: { paymentId: string; recipientEmail?: string; recipientCustomerId?: string }) => {
      return api.post(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/send-receipt`, destino)
    },
    onSuccess: () => {
      toast({ title: t('drawer.toast.receiptSent', { defaultValue: 'Ticket enviado' }) })
      onOpenChange(false)
      reset()
    },
    onError: () => {
      toast({
        title: t('drawer.toast.receiptError', { defaultValue: 'No se pudo enviar el ticket' }),
        variant: 'destructive',
      })
    },
  })

  const goToTransaction = (paymentId: string) => {
    navigate(`${fullBasePath}/payments/${paymentId}`)
    onOpenChange(false)
    reset()
  }

  const handleViewTransaction = () => {
    if (hasOne) goToTransaction(payments[0].id)
    else setView('select-for-view')
  }
  const handleSendReceipt = () => {
    if (conTicket.length === 1) {
      setSelectedPaymentId(conTicket[0].id)
      setView('send-receipt')
    } else setView('select-for-receipt')
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={v => {
          onOpenChange(v)
          if (!v) reset()
        }}
      >
      <DialogContent className="max-w-sm">
        <NoCerrarMientras guarda={sendMutation.isPending} />
        <DialogHeader>
          <DialogTitle>
            {view === 'menu' && t('drawer.actions.title', { defaultValue: 'Acciones' })}
            {(view === 'select-for-view' || view === 'select-for-receipt') && t('drawer.actions.selectPayment')}
            {view === 'send-receipt' && t('drawer.actions.sendReceipt')}
          </DialogTitle>
        </DialogHeader>

        {view === 'menu' && (
          <div className="space-y-2">
            {verPagos && (
              <>
                <Button
                  variant="secondary"
                  className="w-full justify-center h-12 rounded-full"
                  onClick={handleViewTransaction}
                  disabled={payments.length === 0}
                >
                  {t('drawer.actions.viewTransaction')}
                </Button>
                <Button
                  variant="secondary"
                  className="w-full justify-center h-12 rounded-full"
                  onClick={handleSendReceipt}
                  disabled={conTicket.length === 0}
                >
                  {t('drawer.actions.sendReceipt')}
                </Button>
              </>
            )}
            {facturar && (
              <Button
                variant="secondary"
                className="w-full justify-center h-12 rounded-full"
                data-tour="cfdi-issue-btn"
                onClick={() => {
                  onOpenChange(false)
                  reset()
                  setIssueCfdiOpen(true)
                }}
              >
                {tCfdi('issueDialog.openButton')}
              </Button>
            )}
          </div>
        )}

        {(view === 'select-for-view' || view === 'select-for-receipt') && (
          <div className="space-y-2">
            {(view === 'select-for-view' ? payments : conTicket).map(p => (
              <Button
                key={p.id}
                variant="outline"
                className="w-full justify-between"
                onClick={() => {
                  if (view === 'select-for-view') goToTransaction(p.id)
                  else {
                    setSelectedPaymentId(p.id)
                    setView('send-receipt')
                  }
                }}
              >
                <span>{nombreDeMarca(p.cardBrand, t) || etiquetaDeMetodo(p.method, tPayment, p.tenderSystemKind)}</span>
                <span>
                  {Currency(Number((p as any).amount) + Number((p as any).tipAmount))}
                  {fallo(p) && ` · ${t('detail.statuses.FAILED')}`}
                </span>
              </Button>
            ))}
          </div>
        )}

        {view === 'send-receipt' && selectedPaymentId && (
          <div className="space-y-3">
            <Label htmlFor="recipient-email">{t('drawer.details.email')}</Label>
            <CorreoDelTicket
              id="recipient-email"
              value={email}
              onChange={e => {
                setEmail(e.target.value)
                setCorreoMalo(false)
              }}
              placeholder="cliente@email.com"
              malo={correoMalo}
              aSuCorreo={deCorreoOculto && nombre(deCorreoOculto)}
              readOnly={sendMutation.isPending}
            />
            {!deCorreoOculto && !email && <DatoOculto de={order} dato="correo" />}
            <Button
              className="w-full"
              disabled={!(email || deCorreoOculto) || sendMutation.isPending}
              onClick={() => {
                const suFicha = email.trim() ? null : deCorreoOculto
                if (!suFicha && !correoValido(email)) return setCorreoMalo(true)
                const destino = suFicha ? { recipientCustomerId: suFicha.id } : { recipientEmail: email.trim() }
                // El error ya lo avisa `onError`.
                enviarUnaVez(() => sendMutation.mutateAsync({ paymentId: selectedPaymentId, ...destino })).catch(() => undefined)
              }}
            >
              {sendMutation.isPending ? tCommon('sending') : t('drawer.actions.sendReceipt')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>

      <IssueCfdiDialog open={issueCfdiOpen && !faltaParaFacturar} onOpenChange={setIssueCfdiOpen} orderId={order.id} venueId={venueId} />
      <FaltaParaFacturarDialog falta={faltaParaFacturar} open={issueCfdiOpen} onOpenChange={setIssueCfdiOpen} />
    </>
  )
}
