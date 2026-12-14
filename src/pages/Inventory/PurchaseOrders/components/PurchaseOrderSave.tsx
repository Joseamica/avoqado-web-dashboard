import { Fragment, useCallback, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { formatPrice, getCurrentPurchaseOrder, guardadoSinConfirmar, nombreDelRenglon } from '@/services/purchaseOrder.service'

type DuplicateOrder = { id: string; orderNumber: string; createdAt?: string; alsoMatching?: { id: string; orderNumber: string }[] }
type SaveErrorResponse = { status?: number; data?: { code?: string; message?: string; details?: Partial<DuplicateOrder> } }

type SaveResponse = { data?: { id?: string; orderNumber?: string } }
type SaveRequest<T> = {
  venueId: string
  orderId?: string
  data: T & { operationId: string; status?: string; allowDuplicateOf?: string[] }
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
  createConfirmation?: { orderBasePath: string; canConfirm: boolean; onConfirm: (attempt: number) => void }
}) {
  const { t } = useTranslation('purchaseOrders')
  const { toast } = useToast()
  const client = useQueryClient()
  const firstOperationId = useRef(openingId)
  const attempt = useRef(0)
  const inFlight = useRef(false)
  const [uncertain, setUncertain] = useState<SaveRequest<T>>()
  const [duplicate, setDuplicate] = useState<{ attempt: number; reviewed: string[]; order: DuplicateOrder }>()
  const clearDuplicate = useCallback(() => {
    if (!inFlight.current) setDuplicate(undefined)
  }, [])
  const [conflict, setConflict] = useState<{ request: SaveRequest<T>; reusedKey: boolean }>()
  const [orderDeleted, setOrderDeleted] = useState(false)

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
    // Sin acuse, o con un 409 (la orden ya no es la que se abrió), lo que está en pantalla puede ser viejo: se vuelve a leer.
    onError: (error, { venueId, orderId }) => {
      if (!guardadoSinConfirmar(error) && (error as { response?: SaveErrorResponse }).response?.status !== 409) return
      void client.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      if (orderId) void client.invalidateQueries({ queryKey: ['purchase-order', venueId, orderId] })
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
    const sent = ++attempt.current
    // Per-call callbacks are disposed with the form. Cache invalidation above uses the original request even after close.
    mutation.mutate(request, {
      onSuccess,
      onError: error => {
        const response = (error as { response?: SaveErrorResponse } | null)?.response
        const code = response?.data?.code
        const status = response?.status
        // No salió del navegador: una duda o un aviso anterior sigue como estaba. Y con una duda abierta no se afirma que la
        // orden no se guardó: el primer intento pudo llegar.
        if ((error as { code?: string }).code === 'ERR_INTERNET_DISCONNECTED') {
          toast({ description: t(uncertain ? 'common:errors.offline' : 'messages.saveOffline'), variant: 'destructive' })
          return
        }
        const message =
          status != null && status >= 400 && status < 500 && typeof response?.data?.message === 'string'
            ? response.data.message.trim()
            : undefined
        if (guardadoSinConfirmar(error)) {
          setDuplicate(undefined)
          setUncertain(request)
          if (message) toast({ description: message, variant: 'destructive' })
          return
        }
        if (uncertain && cannotSettleEarlierAttempt(response)) {
          toast({
            description: message || (code === 'PURCHASE_ORDER_ACTOR_CHANGED' ? t('messages.createAccountChanged') : errorMessage),
            variant: 'destructive',
          })
          return
        }
        setUncertain(undefined)
        setDuplicate(undefined)
        if (response?.status === 409 && code === 'PURCHASE_ORDER_DUPLICATE' && request.data.status === 'CONFIRMED' && createConfirmation) {
          const order = response.data?.details
          if (typeof order?.id === 'string' && typeof order.orderNumber === 'string') {
            setDuplicate({
              attempt: sent,
              // Only what the warning lists gets confirmed.
              reviewed: [...(request.data.allowDuplicateOf ?? []), order.id, ...(order.alsoMatching ?? []).map(o => o.id)],
              order: { id: order.id, orderNumber: order.orderNumber, createdAt: order.createdAt, alsoMatching: order.alsoMatching },
            })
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
        toast({
          description: message || (code === 'PURCHASE_ORDER_ACTOR_CHANGED' ? t('messages.createAccountChanged') : errorMessage),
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
    isSaving: () => inFlight.current,
    save: (venueId: string, orderId: string | undefined, data: T, confirmationAttempt?: number) => {
      if (uncertain || inFlight.current || conflict || orderDeleted) return
      const isConfirmation = confirmationAttempt !== undefined
      if (isConfirmation && (duplicate?.attempt !== confirmationAttempt || attempt.current !== confirmationAttempt)) return
      const operationId = firstOperationId.current ?? llaveNueva()
      firstOperationId.current = undefined
      setDuplicate(undefined)
      submit({
        venueId,
        orderId,
        data: { ...data, operationId, ...(isConfirmation && { allowDuplicateOf: duplicate?.reviewed }) },
      })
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
                {t(currentOrder.ivaPorRenglon ? 'messages.currentOrderPorRenglon' : 'messages.currentOrder', {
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
          {!Number.isFinite(createdAt)
            ? t('messages.duplicateCreate', { folio: duplicate.order.orderNumber })
            : Date.now() - createdAt < 60_000
              ? t('messages.duplicateCreateJustNow', { folio: duplicate.order.orderNumber })
              : t('messages.duplicateCreateRecent', {
                  folio: duplicate.order.orderNumber,
                  count: Math.floor((Date.now() - createdAt) / 60_000),
                })}
        </p>
        {!!duplicate.order.alsoMatching?.length && (
          <p>
            {t('messages.duplicateAlso')}{' '}
            {duplicate.order.alsoMatching.map((other, i) => (
              <Fragment key={other.id}>
                {i > 0 && ', '}
                <a
                  className="underline"
                  href={`${createConfirmation.orderBasePath}/${encodeURIComponent(other.id)}`}
                  target="_blank"
                  rel="noopener"
                >
                  {other.orderNumber}
                </a>
              </Fragment>
            ))}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={`${createConfirmation.orderBasePath}/${encodeURIComponent(duplicate.order.id)}`} target="_blank" rel="noopener">
              {t('messages.viewDuplicateOrder')}
            </a>
          </Button>
          <Button
            type="button"
            disabled={mutation.isPending || !createConfirmation.canConfirm}
            onClick={() => createConfirmation.onConfirm(duplicate.attempt)}
            data-tour="po-create-duplicate"
          >
            {t('messages.createDuplicateAnyway')}
          </Button>
        </div>
      </div>
    ) : uncertain ? (
      <div role="alert" className="mb-4 space-y-2">
        <p>{t('messages.unconfirmedSave')}</p>
        <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => submit(uncertain)} data-tour="po-retry-save">
          {t('messages.retrySave')}
        </Button>
      </div>
    ) : null,
  }
}
