import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// hz:b269897f:D8 · «Editar tarifas» de una orden por renglón sólo toca la comisión: el IVA sale de cada renglón y no se manda `taxRate`.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return { ...real, purchaseOrderService: { ...real.purchaseOrderService, updatePurchaseOrderFees: vi.fn() } }
})

import { purchaseOrderService, type PurchaseOrder } from '@/services/purchaseOrder.service'
import { EditPurchaseOrderFees } from '../EditPurchaseOrderFees'

const orden = (extra: Partial<PurchaseOrder> = {}) =>
  ({
    id: 'po1',
    status: 'DRAFT',
    taxRate: 0.08,
    commissionRate: 0.05,
    updatedAt: '2026-12-08T10:00:00.000Z',
    items: [],
    ...extra,
  }) as unknown as PurchaseOrder

function abrir(po: PurchaseOrder) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EditPurchaseOrderFees venueId="ven1" order={po} operationId="op1" onClose={() => {}} />
    </QueryClientProvider>,
  )
}

describe('Editar tarifas · orden por renglón', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mockResolvedValue({ data: {} } as never)
  })

  it('una orden por renglón sólo enseña la comisión y no manda taxRate', async () => {
    abrir(orden({ ivaPorRenglon: true }))
    expect(screen.queryByLabelText('actions.taxRate')).not.toBeInTheDocument()
    expect(screen.getByLabelText('actions.commissionRate')).toHaveValue('5')
    expect(screen.getByText('actions.editCommissionTitle')).toBeInTheDocument()
    expect(screen.getByText('actions.editCommissionDescription')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('actions.commissionRate'), { target: { value: '7.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrderFees).toHaveBeenCalledTimes(1))
    const cuerpo = vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mock.calls[0][2]
    expect(cuerpo).toMatchObject({ version: '2026-12-08T10:00:00.000Z', commissionRate: 0.075 })
    expect(cuerpo).not.toHaveProperty('taxRate')
  })

  it('una orden en cabecera sigue igual: impuesto y comisión, y manda las dos', async () => {
    abrir(orden({ taxRate: 0.16 }))
    expect(screen.getByLabelText('actions.taxRate')).toHaveValue('16')
    expect(screen.getByText('actions.editFeesTitle')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrderFees).toHaveBeenCalledTimes(1))
    expect(vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mock.calls[0][2]).toMatchObject({ taxRate: 0.16, commissionRate: 0.05 })
  })
})
