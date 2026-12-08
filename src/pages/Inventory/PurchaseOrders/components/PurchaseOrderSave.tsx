import { useCallback, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { formatPrice, getCurrentPurchaseOrder, guardadoSinConfirmar, nombreDelRenglon } from '@/services/purchaseOrder.service'

type DuplicateOrder = { id: string; orderNumber: string; createdAt?: string }
type SaveErrorResponse = { status?: number; data?: { code?: string; message?: string; details?: Partial<DuplicateOrder> } }

type SaveResponse = { data?: { id?: string; orderNumber?: string } }
type SaveRequest<T> = {
  venueId: string
  orderId?: string
  data: T & { operationId: string; status?: string; allowDuplicate?: boolean }
}

const cannotSettleEarlierAttempt = (response?: SaveErrorResponse) =>
  response?.status === 401 || response?.status === 403 || response?.data?.code === 'PURCHASE_ORDER_ACTOR_CHANGED'

export function usePurchaseOrderSave<T>({
  send,
  onSuccess,
  errorMessage,
  operationId: openingId,
  createConfirmation,
}: {
  send: (request: SaveRequest<T>) => Promise<SaveResponse>
  onSuccess: (response: SaveResponse) => void
  errorMessage: string
  operationId?: string
  createConfirmation?: { orderBasePath: string; canConfirm: boolean; canCreate: boolean }
}) {
  const { t } = useTranslation('purchaseOrders')
  const { toast } = useToast()
  const client = useQueryClient()
  const operationId = useRef(openingId ?? '')
  const [uncertain, setUncertain] = useState<SaveRequest<T>>()
  const [duplicate, setDuplicate] = useState<{ request: SaveRequest<T>; order: DuplicateOrder }>()
  const clearDuplicate = useCallback(() => setDuplicate(undefined), [])
  const [conflict, setConflict] = useState<{ request: SaveRequest<T>; reusedKey: boolean }>()
  const [orderDeleted, setOrderDeleted] = useState(false)
  const inFlight = useRef(false)

  const {
    data: currentOrder,
    isError: currentOrderFailed,
    refetch,
  } = useQuery({
    queryKey: ['purchase-order-save-conflict', conflict?.request.data.operationId],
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
    onError: (error, { venueId }) => {
      if (guardadoSinConfirmar(error)) void client.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
    },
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
        if (guardadoSinConfirmar(error)) {
          setDuplicate(undefined)
          setUncertain(request)
          return
        }
        if (uncertain && cannotSettleEarlierAttempt(response)) {
          toast({
            description: code === 'PURCHASE_ORDER_ACTOR_CHANGED' ? t('messages.createAccountChanged') : errorMessage,
            variant: 'destructive',
          })
          return
        }
        operationId.current = ''
        setUncertain(undefined)
        setDuplicate(undefined)
        if (response?.status === 409 && code === 'PURCHASE_ORDER_DUPLICATE' && createConfirmation) {
          const order = response.data?.details
          if (typeof order?.id === 'string' && typeof order.orderNumber === 'string') {
            setDuplicate({ request, order: { id: order.id, orderNumber: order.orderNumber, createdAt: order.createdAt } })
            return
          }
        }
        if (response?.status === 409 && code === 'PURCHASE_ORDER_OPERATION_DELETED') {
          setOrderDeleted(true)
          void client.invalidateQueries({ queryKey: ['purchase-orders', request.venueId] })
          if (request.orderId) void client.invalidateQueries({ queryKey: ['purchase-order', request.venueId, request.orderId] })
          return
        }
        if (response?.status === 409 && (code === 'PURCHASE_ORDER_CHANGED' || code === 'PURCHASE_ORDER_OPERATION_CONFLICT')) {
          setConflict({ request, reusedKey: code === 'PURCHASE_ORDER_OPERATION_CONFLICT' })
          return
        }
        const message =
          (response?.status === 400 || response?.status === 409 || response?.status === 422) && typeof response.data?.message === 'string'
            ? response.data.message.trim()
            : undefined
        toast({
          description: code === 'PURCHASE_ORDER_ACTOR_CHANGED' ? t('messages.createAccountChanged') : message || errorMessage,
          variant: 'destructive',
        })
      },
      onSettled: () => {
        inFlight.current = false
      },
    })
  }

  const createdAt = Date.parse(duplicate?.order.createdAt ?? '')
  return {
    isPending: mutation.isPending,
    blocked: mutation.isPending || !!uncertain || !!conflict || orderDeleted,
    clearDuplicate,
    save: (venueId: string, orderId: string | undefined, data: T) => {
      if (uncertain) return
      clearDuplicate()
      operationId.current ||= llaveNueva()
      submit({ venueId, orderId, data: { ...data, operationId: operationId.current } })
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
    ) : duplicate && createConfirmation ? (
      <div role="alert" className="mb-4 space-y-2">
        <p>
          {Number.isFinite(createdAt)
            ? t('messages.duplicateCreateRecent', {
                folio: duplicate.order.orderNumber,
                count: Math.max(0, Math.floor((Date.now() - createdAt) / 60_000)),
              })
            : t('messages.duplicateCreate', { folio: duplicate.order.orderNumber })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={`${createConfirmation.orderBasePath}/${encodeURIComponent(duplicate.order.id)}`}>{t('messages.viewDuplicateOrder')}</a>
          </Button>
          <Button
            type="button"
            disabled={
              mutation.isPending ||
              !(duplicate.request.data.status === 'CONFIRMED' ? createConfirmation.canConfirm : createConfirmation.canCreate)
            }
            onClick={() => {
              operationId.current = llaveNueva()
              submit({ ...duplicate.request, data: { ...duplicate.request.data, operationId: operationId.current, allowDuplicate: true } })
            }}
            data-tour="po-create-duplicate"
          >
            {t('messages.createDuplicateAnyway')}
          </Button>
        </div>
      </div>
    ) : uncertain ? (
      <div role="alert" className="space-y-2">
        <p>{t('messages.unconfirmedSave')}</p>
        <Button
          type="button"
          variant="outline"
          disabled={mutation.isPending || (uncertain.data.status === 'CONFIRMED' && !createConfirmation?.canConfirm)}
          onClick={() => submit(uncertain)}
          data-tour="po-retry-save"
        >
          {t('messages.retrySave')}
        </Button>
      </div>
    ) : null,
  }
}
