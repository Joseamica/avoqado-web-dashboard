import api from '@/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAccess } from '@/hooks/use-access'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { RATO_DEL_DOBLE_CLIC_MS, useCandado } from '@/lib/llaveDeEnvio'
import { FaltaParaFacturarDialog } from '@/pages/Cfdi/components/FaltaParaFacturarDialog'
import { useFaltaParaFacturar } from '@/pages/Cfdi/components/faltaParaFacturar'
import { IssueCfdiDialog } from '@/pages/Cfdi/components/IssueCfdiDialog'
import type { Order } from '@/types'
import { Currency } from '@/utils/currency'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

interface Props {
  order: Order
  open: boolean
  onOpenChange: (open: boolean) => void
  fullBasePath: string
}

type View = 'menu' | 'select-for-view' | 'select-for-receipt' | 'send-receipt'

export function OrderActionsSheet({ order, open, onOpenChange, fullBasePath }: Props) {
  const { t } = useTranslation('orders')
  const { t: tCfdi } = useTranslation('cfdi')
  const { venueId } = useCurrentVenue()
  const { can } = useAccess()
  const { hasAccess: hasCfdi } = useTierFeatureAccess('CFDI')
  const { toast } = useToast()
  const navigate = useNavigate()
  const [view, setView] = useState<View>('menu')
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null)
  const [email, setEmail] = useState(order.customerEmail ?? '')
  const [issueCfdiOpen, setIssueCfdiOpen] = useState(false)

  // "Facturar" is an action, not a discovery teaser — hide it unless the user
  // can issue CFDIs AND the venue has the CFDI feature active.
  const canIssueCfdi = can('cfdi:issue') && hasCfdi
  const faltaParaFacturar = useFaltaParaFacturar({ enabled: canIssueCfdi && (open || issueCfdiOpen), abierto: issueCfdiOpen })

  const payments = order.payments ?? []
  const hasOne = payments.length === 1
  const reset = () => {
    setView('menu')
    setSelectedPaymentId(null)
    setEmail(order.customerEmail ?? '')
  }

  // Doble toque: `isPending` llega tarde y al cliente le llegaban dos correos iguales (hz:828283a6:D5).
  const enviarUnaVez = useCandado(RATO_DEL_DOBLE_CLIC_MS)
  const sendMutation = useMutation({
    mutationFn: async ({ paymentId, recipientEmail }: { paymentId: string; recipientEmail: string }) => {
      return api.post(`/api/v1/dashboard/venues/${venueId}/payments/${paymentId}/send-receipt`, { recipientEmail })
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
    if (hasOne) {
      setSelectedPaymentId(payments[0].id)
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
        <DialogHeader>
          <DialogTitle>
            {view === 'menu' && t('drawer.actions.title', { defaultValue: 'Acciones' })}
            {(view === 'select-for-view' || view === 'select-for-receipt') && t('drawer.actions.selectPayment')}
            {view === 'send-receipt' && t('drawer.actions.sendReceipt')}
          </DialogTitle>
        </DialogHeader>

        {view === 'menu' && (
          <div className="space-y-2">
            <Button
              variant="secondary"
              className="w-full justify-center h-12 rounded-full"
              onClick={handleViewTransaction}
              disabled={payments.length === 0}
            >
              {t('drawer.actions.viewTransaction')}
            </Button>
            {can('payments:read') && (
              <Button
                variant="secondary"
                className="w-full justify-center h-12 rounded-full"
                onClick={handleSendReceipt}
                disabled={payments.length === 0}
              >
                {t('drawer.actions.sendReceipt')}
              </Button>
            )}
            {canIssueCfdi && (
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
            {payments.map(p => (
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
                <span>{(p as any).cardBrand || (p as any).method}</span>
                <span>{Currency(Number((p as any).amount) + Number((p as any).tipAmount))}</span>
              </Button>
            ))}
          </div>
        )}

        {view === 'send-receipt' && selectedPaymentId && (
          <div className="space-y-3">
            <Label htmlFor="recipient-email">{t('drawer.details.email')}</Label>
            <Input
              id="recipient-email"
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="cliente@email.com"
            />
            <Button
              className="w-full"
              disabled={!email || sendMutation.isPending}
              onClick={() =>
                // El error ya lo avisa `onError`.
                enviarUnaVez(() => sendMutation.mutateAsync({ paymentId: selectedPaymentId, recipientEmail: email })).catch(() => undefined)
              }
            >
              {sendMutation.isPending ? '...' : t('drawer.actions.sendReceipt')}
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
