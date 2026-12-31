import { useState } from 'react'
import { isAxiosError } from 'axios'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { useVerCostos } from '@/hooks/use-ver-costos'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  AlertDialog,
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
import { useToast } from '@/hooks/use-toast'
import { useUnitTranslation } from '@/hooks/use-unit-translation'
import { falloDeCarga, type EstadoDeCarga } from '@/lib/falloDeCarga'
import { useCandado } from '@/lib/llaveDeEnvio'
import { formatPrice, purchaseOrderService, type AutoReorderReview } from '@/services/purchaseOrder.service'

type Props = {
  venueId: string
  orderId: string
  orderNumber: string
  state: Extract<AutoReorderReview, { state: 'PENDING' }>
  orderQuery: EstadoDeCarga
}

export function AutoReorderReviewPanel({ venueId, orderId, orderNumber, state, orderQuery }: Props) {
  const { t } = useTranslation(['purchaseOrders', 'common'])
  const { can } = useAccess()
  const veCostos = useVerCostos()
  const { fullBasePath } = useCurrentVenue()
  const { formatUnitWithQuantity } = useUnitTranslation()
  const queryClient = useQueryClient()
  const lock = useCandado()
  const { toast } = useToast()
  const orderKey = ['purchase-order', venueId, orderId]
  const { sendBlockedReason } = state
  const refreshFailed = falloDeCarga(orderQuery)
  const cannotSend = orderQuery.isError || orderQuery.isPaused || !!sendBlockedReason
  const [cancelOpen, setCancelOpen] = useState(false)
  // Ya se envió o se canceló: este panel no vuelve a ofrecer sus botones aunque la pantalla tarde en traer el estado nuevo
  // (el aviso del socket cancela la relectura que se esperaba; prueba en navegador, red lenta).
  const [done, setDone] = useState(false)
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (action: 'send' | 'cancel') => {
      const result = await (action === 'send'
        ? purchaseOrderService.confirmAutoReorder(venueId, orderId, state.reviewKey)
        : purchaseOrderService.cancelPurchaseOrder(venueId, orderId, t('autoReview.cancelReason'), true))
      setDone(true)
      await queryClient.invalidateQueries({ queryKey: orderKey })
      return result
    },
    onSuccess: (_data, action) => {
      if (action === 'cancel') setCancelOpen(false)
    },
    onSettled: async (_data, error) => {
      if (isAxiosError(error) && error.code === 'ERR_INTERNET_DISCONNECTED') return
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      if (!error) return
      await queryClient.invalidateQueries({ queryKey: orderKey })
      // Otra pestaña ya la envió o la canceló: este panel se va con todo y su aviso, así que el motivo del rechazo sale aparte.
      const fresh = queryClient.getQueryData<{ data?: { autoReorderReview?: { state?: string } | null } }>(orderKey)
      const message = isAxiosError(error) ? (error.response?.data as { message?: string } | undefined)?.message : undefined
      if (message && fresh && fresh.data?.autoReorderReview?.state !== 'PENDING') toast({ description: message, variant: 'destructive' })
    },
  })
  const busy = mutation.isPending || done
  const act = (action: 'send' | 'cancel') => {
    if (done || (action === 'send' && cannotSend)) return
    void lock(() => mutation.mutateAsync(action)).catch(() => undefined)
  }
  const sendError = (mutation.error as { response?: { data?: { code?: string; message?: string } } } | null)?.response?.data
  const offline = isAxiosError(mutation.error) && mutation.error.code === 'ERR_INTERNET_DISCONNECTED'
  const errorMessage = offline
    ? t('common:errors.offline')
    : sendError?.code === 'AUTO_REORDER_MATERIAL_CHANGED'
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
        <Badge variant="outline">{t('autoReview.pending')}</Badge>
      </div>
      {refreshFailed && (
        <div id="auto-reorder-refresh-failed">
          <AvisoDeCarga query={orderQuery} hayDatos />
        </div>
      )}
      {mutation.isError && !cancelOpen && (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage || t('autoReview.reload')}</AlertDescription>
        </Alert>
      )}
      {sendBlockedReason && (
        <Alert id="auto-reorder-send-blocked">
          <AlertDescription>
            {sendBlockedReason === 'DISABLED' ? t('autoReview.disabledHelp') : t('autoReview.planRequiredHelp')}
          </AlertDescription>
        </Alert>
      )}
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
            {veCostos && <TableHead className="text-right">{t('autoReview.unitPrice')}</TableHead>}
            {veCostos && <TableHead className="text-right">{t('columns.total')}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {state.review.items.map((item, index) => (
            <TableRow key={index}>
              <TableCell>{item.name}</TableCell>
              <TableCell>
                {item.quantity} {formatUnitWithQuantity(Number(item.quantity), item.unit, false)}
              </TableCell>
              {veCostos && <TableCell className="text-right tabular-nums">{money(item.unitPrice)}</TableCell>}
              {veCostos && <TableCell className="text-right tabular-nums">{money(item.total)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {veCostos && (
        <dl className="ml-auto grid max-w-xs grid-cols-2 gap-2">
          <dt>{t('autoReview.subtotal')}</dt>
          <dd className="text-right">{formatPrice(state.review.subtotal)}</dd>
          <dt>{t('autoReview.tax')}</dt>
          <dd className="text-right">{formatPrice(state.review.tax)}</dd>
          <dt className="font-semibold">{t('autoReview.total')}</dt>
          <dd className="text-right font-semibold">{formatPrice(state.review.total)}</dd>
        </dl>
      )}
      {can('inventory:update') && !veCostos && (
        <Alert>
          <AlertDescription>{t('autoReview.needsCosts')}</AlertDescription>
        </Alert>
      )}
      {!can('inventory:update') && (
        <Alert>
          <AlertDescription>{t('autoReview.noPermission')}</AlertDescription>
        </Alert>
      )}
      {can('inventory:update') && (
        <div className="flex flex-wrap justify-end gap-3">
          <AlertDialog
            open={cancelOpen}
            onOpenChange={open => {
              // Con la cancelación en curso, la ventana no se cierra: cerrarla volvía a ofrecer los botones del panel.
              if (mutation.isPending) return
              mutation.reset()
              setCancelOpen(open)
            }}
          >
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="lg" disabled={busy}>
                {t('actions.cancelOrder')}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('actions.cancelTitle')}</AlertDialogTitle>
                <AlertDialogDescription>{t('autoReview.cancelHelp')}</AlertDialogDescription>
              </AlertDialogHeader>
              {mutation.isError && (
                <Alert variant="destructive">
                  <AlertDescription>{errorMessage || t('actions.cancelError')}</AlertDescription>
                </Alert>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>{t('common:goBack')}</AlertDialogCancel>
                <Button disabled={busy} onClick={() => act('cancel')}>
                  {t('actions.cancelOrder')}
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {veCostos && (
            <Button
              size="lg"
              data-tour="purchase-order-send-to-supplier"
              onClick={() => act('send')}
              disabled={busy || !state.review.to || cannotSend}
              aria-describedby={refreshFailed ? 'auto-reorder-refresh-failed' : sendBlockedReason ? 'auto-reorder-send-blocked' : undefined}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {t('autoReview.send')}
            </Button>
          )}
        </div>
      )}
    </main>
  )
}
