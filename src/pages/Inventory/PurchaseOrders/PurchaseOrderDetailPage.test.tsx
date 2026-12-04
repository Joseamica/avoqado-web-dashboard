import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import PurchaseOrderDetailPage from './PurchaseOrderDetailPage'
import api from '@/api'
import { purchaseOrderService, PurchaseOrderStatus, PurchaseOrderItemStatus, Unit, type PurchaseOrder } from '@/services/purchaseOrder.service'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'venue' }, fullBasePath: '/venues/test' }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key) }),
}))
vi.mock('@/hooks/use-unit-translation', () => ({ useUnitTranslation: () => ({ formatUnitWithQuantity: (_qty: number, unit: string) => unit }) }))
vi.mock('./components/POActions', () => ({ POActions: ({ onSave }: { onSave: () => void }) => <button onClick={onSave}>guardar</button> }))
vi.mock('./components/InvoiceSection', () => ({ InvoiceSection: () => null }))

const order: PurchaseOrder = {
  id: 'po', venueId: 'venue', supplierId: 'supplier', orderNumber: 'XML-test', status: PurchaseOrderStatus.APPROVED,
  orderDate: new Date().toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), createdById: 'staff',
  subtotal: '900', total: '1044', taxRate: '0' as unknown as number, taxAmount: '144', commissionRate: 0, commission: '0',
  supplier: { name: 'Proveedor' }, items: [{ id: 'item', purchaseOrderId: 'po', rawMaterialId: 'raw', quantityOrdered: 3, quantityReceived: 0,
    unit: Unit.KILOGRAM, unitPrice: '300', total: '900', receiveStatus: PurchaseOrderItemStatus.PENDING,
    rawMaterial: { id: 'raw', name: 'Harina', unit: Unit.GRAM } }],
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); toast.mockReset() })
function mount(value = order) {
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockResolvedValue({ data: value } as any)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={['/orders/po']}><Routes><Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} /></Routes></MemoryRouter>
  </QueryClientProvider>)
}

it('shows purchase quantity in kg while inventory stores grams', async () => {
  mount()
  const row = (await screen.findByText('Harina')).closest('tr')!
  expect(within(row).getByText('3 KILOGRAM')).toBeInTheDocument()
})

it('does not claim a 0% tax rate for XML taxes whose rate is unknown', async () => {
  mount()
  await screen.findByText('Harina')
  expect(screen.queryByText('details.tax (0%)')).not.toBeInTheDocument()
  expect(screen.getByText('details.tax')).toBeInTheDocument()
})

it('the receive dialog also counts purchase units, not base inventory units', async () => {
  mount()
  await screen.findByText('Harina')
  fireEvent.click(screen.getByRole('button', { name: 'actions.receive' }))
  expect(within(screen.getByRole('dialog')).getAllByText(/KILOGRAM/).length).toBeGreaterThan(0)
  expect(within(screen.getByRole('dialog')).queryByText(/^GRAM$/)).not.toBeInTheDocument()
})

it('keeps presentation names and actual zero tax on manual orders', async () => {
  mount({ ...order, taxRate: 0, taxAmount: '0', total: '900', items: [{ ...order.items[0], presentationName: 'caja' }] })
  await screen.findByText('Harina')
  expect(screen.getByText('3 caja')).toBeInTheDocument()
  expect(screen.getByText('details.tax (0%)')).toBeInTheDocument()
})

// hz:a66e7173:D14 · «Guardar» la recepción manda sólo los renglones que el usuario cambió, cada uno con lo que el panel pintó al
// abrir (cantidad y estado), para que el servidor no pise lo que otro recibió mientras tanto.
const renglon = (id: string, nombre: string, extra: Partial<PurchaseOrder['items'][number]> = {}) => ({
  ...order.items[0], id, rawMaterialId: id, rawMaterial: { id, name: nombre, unit: Unit.KILOGRAM }, quantityOrdered: 10, ...extra,
})
const conDos = {
  ...order,
  items: [
    renglon('a', 'Harina', { quantityReceived: 10, receiveStatus: PurchaseOrderItemStatus.RECEIVED }),
    renglon('b', 'Azucar'),
  ],
} as PurchaseOrder

function recibirEnDialogo(nombre: string) {
  const row = screen.getByText(nombre).closest('tr')!
  fireEvent.click(within(row).getByRole('button', { name: 'actions.receive' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'actions.save' }))
}

it('Guardar manda sólo el renglón que cambió, con lo que vio al abrir; no reenvía el que ya estaba recibido', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put).toHaveBeenCalledWith('venue', 'po', 'b', {
    receiveStatus: PurchaseOrderItemStatus.RECEIVED,
    quantityReceived: 10,
    quantityReceivedVisto: 0,
    receiveStatusVisto: PurchaseOrderItemStatus.PENDING,
  })
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
})

it('«Deshacer» regresa a lo guardado: no deja en pantalla un 0 que «Guardar» no haría, y no manda nada', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount({ ...order, items: [renglon('a', 'Harina', { quantityReceived: 3, receiveStatus: PurchaseOrderItemStatus.RECEIVED })] } as PurchaseOrder)
  await screen.findAllByText('Harina')
  // Lo guardado (3 de 10) no se deshace desde aquí, como los demás renglones ya recibidos.
  expect(screen.queryByRole('button', { name: 'actions.undo' })).not.toBeInTheDocument()
  // Captura 2 más (borrador 5) y se arrepiente: vuelve a 3.
  fireEvent.click(screen.getByRole('button', { name: 'actions.receive' }))
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('spinbutton'), { target: { value: '2' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'actions.save' }))
  fireEvent.click(screen.getByRole('button', { name: 'actions.undo' }))
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
  expect(put).not.toHaveBeenCalled()
})

it('un renglón intacto «Recibido 0.000» no viaja aunque se lea como pendiente', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount({
    ...order,
    items: [renglon('a', 'Harina', { quantityReceived: 0, receiveStatus: PurchaseOrderItemStatus.RECEIVED }), renglon('b', 'Azucar')],
  } as PurchaseOrder)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put.mock.calls[0][2]).toBe('b')
})

it('la orden se recarga con la ventana «Recibir» abierta: manda lo que se veía al ABRIR la ventana', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const get = vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockResolvedValue({ data: conDos } as any)
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/orders/po']}><Routes><Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} /></Routes></MemoryRouter>
  </QueryClientProvider>)
  await screen.findByText('Azucar')
  fireEvent.click(within(screen.getByText('Azucar').closest('tr')!).getByRole('button', { name: 'actions.receive' }))
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('spinbutton'), { target: { value: '5' } })
  // Mientras escribe, otro recibió 7 de Azúcar y la orden se recarga sola (volver a la pestaña).
  get.mockResolvedValue({
    data: { ...conDos, items: [conDos.items[0], { ...conDos.items[1], quantityReceived: 7, receiveStatus: PurchaseOrderItemStatus.RECEIVED }] },
  } as any)
  await client.refetchQueries({ queryKey: ['purchase-order', 'venue', 'po'] })
  await waitFor(() => expect(screen.getAllByText('Azucar')).toHaveLength(2)) // ya pinta 7 recibidas + 3 por recibir
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'actions.save' }))
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put.mock.calls[0][3]).toMatchObject({ quantityReceived: 5, quantityReceivedVisto: 0, receiveStatusVisto: PurchaseOrderItemStatus.PENDING })
})

it('«Dañado» manda también el estado visto', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  mount()
  await screen.findByText('Harina')
  fireEvent.pointerDown(screen.getByText('Harina').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put).toHaveBeenCalledWith('venue', 'po', 'item', {
    receiveStatus: PurchaseOrderItemStatus.DAMAGED,
    quantityReceived: 0,
    quantityReceivedVisto: 0,
    receiveStatusVisto: PurchaseOrderItemStatus.PENDING,
  })
})

it('si otro recibió un renglón mientras tanto: dice por renglón qué se guardó y qué no, y recarga la orden', async () => {
  const cambio = Object.assign(new Error('409'), {
    response: { status: 409, data: { code: 'PURCHASE_ORDER_ITEM_CHANGED', message: 'Alguien recibió esta orden…' } },
  })
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockImplementation(async (_v, _p, itemId) => {
    if (itemId === 'a') throw cambio
    return { success: true }
  })
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  mount({ ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina')
  recibirEnDialogo('Azucar')
  const cargas = vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length
  let cargasAlAvisar = 0
  toast.mockImplementation(() => { cargasAlAvisar = vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length })
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(cargasAlAvisar).toBeGreaterThan(cargas) // el aviso sale con la orden ya recargada (Codex r2 #4)
  const aviso = toast.mock.calls[0][0]
  expect(aviso.variant).toBe('destructive')
  expect(aviso.description).toContain('actions.receiveSavedItems {"items":"Azucar"}')
  expect(aviso.description).toContain('actions.receiveChangedItem {"item":"Harina"}')
  await waitFor(() => expect(vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length).toBeGreaterThan(cargas))
})

it('mientras se guarda no se puede capturar otro renglón (la recarga del final se lo llevaría)', async () => {
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockReturnValue(new Promise(() => undefined))
  mount({ ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina')
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(within(screen.getByText('Azucar').closest('tr')!).getByRole('button', { name: 'actions.receive' })).toBeDisabled())
})

it('el PUT de la recepción sale sin la repetición sola del cliente HTTP', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
  await purchaseOrderService.updatePurchaseOrderItemStatus('venue', 'po', 'item', { receiveStatus: PurchaseOrderItemStatus.RECEIVED, quantityReceived: 1 })
  expect(put.mock.calls[0][2]).toEqual({ repetible: false })
})

it('sin respuesta del servidor no dice «no se guardó»: dice que no se supo y recarga', async () => {
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
  mount()
  await screen.findByText('Harina')
  recibirEnDialogo('Harina')
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toBe('actions.receiveUnknownItem {"item":"Harina"}')
})

it('«Recibir» con 0 o negativo no se acepta (sumado a lo guardado lo dejaría en 0)', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount({ ...order, items: [renglon('a', 'Harina', { quantityReceived: 5, receiveStatus: PurchaseOrderItemStatus.RECEIVED })] } as PurchaseOrder)
  await screen.findAllByText('Harina')
  fireEvent.click(screen.getByRole('button', { name: 'actions.receive' }))
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('spinbutton'), { target: { value: '-5' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'actions.save' }))
  expect(toast).toHaveBeenCalledWith({ variant: 'destructive', description: 'actions.receiveNoQuantity' })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common:cancel' }))
  fireEvent.click(screen.getByRole('button', { name: 'guardar' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
  expect(put).not.toHaveBeenCalled()
})
