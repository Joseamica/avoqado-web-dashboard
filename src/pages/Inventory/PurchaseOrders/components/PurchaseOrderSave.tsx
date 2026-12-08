import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { formatPrice, getCurrentPurchaseOrder, guardadoSinConfirmar, nombreDelRenglon } from '@/services/purchaseOrder.service'

type SaveErrorResponse = { status?: number; data?: { code?: string; message?: string } }

type SaveResponse = { data?: { id?: string; orderNumber?: string } }
type SaveRequest<T> = { venueId: string; orderId?: string; data: T & { operationId: string } }

export function usePurchaseOrderSave<T>({
  send,
  onSuccess,
  errorMessage,
  operationId: openingId,
}: {
  send: (request: SaveRequest<T>) => Promise<SaveResponse>
  onSuccess: (response: SaveResponse) => void
  errorMessage: string
  operationId?: string
}) {
  const { t } = useTranslation('purchaseOrders')
  const { toast } = useToast()
  const client = useQueryClient()
  const [operationId] = useState(() => openingId ?? llaveNueva())
  const [uncertain, setUncertain] = useState<SaveRequest<T>>()
  const [conflict, setConflict] = useState<{ request: SaveRequest<T>; reusedKey: boolean }>()
  const [orderDeleted, setOrderDeleted] = useState(false)
  const inFlight = useRef(false)

  const {
    data: currentOrder,
    isError: currentOrderFailed,
    refetch,
  } = useQuery({
    queryKey: ['purchase-order-save-conflict', operationId],
    queryFn: () => getCurrentPurchaseOrder(conflict!.request.venueId, conflict!.request.orderId!),
    enabled: !!conflict?.request.orderId,
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  })

  const mutation = useMutation({
    mutationFn: send,
    networkMode: 'always',
    retry: false,
    onSuccess: (response, { venueId, orderId }) => {
      void client.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      const savedOrderId = orderId ?? response.data?.id
      if (savedOrderId) void client.invalidateQueries({ queryKey: ['purchase-order', venueId, savedOrderId] })
    },
  })

  const submit = (request: SaveRequest<T>) => {
    if (inFlight.current || conflict || orderDeleted) return
    inFlight.current = true
    // Per-call callbacks are disposed with the form. Cache invalidation above uses the original request even after close.
    mutation.mutate(request, {
      onSuccess,
      onError: error => {
        const response = (error as { response?: SaveErrorResponse } | null)?.response
        const code = response?.data?.code
        if (guardadoSinConfirmar(error) || (response?.status === 500 && typeof response.data?.message !== 'string')) {
          setUncertain(request)
          return
        }
        if (response?.status === 409 && code === 'PURCHASE_ORDER_OPERATION_DELETED') {
          setOrderDeleted(true)
          setUncertain(undefined)
          void client.invalidateQueries({ queryKey: ['purchase-orders', request.venueId] })
          if (request.orderId) void client.invalidateQueries({ queryKey: ['purchase-order', request.venueId, request.orderId] })
          return
        }
        if (response?.status === 409 && (code === 'PURCHASE_ORDER_CHANGED' || code === 'PURCHASE_ORDER_OPERATION_CONFLICT')) {
          setConflict({ request, reusedKey: code === 'PURCHASE_ORDER_OPERATION_CONFLICT' })
          setUncertain(undefined)
          return
        }
        // A later permission rejection cannot settle an earlier attempt.
        if (response?.status !== 401 && response?.status !== 403) setUncertain(undefined)
        toast({ description: errorMessage, variant: 'destructive' })
      },
      onSettled: () => {
        inFlight.current = false
      },
    })
  }

  return {
    isPending: mutation.isPending,
    blocked: mutation.isPending || !!uncertain || !!conflict || orderDeleted,
    save: (venueId: string, orderId: string | undefined, data: T) => {
      if (!uncertain) submit({ venueId, orderId, data: { ...data, operationId } })
    },
    feedback: orderDeleted ? (
      <p role="alert">{t('messages.savedOrderDeleted')}</p>
    ) : conflict ? (
      <div role="alert" className="space-y-2">
        <p>{t(conflict.reusedKey ? 'messages.operationConflict' : 'messages.changedWhileEditing')}</p>
        {conflict.request.orderId &&
          (currentOrder ? (
            <>
              <p>
                {t('messages.currentOrder', {
                  folio: currentOrder.orderNumber,
                  estado: t(`statuses.${currentOrder.status}`),
                  total: formatPrice(currentOrder.total),
                  nota: currentOrder.notes || '—',
                  iva: Math.round(Number(currentOrder.taxRate) * 1e6) / 1e4,
                  comision: Math.round(Number(currentOrder.commissionRate) * 1e6) / 1e4,
                })}
              </p>
              <details>
                <summary>{t('messages.currentOrderItems')}</summary>
                <ul className="list-disc pl-5">
                  {currentOrder.items.map(item => (
                    <li key={item.id}>
                      {t('messages.currentOrderItem', {
                        nombre: nombreDelRenglon(item),
                        cantidad: item.quantityOrdered,
                        precio: item.unitPrice,
                      })}
                    </li>
                  ))}
                </ul>
              </details>
            </>
          ) : currentOrderFailed ? (
            <>
              <p>{t('messages.couldNotReadCurrentOrder')}</p>
              <Button type="button" variant="outline" onClick={() => void refetch()}>
                {t('messages.retrySave')}
              </Button>
            </>
          ) : (
            <p>{t('messages.loadingOrderForEdit')}</p>
          ))}
      </div>
    ) : uncertain ? (
      <div role="alert" className="space-y-2">
        <p>{t('messages.unconfirmedSave')}</p>
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => submit(uncertain)} data-tour="po-retry-save">
          {t('messages.retrySave')}
        </Button>
      </div>
    ) : null,
  }
}
