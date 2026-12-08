import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { getCurrentPurchaseOrder, type PurchaseOrder } from '@/services/purchaseOrder.service'

type OrderTarget = { venueId: string; orderId: string }

/** One mount (including the first read) is one opening. No cached data can initialize the form. */
export function PurchaseOrderOpening({
  target,
  title,
  onClose,
  canEdit,
  children,
}: {
  target: OrderTarget
  title: string
  onClose: () => void
  canEdit: (order: PurchaseOrder) => boolean
  children: (order: PurchaseOrder, operationId: string) => ReactNode
}) {
  const { t } = useTranslation('purchaseOrders')
  const [operationId] = useState(llaveNueva)
  const query = useQuery({
    queryKey: ['purchase-order-opening', operationId],
    queryFn: () => getCurrentPurchaseOrder(target.venueId, target.orderId),
    networkMode: 'always',
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  })
  if (query.data && canEdit(query.data)) return children(query.data, operationId)

  return (
    <FullScreenModal open onClose={onClose} title={t('messages.loadingOrderForEdit')}>
      <div className="mx-auto max-w-4xl space-y-3 p-6">
        {query.isFetching ? (
          <p role="status">{title}</p>
        ) : query.isError ? (
          <>
            <p role="alert">{t('messages.couldNotReadCurrentOrder')}</p>
            <Button onClick={() => void query.refetch()}>{t('messages.retrySave')}</Button>
          </>
        ) : (
          <p role="alert">{t('messages.orderCanNoLongerBeEdited')}</p>
        )}
      </div>
    </FullScreenModal>
  )
}
