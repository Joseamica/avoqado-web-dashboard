import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { LabelPrintDialog } from '../LabelPrintDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

// hz:5e629f81:D1 · Un renglón con lo pedido en 0 (lo que falta se cerró y no llegó nada) no se precarga: no lleva etiqueta.
// Lo pedido llega como el SERVIDOR lo manda (Decimal en texto).
it('la precarga se salta los renglones con lo pedido en 0', async () => {
  const generar = vi.spyOn(purchaseOrderService, 'generateLabels').mockResolvedValue({ blob: new Blob(), totalLabels: 3 })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  const order = {
    id: 'po',
    orderNumber: 'OC-1',
    items: [
      { id: 'r1', quantityOrdered: '0', rawMaterial: { id: 'm1', name: 'Azúcar' } },
      { id: 'r2', quantityOrdered: '3', rawMaterial: { id: 'm2', name: 'Harina' } },
    ],
  } as unknown as PurchaseOrder
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LabelPrintDialog open onOpenChange={() => {}} purchaseOrder={order} venueId="venue" />
    </QueryClientProvider>,
  )
  expect(screen.getByText('labels.totalLabels', { exact: false }).textContent).toBe('labels.totalLabels: 3')
  fireEvent.click(screen.getByRole('button', { name: 'labels.createLabels' }))
  await waitFor(() => expect(generar).toHaveBeenCalled())
  expect(generar.mock.calls[0][2].items).toEqual([{ itemId: 'r2', quantity: 3 }])
})
