import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { purchaseOrderService, type PurchaseOrder, type PurchaseOrderFeesInput } from '@/services/purchaseOrder.service'
import { tasaDeCuatroDecimales } from '../impuestoDeLaOrden'
import { CampoNumero } from './CampoNumero'
import { usePurchaseOrderSave } from './PurchaseOrderSave'

export function EditPurchaseOrderFees({
  venueId,
  order,
  operationId,
  onClose,
}: {
  venueId: string
  order: PurchaseOrder
  operationId: string
  onClose: () => void
}) {
  const { t } = useTranslation('purchaseOrders')
  const { toast } = useToast()
  const [taxRate, setTaxRate] = useState(() => Math.round(order.taxRate * 1e6) / 1e4)
  const [commissionRate, setCommissionRate] = useState(() => Math.round(order.commissionRate * 1e6) / 1e4)
  const guardar = usePurchaseOrderSave<PurchaseOrderFeesInput>({
    operationId,
    send: ({ venueId, orderId, data }) => purchaseOrderService.updatePurchaseOrderFees(venueId, orderId!, data),
    errorMessage: t('actions.updateFeesError'),
    onSuccess: () => {
      toast({ description: t('actions.updateFeesSuccess') })
      onClose()
    },
  })
  // D8: en una orden por renglón el IVA sale de cada renglón; aquí sólo se cambia la comisión y no se manda `taxRate`.
  const porRenglon = order.ivaPorRenglon === true
  const valid = (porRenglon ? [commissionRate] : [taxRate, commissionRate]).every(n => Number.isFinite(n) && n >= 0 && n <= 100)

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(porRenglon ? 'actions.editCommissionTitle' : 'actions.editFeesTitle')}</DialogTitle>
          <DialogDescription>{t(porRenglon ? 'actions.editCommissionDescription' : 'actions.editFeesDescription')}</DialogDescription>
        </DialogHeader>
        {guardar.feedback}
        <fieldset className="space-y-4 py-4" disabled={guardar.blocked}>
          {!porRenglon && (
            <div className="space-y-2">
              <Label htmlFor="taxRate">{t('actions.taxRate')}</Label>
              <CampoNumero id="taxRate" value={taxRate} onChange={value => setTaxRate(value ?? 0)} maxDecimales={2} />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="commissionRate">{t('actions.commissionRate')}</Label>
            <CampoNumero id="commissionRate" value={commissionRate} onChange={value => setCommissionRate(value ?? 0)} maxDecimales={2} />
          </div>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          {!valid && <p className="mr-auto self-center text-xs text-destructive">{t('validation.invalidFees')}</p>}
          <Button
            data-tour="po-fees-save"
            disabled={guardar.blocked || !valid}
            onClick={() =>
              guardar.save(venueId, order.id, {
                version: order.updatedAt,
                ...(!porRenglon && { taxRate: tasaDeCuatroDecimales(taxRate / 100) }),
                commissionRate: tasaDeCuatroDecimales(commissionRate / 100),
              })
            }
          >
            {guardar.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
