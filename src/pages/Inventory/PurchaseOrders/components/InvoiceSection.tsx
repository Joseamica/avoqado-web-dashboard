import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, FileText, HelpCircle, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { PermissionGate } from '@/components/PermissionGate'
import { FeatureGate } from '@/components/billing/FeatureGate'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { useToast } from '@/hooks/use-toast'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import { Link } from 'react-router-dom'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { InvoiceInventoryDialog } from './InvoiceInventoryDialog'
import { InvoiceLines } from './InvoiceLines'
import { useAccess } from '@/hooks/use-access'
import { purchaseOrderInvoiceService, type InvoiceMatchStatus, type PurchaseOrderInvoice } from '@/services/purchaseOrderInvoice.service'

/**
 * Facturas del proveedor sobre esta orden.
 *
 * 🔴 Subir una factura NUNCA cambia el costo de la mercancía. Si el proveedor cobró otro
 * precio, se avisa aquí — corregirlo alteraría el costo de ventas que ya ocurrieron.
 */

interface Props {
  venueId: string
  purchaseOrderId: string
  /** Renglones de la orden con lo pedido en 0 (hz:5e629f81:D1): una línea ligada a uno de ellos no «casa». */
  renglonesEnCero?: ReadonlySet<string>
}

const STATUS_TONE: Record<InvoiceMatchStatus, 'ok' | 'warn'> = {
  MATCHED: 'ok',
  // Entrega parcial: no es un error — lo facturado aún no llega al total de la orden.
  PARTIAL: 'ok',
  NO_ORDER: 'ok',
  PENDING: 'warn',
  SUPPLIER_MISMATCH: 'warn',
  AMOUNT_MISMATCH: 'warn',
  LINES_MISMATCH: 'warn',
}

export function InvoiceSection(props: Props) {
  // Sin la función CFDI, el candado de plan del panel (el mismo de «Facturas sin orden»), con el recuadro borroso detrás.
  return (
    <div className="mt-8">
      <FeatureGate feature="CFDI" sinToque>
        <InvoiceSectionBody {...props} />
      </FeatureGate>
    </div>
  )
}

function InvoiceSectionBody({ venueId, purchaseOrderId, renglonesEnCero }: Props) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { formatCalendarDate: formatDate } = useVenueDateTime()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isReading, setIsReading] = useState(false)
  // El SERVIDOR pide la función CFDI para leer y subir facturas (doble candado, inventory.routes.ts). Sin ella no se pregunta: el 403
  // de plan salía como «No tienes permiso…» a un DUEÑO, que tiene todos los permisos (D60).
  // Mientras el plan llega, `hasAccess` deja pasar (fail-open a propósito): sin esperar, el 403 de plan se reintentaba 4 veces y salía
  // «No tienes permiso…» unos segundos (D1). Si /plan-tier falla de verdad, `isLoading` baja al agotar sus reintentos y se decide como antes.
  const { hasAccess: cfdi, isLoading: esperandoPlan } = useTierFeatureAccess('CFDI')

  const invoicesQuery = useQuery({
    queryKey: ['purchase-order-invoices', venueId, purchaseOrderId],
    queryFn: () => purchaseOrderInvoiceService.list(venueId, purchaseOrderId),
    enabled: !!venueId && !!purchaseOrderId && cfdi && !esperandoPlan,
  })
  const { data: invoices = [], isLoading } = invoicesQuery

  const attachMutation = useMutation({
    mutationFn: (xml: string) => purchaseOrderInvoiceService.attach(venueId, purchaseOrderId, xml),
    onSuccess: invoice => {
      queryClient.invalidateQueries({ queryKey: ['purchase-order-invoices', venueId, purchaseOrderId] })
      // Conciliar cambia la versión de la orden en el SERVIDOR: sin releerla, «Editar tarifas» o «Editar» abiertos después en esta
      // misma pantalla mandarían una versión vencida y dirían «La orden cambió mientras la editabas» (D51, Codex r2 #1).
      queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, purchaseOrderId] })
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      const cuadra = invoice.matchStatus === 'MATCHED' || invoice.matchStatus === 'PARTIAL'
      toast({
        title: cuadra ? t('invoices.toasts.matchedTitle') : t('invoices.toasts.mismatchTitle'),
        description: cuadra ? t('invoices.toasts.matchedDesc') : t('invoices.toasts.mismatchDesc'),
        variant: cuadra ? undefined : 'destructive',
      })
    },
    onError: (error: any) => {
      toast({
        title: t('invoices.toasts.errorTitle'),
        description: error?.response?.data?.message || t('invoices.toasts.errorDesc'),
        variant: 'destructive',
      })
    },
  })

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // El input se limpia siempre: sin esto, elegir el MISMO archivo otra vez no dispara change.
    event.target.value = ''
    if (!file) return

    setIsReading(true)
    try {
      const xml = await file.text()
      await attachMutation.mutateAsync(xml)
    } catch {
      // El error de red ya lo reporta onError; aquí sólo cae un archivo ilegible.
    } finally {
      setIsReading(false)
    }
  }

  const busy = isReading || attachMutation.isPending

  return (
    <Card className="border-input">
      <CardContent className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-muted-foreground" />
            <h3 className="text-sm font-medium">{t('invoices.title')}</h3>
            {invoices.length > 0 && (
              <Badge variant="secondary" className="rounded-full">
                {invoices.length}
              </Badge>
            )}
          </div>

          <PermissionGate permission="inventory:update">
            <input ref={fileInputRef} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={handleFile} />
            <Button variant="outline" size="sm" className="cursor-pointer" disabled={busy || !cfdi || esperandoPlan} onClick={() => fileInputRef.current?.click()}>
              <Upload className="mr-2 h-4 w-4" />
              {busy ? t('invoices.uploading') : t('invoices.upload')}
            </Button>
          </PermissionGate>
        </div>

        <p className="text-xs text-muted-foreground">{t('invoices.hint')}</p>

        <AvisoDeCarga query={invoicesQuery} hayDatos={invoicesQuery.data !== undefined} />
        {isLoading || esperandoPlan ? (
          <p className="text-sm text-muted-foreground">{t('common:loading')}</p>
        ) : invoicesQuery.data === undefined && falloDeCarga(invoicesQuery) ? null : invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('invoices.empty')}</p>
        ) : (
          <ul className="space-y-3">
            {invoices.map(invoice => (
              <InvoiceRow
                key={invoice.id}
                venueId={venueId}
                invoice={invoice}
                formatDate={formatDate}
                t={t}
                renglonesEnCero={renglonesEnCero}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function InvoiceRow({
  venueId,
  invoice,
  formatDate,
  t,
  renglonesEnCero,
}: {
  venueId: string
  invoice: PurchaseOrderInvoice
  formatDate: (d: string) => string
  t: (key: string, opts?: Record<string, unknown>) => string
  renglonesEnCero?: ReadonlySet<string>
}) {
  const { can } = useAccess()
  const { fullBasePath } = useCurrentVenue()
  const [reviewing, setReviewing] = useState(false)
  const canReceive = can('inventory:create') && can('inventory:update')
  const received = !!invoice.inventoryReceivedAt || (!!invoice.inventoryPreparedAt && invoice.purchaseOrder?.status === 'RECEIVED')
  const waitingApproval = !!invoice.inventoryPreparedAt && invoice.purchaseOrder?.status === 'PENDING_APPROVAL'
  const tone = STATUS_TONE[invoice.matchStatus] ?? 'warn'
  const notes = invoice.inventoryPreparedAt ? null : invoice.matchNotes
  const diff = notes?.totalDifferenceCents ?? 0

  return (
    <li className="rounded-lg border border-input p-4 space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-sm">
            {invoice.serie ? `${invoice.serie}-` : ''}
            {invoice.folio ?? invoice.uuid.slice(0, 8)}
          </p>
          <p className="text-xs text-muted-foreground">
            {invoice.emisorNombre} · {invoice.emisorRfc} · {formatDate(invoice.fechaEmision)}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-sm font-medium tabular-nums">{Currency(invoice.totalCents / 100)}</span>
          {!invoice.inventoryPreparedAt && (tone === 'ok' ? (
            <Badge variant="secondary" className="rounded-full gap-1">
              <CheckCircle2 className="h-3 w-3" />
              {t(`invoices.status.${invoice.matchStatus}`)}
            </Badge>
          ) : (
            <Badge variant="destructive" className="rounded-full gap-1">
              <AlertTriangle className="h-3 w-3" />
              {t(`invoices.status.${invoice.matchStatus}`)}
            </Badge>
          ))}
        </div>
      </div>

      {/* Sólo se explica lo que NO cuadra: si todo está bien, la insignia ya lo dijo. */}
      {invoice.matchStatus === 'PARTIAL' && notes?.accumulatedInvoicedCents != null ? (
        <p className="text-xs text-muted-foreground">
          {t('invoices.partialProgress', {
            invoiced: Currency(notes.accumulatedInvoicedCents / 100),
            total: Currency((notes.orderTotalCents ?? 0) / 100),
          })}
        </p>
      ) : (
        diff !== 0 &&
        invoice.matchStatus !== 'NO_ORDER' && (
          <p className="text-xs text-destructive">
            {t(diff > 0 ? 'invoices.diffOver' : 'invoices.diffUnder', { amount: Currency(Math.abs(diff) / 100) })}
          </p>
        )
      )}
      {!!notes?.unmatchedConceptos && (
        <p className="text-xs text-muted-foreground">{t('invoices.unmatchedLines', { count: notes.unmatchedConceptos })}</p>
      )}
      {!!notes?.unmatchedOrderItemIds?.length && (
        <p className="text-xs text-muted-foreground">{t('invoices.uninvoicedItems', { count: notes.unmatchedOrderItemIds.length })}</p>
      )}
      {notes?.supplierUnverified && (
        <p className="text-xs text-muted-foreground inline-flex items-center gap-1">
          <HelpCircle className="h-3 w-3" />
          {t('invoices.supplierUnverified')}
        </p>
      )}
      {notes?.supplierUnknown && !invoice.supplier && <p className="text-xs text-muted-foreground">{t('invoices.supplierUnknown')}</p>}

      {/* Fase 2: los renglones, con identificación humana de lo que los códigos no reconocen. */}
      {(!invoice.purchaseOrderId || invoice.inventoryPreparedAt) && <div className="flex flex-wrap items-center gap-3" data-tour="invoice-receipt-actions">
        {received ? <Badge variant="secondary">{t('invoices.receipt.received')}</Badge> : waitingApproval ? <p className="text-sm text-muted-foreground">{t('invoices.receipt.waitingApproval')}</p> : <Button variant="outline" size="sm" disabled={!canReceive} onClick={() => setReviewing(true)} data-tour="invoice-review-inventory">{t('invoices.receipt.review')}</Button>}
        {!canReceive && !received && <p className="text-xs text-muted-foreground">{t('invoices.receipt.permission')}</p>}
        {invoice.purchaseOrderId && <Link className="text-sm underline" to={`${fullBasePath}/inventory/purchase-orders/${invoice.purchaseOrderId}`}>{t('invoices.receipt.openOrder')}</Link>}
      </div>}
      {reviewing && <InvoiceInventoryDialog venueId={venueId} invoice={invoice} onClose={() => setReviewing(false)} />}
      <InvoiceLines
        venueId={venueId}
        invoice={invoice}
        editable={can('inventory:update') && !invoice.inventoryPreparedAt && !invoice.inventoryReceivedAt}
        renglonesEnCero={renglonesEnCero}
      />
    </li>
  )
}
