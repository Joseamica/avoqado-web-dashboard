import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useToast } from '@/hooks/use-toast'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { formatPrice, getCurrentPurchaseOrder, guardadoSinConfirmar, nombreDelRenglon } from '@/services/purchaseOrder.service'

type DuplicateOrder = { id: string; orderNumber: string }
type SaveErrorResponse = { status?: number; data?: { code?: string; message?: string; details?: Partial<DuplicateOrder> } }

type SaveResponse = { data?: { id?: string; orderNumber?: string } }
type CreateSummary = { supplier?: string; total: number }
type SaveRequest<T> = {
  venueId: string
  orderId?: string
  data: T & { operationId: string; status?: string; allowDuplicate?: boolean }
  summary?: CreateSummary
}
type PendingCreate<T> = { request: SaveRequest<T>; expiresAt: number }
const PENDING_CREATE_MS = 24 * 60 * 60 * 1000
const PENDING_CREATE_PREFIX = 'avoqado:purchase-order-pending:'

function readPendingEntry<T>(key: string): PendingCreate<T> | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as PendingCreate<T> | null
  } catch {
    return null
  }
}

function readPendingCreate<T>(scope: string, venueId: string): PendingCreate<T> | undefined {
  try {
    let oldest: PendingCreate<T> | undefined
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(`${scope}:`)) continue
      const pending = readPendingEntry<T>(key)
      if (
        pending?.request?.venueId === venueId &&
        !pending.request.orderId &&
        pending.request.data?.status === 'CONFIRMED' &&
        typeof pending.request.data.operationId === 'string' &&
        key === `${scope}:${pending.request.data.operationId}` &&
        Number.isFinite(pending.expiresAt) &&
        pending.expiresAt > Date.now() &&
        (!oldest || pending.expiresAt < oldest.expiresAt)
      ) {
        oldest = pending
      }
    }
    return oldest
  } catch {
    // The write is checked before sending.
  }
}

function removeExpiredPendingCreates() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PENDING_CREATE_PREFIX)) continue
      const pending = readPendingEntry(key)
      if (pending && pending.expiresAt <= Date.now()) localStorage.removeItem(key)
    }
  } catch {
    // Reads and writes still handle an unavailable storage.
  }
}

const cannotSettleEarlierAttempt = (response?: SaveErrorResponse) =>
  response?.status === 401 || response?.status === 403 || response?.data?.code === 'PURCHASE_ORDER_ACTOR_CHANGED'

function forgetPendingCreate(key: string, operationId: string) {
  try {
    localStorage.removeItem(`${key}:${operationId}`)
  } catch {
    // The saved key can still be safely replayed until it expires.
  }
}

const isUncertain = (error: unknown) => {
  const response = (error as { response?: SaveErrorResponse } | null)?.response
  return guardadoSinConfirmar(error) || (response?.status === 500 && typeof response.data?.message !== 'string')
}

export function usePurchaseOrderSave<T>({
  send,
  onSuccess,
  errorMessage,
  operationId: openingId,
  createRecovery,
}: {
  send: (request: SaveRequest<T>) => Promise<SaveResponse>
  onSuccess: (response: SaveResponse) => void
  errorMessage: string
  operationId?: string
  createRecovery?: { userId: string; venueId: string; orderBasePath: string; canConfirm: boolean }
}) {
  const { t } = useTranslation('purchaseOrders')
  const { toast } = useToast()
  const client = useQueryClient()
  const pendingScope = createRecovery ? `${PENDING_CREATE_PREFIX}${createRecovery.venueId}:${createRecovery.userId}` : undefined
  const operationId = useRef(openingId ?? '')
  const [recovered, setRecovered] = useState(() =>
    pendingScope && createRecovery ? readPendingCreate<T>(pendingScope, createRecovery.venueId) : undefined,
  )
  const [uncertain, setUncertain] = useState<SaveRequest<T>>()
  const [duplicate, setDuplicate] = useState<{ request: SaveRequest<T>; order: DuplicateOrder }>()
  const [conflict, setConflict] = useState<{ request: SaveRequest<T>; reusedKey: boolean }>()
  const [orderDeleted, setOrderDeleted] = useState(false)
  const pendingCreate = useRef(recovered)
  const inFlight = useRef(false)
  useEffect(() => {
    if (pendingScope) removeExpiredPendingCreates()
  }, [pendingScope])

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
    mutationFn: ({ request }: { request: SaveRequest<T>; replaying: boolean }) => send(request),
    networkMode: 'always',
    retry: false,
    onSuccess: (response, { request: { venueId, orderId, data } }) => {
      if (pendingScope) forgetPendingCreate(pendingScope, data.operationId)
      void client.invalidateQueries({ queryKey: ['purchase-orders', venueId] })
      const savedOrderId = orderId ?? response.data?.id
      if (savedOrderId) void client.invalidateQueries({ queryKey: ['purchase-order', venueId, savedOrderId] })
    },
    onError: (error, { request: { data }, replaying }) => {
      if (!pendingScope || isUncertain(error)) return
      const response = (error as { response?: SaveErrorResponse } | null)?.response
      // A permission failure on a replay says nothing about the original write.
      if (replaying && cannotSettleEarlierAttempt(response)) return
      forgetPendingCreate(pendingScope, data.operationId)
    },
  })

  const submit = (request: SaveRequest<T>) => {
    if (inFlight.current || conflict || orderDeleted) return
    let replaying = false
    if (pendingScope && createRecovery && request.data.status === 'CONFIRMED') {
      const { venueId, canConfirm } = createRecovery
      if (!canConfirm || request.venueId !== venueId) return
      const prior = pendingCreate.current
      replaying = prior?.request.data.operationId === request.data.operationId
      const expiresAt = replaying && prior ? prior.expiresAt : Date.now() + PENDING_CREATE_MS
      if (expiresAt <= Date.now()) {
        discardPending(request)
        toast({ description: t('messages.pendingCreateExpired'), variant: 'destructive' })
        return
      }
      try {
        const storageKey = `${pendingScope}:${request.data.operationId}`
        if (replaying) {
          if (!localStorage.getItem(storageKey)) {
            discardPending(request)
            toast({ description: t('messages.pendingCreateMissing'), variant: 'destructive' })
            return
          }
        } else {
          localStorage.setItem(storageKey, JSON.stringify({ request, expiresAt }))
        }
        pendingCreate.current = { request, expiresAt }
      } catch {
        toast({ description: t('messages.pendingCreateStorageError'), variant: 'destructive' })
        return
      }
    }
    inFlight.current = true
    // Per-call callbacks are disposed with the form. Cache invalidation above uses the original request even after close.
    mutation.mutate(
      { request, replaying },
      {
        onSuccess,
        onError: error => {
          const response = (error as { response?: SaveErrorResponse } | null)?.response
          const code = response?.data?.code
          if (isUncertain(error)) {
            setDuplicate(undefined)
            setUncertain(request)
            return
          }
          if (replaying && cannotSettleEarlierAttempt(response)) {
            toast({
              description: code === 'PURCHASE_ORDER_ACTOR_CHANGED' ? t('messages.createAccountChanged') : errorMessage,
              variant: 'destructive',
            })
            return
          }
          setRecovered(undefined)
          setDuplicate(undefined)
          pendingCreate.current = undefined
          if (response?.status === 409 && code === 'PURCHASE_ORDER_DUPLICATE' && createRecovery) {
            const order = response.data?.details
            if (typeof order?.id === 'string' && typeof order.orderNumber === 'string') {
              setUncertain(undefined)
              setDuplicate({ request, order: { id: order.id, orderNumber: order.orderNumber } })
              return
            }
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
          toast({
            description: code === 'PURCHASE_ORDER_ACTOR_CHANGED' ? t('messages.createAccountChanged') : errorMessage,
            variant: 'destructive',
          })
        },
        onSettled: () => {
          inFlight.current = false
        },
      },
    )
  }

  const discardPending = (request: SaveRequest<T>) => {
    if (pendingScope) forgetPendingCreate(pendingScope, request.data.operationId)
    operationId.current = ''
    const next = pendingScope && createRecovery ? readPendingCreate<T>(pendingScope, createRecovery.venueId) : undefined
    pendingCreate.current = next
    setRecovered(next)
    setUncertain(undefined)
  }

  const promptedCreate = duplicate?.request ?? recovered?.request ?? (uncertain?.data.status === 'CONFIRMED' ? uncertain : undefined)
  const summary = promptedCreate?.summary
  const summaryText = summary
    ? t('messages.pendingCreateSummary', {
        supplier: summary.supplier || t('messages.pendingCreateUnknownSupplier'),
        total: formatPrice(summary.total),
      })
    : null

  return {
    isPending: mutation.isPending,
    showCreatePrompt: !!promptedCreate,
    blocked: mutation.isPending || !!uncertain || !!recovered || !!duplicate || !!conflict || orderDeleted,
    save: (venueId: string, orderId: string | undefined, data: T, summary?: CreateSummary) => {
      if (uncertain || recovered || duplicate) return
      operationId.current ||= llaveNueva()
      submit({ venueId, orderId, data: { ...data, operationId: operationId.current }, summary })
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
    ) : duplicate && createRecovery ? (
      <div role="alert" className="mb-4 space-y-2">
        <p>{t('messages.duplicateCreate', { folio: duplicate.order.orderNumber })}</p>
        {summaryText && <p>{summaryText}</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={`${createRecovery.orderBasePath}/${encodeURIComponent(duplicate.order.id)}`}>{t('messages.viewDuplicateOrder')}</a>
          </Button>
          <Button
            type="button"
            disabled={mutation.isPending || !createRecovery.canConfirm}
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
    ) : recovered || uncertain ? (
      <div role="alert" className="space-y-2">
        <p>{t(recovered ? 'messages.pendingCreate' : 'messages.unconfirmedSave')}</p>
        {summaryText && <p>{summaryText}</p>}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={
              mutation.isPending ||
              (!!createRecovery && !createRecovery.canConfirm && (recovered?.request ?? uncertain)?.data.status === 'CONFIRMED')
            }
            onClick={() => {
              const request = recovered?.request ?? uncertain
              if (request) submit(request)
            }}
            data-tour="po-retry-save"
          >
            {t('messages.retrySave')}
          </Button>
          {recovered && (
            <Button
              type="button"
              variant="ghost"
              disabled={mutation.isPending}
              onClick={() => discardPending(recovered.request)}
              data-tour="po-discard-pending-create"
            >
              {t('messages.discardPendingCreate')}
            </Button>
          )}
        </div>
      </div>
    ) : null,
  }
}
