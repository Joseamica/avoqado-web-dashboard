import { EventEmitter } from 'node:events'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import PurchaseOrderDetailPage from './PurchaseOrderDetailPage'
import {
  purchaseOrderService,
  PurchaseOrderStatus,
  PurchaseOrderItemStatus,
  Unit,
  type PurchaseOrder,
} from '@/services/purchaseOrder.service'

// D54 (hz:77bc0e80:D54, Codex r2 #7): el detalle de una orden con el aviso «Ya pedido» DE VERDAD (las demás pruebas del
// detalle lo simulan entero). Avisa mientras la orden no se confirma, sin contarse a sí misma, y deja de preguntar después.
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue', venue: { id: 'venue' }, fullBasePath: '/venues/test' }),
}))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => children }))
const socket = new EventEmitter()
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ socket }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key) }),
}))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnitWithQuantity: (_qty: number, unit: string) => unit, getShortLabel: (unit: string) => unit }),
}))
vi.mock('./components/POActions', () => ({ POActions: () => null }))
vi.mock('./components/InvoiceSection', () => ({ InvoiceSection: () => null }))
vi.mock('@/utils/datetime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ formatTime: () => '10:32' }),
}))

const orden = (status: PurchaseOrderStatus): PurchaseOrder => ({
  id: 'po',
  venueId: 'venue',
  supplierId: 'supplier',
  orderNumber: 'OC-20',
  status,
  orderDate: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  createdById: 'staff',
  subtotal: '900',
  total: '1044',
  taxRate: '0' as unknown as number,
  taxAmount: '144',
  commissionRate: 0,
  commission: '0',
  supplier: { name: 'Proveedor' },
  items: [
    {
      id: 'item',
      purchaseOrderId: 'po',
      rawMaterialId: 'raw',
      quantityOrdered: 3,
      quantityReceived: 0,
      unit: Unit.KILOGRAM,
      unitPrice: '300',
      total: '900',
      receiveStatus: PurchaseOrderItemStatus.PENDING,
      rawMaterial: { id: 'raw', name: 'Harina', unit: Unit.GRAM },
    },
  ],
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function montar(status: PurchaseOrderStatus) {
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockResolvedValue({ data: orden(status) } as never)
  const yaPedido = vi.spyOn(purchaseOrderService, 'getOnOrder').mockResolvedValue([
    {
      rawMaterialId: 'raw',
      productId: null,
      totalDeOrdenes: 1,
      ordenes: [{ id: 'otra', orderNumber: 'OC-12', status: 'SENT', pendiente: 30, unit: 'KILOGRAM', presentationName: null }],
    },
  ] as never)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return yaPedido
}

// REJECTED: «Corregir y reenviar» la manda otra vez a aprobación desde esta misma pantalla (Codex r3 #10).
it.each([
  PurchaseOrderStatus.DRAFT,
  PurchaseOrderStatus.PENDING_APPROVAL,
  PurchaseOrderStatus.REJECTED,
  PurchaseOrderStatus.APPROVED,
  PurchaseOrderStatus.SENT,
])('🔴 una orden %s avisa de lo que ya viene en OTRA orden, con su liga, y no se cuenta a sí misma', async status => {
  const yaPedido = montar(status)

  const aviso = await screen.findByRole('status')
  expect(aviso).toHaveTextContent('"quantity":"30","unit":"KILOGRAM","folio":"OC-12","status":"statuses.SENT"')
  expect(within(aviso).getByRole('link', { name: 'onOrder.viewOrder' })).toHaveAttribute(
    'href',
    '/venues/test/inventory/purchase-orders/otra',
  )
  expect(yaPedido.mock.calls[0].slice(0, 2)).toEqual(['venue', { rawMaterialIds: ['raw'], productIds: [], excludeOrderId: 'po' }])
})

it.each([PurchaseOrderStatus.CONFIRMED, PurchaseOrderStatus.PARTIAL, PurchaseOrderStatus.RECEIVED, PurchaseOrderStatus.CANCELLED])(
  'una orden %s ya no pregunta ni avisa (ya no se decide nada sobre ella)',
  async status => {
    const yaPedido = montar(status)

    await waitFor(() => expect(purchaseOrderService.getPurchaseOrder).toHaveBeenCalled())
    await screen.findAllByText(/Harina/)
    expect(yaPedido).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  },
)
