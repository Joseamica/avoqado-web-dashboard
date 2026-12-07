import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// D43 (hz:77bc0e80:D43, Codex r1 #3, #4 y #7): el impuesto que se ve es el que se guarda, y una recarga no borra lo escrito.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'ven1', name: 'Tienda' } }) }))
vi.mock('@/services/supplier.service', () => ({ supplierService: { getSuppliers: vi.fn() } }))
vi.mock('@/services/inventory.service', () => ({ rawMaterialsApi: { getAll: vi.fn() } }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return {
    ...real,
    purchaseOrderService: { ...real.purchaseOrderService, updatePurchaseOrder: vi.fn(), updatePurchaseOrderFees: vi.fn() },
  }
})

import { rawMaterialsApi } from '@/services/inventory.service'
import { getProducts } from '@/services/menu.service'
import { purchaseOrderService } from '@/services/purchaseOrder.service'
import { supplierService } from '@/services/supplier.service'
import { PurchaseOrderWizard } from '../PurchaseOrderWizard'

const orden = (extra: object = {}) => ({
  id: 'po1',
  status: 'DRAFT',
  supplierId: 'sup1',
  orderDate: '2026-12-07T12:00:00.000Z',
  taxRate: 0.16,
  notes: '',
  items: [{ rawMaterialId: 'rm1', quantityOrdered: '2', unitPrice: '100', unit: 'KILOGRAM' }],
  ...extra,
})

function abrir(po: ReturnType<typeof orden>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const ui = (p: ReturnType<typeof orden>) => (
    <QueryClientProvider client={client}>
      <PurchaseOrderWizard open mode="edit" purchaseOrder={p} onClose={() => {}} />
    </QueryClientProvider>
  )
  const r = render(ui(po))
  return { rerender: (p: ReturnType<typeof orden>) => r.rerender(ui(p)) }
}

describe('Orden de compra: impuesto', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(supplierService.getSuppliers).mockResolvedValue({ data: [] } as never)
    vi.mocked(rawMaterialsApi.getAll).mockResolvedValue({ data: { data: [] } } as never)
    vi.mocked(getProducts).mockResolvedValue([])
    vi.mocked(purchaseOrderService.updatePurchaseOrder).mockResolvedValue({ data: {} } as never)
    vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mockResolvedValue({ data: {} } as never)
  })

  it('🔴 un impuesto que no se pudo leer no se guarda: «Guardar» se apaga y cerrar regresa al de antes', async () => {
    const user = userEvent.setup()
    abrir(orden())
    await user.click(await screen.findByRole('button', { name: 'IVA (16%)' }))
    const campo = within(screen.getAllByRole('dialog').at(-1)!).getByPlaceholderText('0.00')
    await user.clear(campo)
    await user.type(campo, '16.1234')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'IVA (16%)' })).toBeInTheDocument()
  })

  it('🔴 al editar, el impuesto cambiado se guarda (antes el SERVIDOR lo ignoraba) y antes que los renglones', async () => {
    const user = userEvent.setup()
    abrir(orden())
    await user.click(await screen.findByRole('button', { name: 'IVA (16%)' }))
    const campo = within(screen.getAllByRole('dialog').at(-1)!).getByPlaceholderText('0.00')
    await user.clear(campo)
    await user.type(campo, '8')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalled())
    expect(purchaseOrderService.updatePurchaseOrderFees).toHaveBeenCalledWith('ven1', 'po1', { taxRate: 0.08 })
    expect(vi.mocked(purchaseOrderService.updatePurchaseOrderFees).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(purchaseOrderService.updatePurchaseOrder).mock.invocationCallOrder[0],
    )
  })

  it('sin cambiar el impuesto, editar no toca la ruta del impuesto (regresión)', async () => {
    const user = userEvent.setup()
    abrir(orden())
    await screen.findByRole('button', { name: 'IVA (16%)' })
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(purchaseOrderService.updatePurchaseOrder).toHaveBeenCalled())
    expect(purchaseOrderService.updatePurchaseOrderFees).not.toHaveBeenCalled()
  })

  it('con la orden ya en camino, cambiar el impuesto se detiene con aviso y no guarda a medias', async () => {
    const user = userEvent.setup()
    abrir(orden({ status: 'REJECTED' }))
    await user.click(await screen.findByRole('button', { name: 'IVA (16%)' }))
    const campo = within(screen.getAllByRole('dialog').at(-1)!).getByPlaceholderText('0.00')
    await user.clear(campo)
    await user.type(campo, '8')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await user.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'validation.taxNotEditable' })))
    expect(purchaseOrderService.updatePurchaseOrderFees).not.toHaveBeenCalled()
    expect(purchaseOrderService.updatePurchaseOrder).not.toHaveBeenCalled()
  })

  it('🔴 una recarga de la MISMA orden no borra lo que se está escribiendo', async () => {
    const user = userEvent.setup()
    const { rerender } = abrir(orden())
    const cantidad = (await screen.findAllByPlaceholderText('0'))[0] as HTMLInputElement
    await user.clear(cantidad)
    await user.type(cantidad, '5')
    rerender(orden()) // la consulta de la orden trae un objeto nuevo con los mismos datos
    expect(((await screen.findAllByPlaceholderText('0'))[0] as HTMLInputElement).value).toBe('5')
  })
})
