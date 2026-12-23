import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { EditPurchaseOrderFees } from './EditPurchaseOrderFees'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/purchaseOrder.service')>()),
  getCurrentPurchaseOrder: vi.fn(() => new Promise(() => {})),
}))

// D56 (hz:77bc0e80:D56, #28): tras el «La orden cambió», la ficha de atrás se vuelve a leer; no se queda con los totales viejos.
it('un 409 al guardar las tarifas vuelve a leer la ficha y la lista', async () => {
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockRejectedValue({
    response: { status: 409, data: { code: 'PURCHASE_ORDER_CHANGED' } },
  })
  const client = new QueryClient()
  const releer = vi.spyOn(client, 'invalidateQueries')
  render(
    <QueryClientProvider client={client}>
      <EditPurchaseOrderFees
        venueId="venue"
        order={{ id: 'po', taxRate: 0.16, commissionRate: 0, updatedAt: '2026-12-08T00:00:00.000Z' } as PurchaseOrder}
        operationId="op-1"
        onClose={() => {}}
      />
    </QueryClientProvider>,
  )
  await userEvent.setup().click(screen.getByRole('button', { name: 'actions.save' }))
  expect(await screen.findByText('messages.changedWhileEditing')).toBeInTheDocument()
  await waitFor(() => expect(releer).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] }))
  expect(releer).toHaveBeenCalledWith({ queryKey: ['purchase-orders', 'venue'] })
})
