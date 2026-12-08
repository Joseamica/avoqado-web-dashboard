import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { falloDeCarga, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { useCandado } from '@/lib/llaveDeEnvio'
import { formatPrice, purchaseOrderService, type AutoReorderReview } from '@/services/purchaseOrder.service'

type Props = { venueId: string; orderId: string; orderNumber: string; state: AutoReorderReview; orderQuery: EstadoDeCarga }

export function AutoReorderReviewPanel({ venueId, orderId, orderNumber, state, orderQuery }: Props) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { can } = useAccess()
  const { fullBasePath } = useCurrentVenue()
  const { formatUnitWithQuantity } = useUnitTranslation()
  const queryClient = useQueryClient()
  const lock = useCandado()
  const pending = state.state === 'PENDING'
  const rejectionReason = pending ? state.rejectionReason : undefined
  const rejectionText =
    rejectionReason === 'PROVIDER_ACCESS'
      ? t('autoReview.providerAccessHelp')
      : rejectionReason === 'PROVIDER_RATE_LIMIT'
        ? t('autoReview.providerRateHelp')
        : rejectionReason === 'PROVIDER_UNAVAILABLE'
          ? t('autoReview.providerUnavailableHelp')
          : t('autoReview.rejectedHelp')
  const needsReview = state.state === 'NEEDS_REVIEW'
  const canCancel = pending || needsReview
  const sendBlockedReason = pending ? state.sendBlockedReason : undefined
  const refreshFailed = falloDeCarga(orderQuery)
  const cannotSend = orderQuery.isError || orderQuery.isPaused || !!sendBlockedReason
  const mutation = useMutation({
    retry: false,
    mutationFn: (action: 'send' | 'cancel') => {
      if (action === 'send' && pending) {
        return purchaseOrderService.confirmAutoReorder(venueId, orderId, state.reviewKey)
      }
      if (action === 'cancel' && canCancel) {
        return purchaseOrderService.cancelPurchaseOrder(venueId, orderId, t('autoReview.cancelReason'), needsReview ? 'NEEDS_REVIEW' : true)
      }
      throw new Error('Order status changed')
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['purchase-order', venueId, orderId] }),
        queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] }),
      ]),
  })
  const act = (action: 'send' | 'cancel') => {
    if (action === 'send' ? !pending || cannotSend : !canCancel) return
    void lock(() => mutation.mutateAsync(action)).catch(() => undefined)
  }
  const sendError = (mutation.error as { response?: { data?: { code?: string; message?: string } } } | null)?.response?.data
  const errorMessage =
    sendError?.code === 'AUTO_REORDER_MATERIAL_CHANGED'
      ? t('autoReview.materialChanged')
      : sendError?.code === 'AUTO_REORDER_REVIEW_CHANGED'
        ? t('autoReview.reviewChanged')
        : sendError?.code === 'AUTO_REORDER_RECENT_REJECTION'
          ? t('autoReview.recentRejection')
          : sendError?.message
  const money = (value: string) => `$${value}`

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <Button asChild variant="ghost">
        <Link to={`${fullBasePath}/inventory/purchase-orders`}>
          <ArrowLeft aria-hidden="true" />
          {t('autoReview.ordersMenu')}
        </Link>
      </Button>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-bold">{orderNumber}</h1>
        <Badge variant="outline">
          {pending ? t('autoReview.pending') : state.state === 'SENDING' ? t('autoReview.sending') : t('autoReview.needsReview')}
        </Badge>
      </div>
      {refreshFailed && (
        <div id="auto-reorder-refresh-failed">
          <AvisoDeCarga query={orderQuery} hayDatos />
        </div>
      )}
      {mutation.isError && (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage || t('autoReview.reload')}</AlertDescription>
        </Alert>
      )}
      {state.state === 'PENDING' && state.previouslyRejected && !mutation.isError && (
        <Alert>
          <AlertDescription>{rejectionText}</AlertDescription>
        </Alert>
      )}
      {sendBlockedReason && (
        <Alert id="auto-reorder-send-blocked">
          <AlertDescription>
            {sendBlockedReason === 'DISABLED' ? t('autoReview.disabledHelp') : t('autoReview.planRequiredHelp')}
          </AlertDescription>
        </Alert>
      )}
      {!pending && (
        <Alert>
          <AlertDescription>{state.state === 'SENDING' ? t('autoReview.sendingHelp') : t('autoReview.unconfirmedHelp')}</AlertDescription>
        </Alert>
      )}
      {state.state === 'PENDING' && (
        <>
          <div className="grid gap-3 border-y py-4 sm:grid-cols-2">
            <div>
              <div className="text-sm text-muted-foreground">{t('details.supplier')}</div>
              <div className="font-semibold">{state.review.supplierName}</div>
              <div className="break-all">{state.review.to || t('autoReview.noEmail')}</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">{t('autoReview.deliveryAddress')}</div>
              <div className="font-semibold">{state.review.venueName}</div>
              <div>{state.review.shippingAddress}</div>
            </div>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('details.items')}</TableHead>
                <TableHead>{t('autoReview.quantity')}</TableHead>
                <TableHead className="text-right">{t('autoReview.unitPrice')}</TableHead>
                <TableHead className="text-right">{t('columns.total')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.review.items.map((item, index) => (
                <TableRow key={index}>
                  <TableCell>{item.name}</TableCell>
                  <TableCell>
                    {item.quantity} {formatUnitWithQuantity(Number(item.quantity), item.unit)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(item.unitPrice)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(item.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <dl className="ml-auto grid max-w-xs grid-cols-2 gap-2">
            <dt>{t('autoReview.subtotal')}</dt>
            <dd className="text-right">{formatPrice(state.review.subtotal)}</dd>
            <dt>{t('autoReview.tax')}</dt>
            <dd className="text-right">{formatPrice(state.review.tax)}</dd>
            <dt className="font-semibold">{t('autoReview.total')}</dt>
            <dd className="text-right font-semibold">{formatPrice(state.review.total)}</dd>
          </dl>
        </>
      )}
      {canCancel && can('inventory:update') && (
        <div className="flex flex-wrap justify-end gap-3">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="lg" disabled={mutation.isPending}>
                {t('actions.cancelOrder')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('actions.cancelTitle')}</AlertDialogTitle>
                <AlertDialogDescription>
                  {needsReview ? t('autoReview.cancelUnconfirmedHelp') : t('autoReview.cancelHelp')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('common:goBack')}</AlertDialogCancel>
                <AlertDialogAction onClick={() => act('cancel')}>{t('actions.cancelOrder')}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {state.state === 'PENDING' && (
            <Button
              size="lg"
              data-tour="purchase-order-send-to-supplier"
              onClick={() => act('send')}
              disabled={mutation.isPending || !state.review.to || cannotSend}
              aria-describedby={refreshFailed ? 'auto-reorder-refresh-failed' : sendBlockedReason ? 'auto-reorder-send-blocked' : undefined}
            >
              {mutation.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('autoReview.send')}
            </Button>
          )}
        </div>
      )}
    </main>
  )
}
