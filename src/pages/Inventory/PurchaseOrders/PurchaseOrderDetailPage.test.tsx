import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import PurchaseOrderDetailPage from './PurchaseOrderDetailPage'
import api from '@/api'
import {
  purchaseOrderService,
  PurchaseOrderStatus,
  PurchaseOrderItemStatus,
  Unit,
  type PurchaseOrder,
} from '@/services/purchaseOrder.service'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'venue' }, fullBasePath: '/venues/test' }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
const toast = vi.hoisted(() => vi.fn())

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key) }),
}))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnitWithQuantity: (_qty: number, unit: string) => unit }),
}))
vi.mock('./components/POActions', () => ({ POActions: ({ onSave }: { onSave: () => void }) => <button onClick={onSave}>guardar</button> }))
vi.mock('./components/InvoiceSection', () => ({ InvoiceSection: () => null }))
// Sólo se finge la hora; lo demás del módulo queda de verdad (otros componentes de la página lo usan).
vi.mock('@/utils/datetime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ formatTime: () => '10:32' }),
}))

const order: PurchaseOrder = {
  id: 'po',
  venueId: 'venue',
  supplierId: 'supplier',
  orderNumber: 'XML-test',
  status: PurchaseOrderStatus.APPROVED,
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
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  toast.mockReset()
})
function mount(value: PurchaseOrder | Error = order) {
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  const lectura = vi.spyOn(purchaseOrderService, 'getPurchaseOrder')
  if (value instanceof Error) lectura.mockRejectedValue(value)
  else lectura.mockResolvedValue({ data: value } as any)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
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

// hz:a66e7173:D14 (founder 4-dic «A») · «Recibir artículo» manda CUÁNTOS LLEGARON AHORA (nunca el total) con UN número de envío;
// si la respuesta se pierde, sólo «Repetir» lo vuelve a mandar, con el MISMO número, y el servidor no suma dos veces.
const renglon = (id: string, nombre: string, extra: Partial<PurchaseOrder['items'][number]> = {}) => ({
  ...order.items[0],
  id,
  rawMaterialId: id,
  rawMaterial: { id, name: nombre, unit: Unit.KILOGRAM },
  quantityOrdered: 10,
  ...extra,
})
const conDos = {
  ...order,
  items: [renglon('a', 'Harina', { quantityReceived: 10, receiveStatus: PurchaseOrderItemStatus.RECEIVED }), renglon('b', 'Azucar')],
} as PurchaseOrder
const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const rechazo = (status: number, code?: string, message = 'El servidor dijo que no') =>
  Object.assign(new Error(String(status)), { response: { status, data: { code, message } } })

function recibirEnDialogo(nombre: string, cuantos?: string) {
  const row = screen
    .getAllByText(nombre)
    .map(n => n.closest('tr')!)
    .find(r => within(r).queryByRole('button', { name: 'actions.receive' }))!
  fireEvent.click(within(row).getByRole('button', { name: 'actions.receive' }))
  const ventana = screen.getByRole('dialog')
  if (cuantos !== undefined) fireEvent.change(within(ventana).getByRole('textbox'), { target: { value: cuantos } })
  fireEvent.click(within(ventana).getByRole('button', { name: 'actions.save' }))
}
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'guardar' }))

it('Guardar manda lo que llegó ahora con un número de envío; no reenvía el renglón ya recibido ni usa el PUT', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio).toHaveBeenCalledWith(
    'venue',
    'po',
    [{ itemId: 'b', receivedQuantity: 10, quantityReceivedBefore: 0 }],
    expect.stringMatching(/^[0-9a-f-]{36}$/),
  )
  expect(put).not.toHaveBeenCalled()
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
})

it('con 3 de 10 ya guardados y 2 que llegan ahora, manda 2 (el delta), no 5', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount({
    ...order,
    items: [renglon('a', 'Harina', { quantityReceived: 3, receiveStatus: PurchaseOrderItemStatus.RECEIVED })],
  } as PurchaseOrder)
  await screen.findAllByText('Harina')
  recibirEnDialogo('Harina', '2')
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'a', receivedQuantity: 2, quantityReceivedBefore: 3 }])
})

it('dos capturas del mismo renglón se suman sin el ruido del flotante (0.6 + 1.1 = 1.7)', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount({ ...order, items: [renglon('a', 'Harina', { quantityOrdered: 1.7 })] } as PurchaseOrder)
  await screen.findByText('Harina')
  recibirEnDialogo('Harina', '0.6')
  recibirEnDialogo('Harina', '1.1')
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'a', receivedQuantity: 1.7, quantityReceivedBefore: 0 }])
})

it('«Deshacer» quita lo capturado y no manda nada', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount({
    ...order,
    items: [renglon('a', 'Harina', { quantityReceived: 3, receiveStatus: PurchaseOrderItemStatus.RECEIVED })],
  } as PurchaseOrder)
  await screen.findAllByText('Harina')
  expect(screen.queryByRole('button', { name: 'actions.undo' })).not.toBeInTheDocument()
  recibirEnDialogo('Harina', '2')
  fireEvent.click(screen.getByRole('button', { name: 'actions.undo' }))
  guardar()

  await new Promise(r => setTimeout(r, 20))
  expect(envio).not.toHaveBeenCalled()
  expect(put).not.toHaveBeenCalled()
})

it('una recarga de la orden NO borra lo capturado (Codex r3 #5)', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const get = vi
    .spyOn(purchaseOrderService, 'getPurchaseOrder')
    .mockResolvedValue({ data: { ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } } as any)
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '5')
  // Otro gerente recibió 4 de Harina y la orden se recarga sola (volver a la pestaña).
  get.mockResolvedValue({
    data: {
      ...order,
      items: [renglon('a', 'Harina', { quantityReceived: 4, receiveStatus: PurchaseOrderItemStatus.RECEIVED }), renglon('b', 'Azucar')],
    },
  } as any)
  await client.refetchQueries({ queryKey: ['purchase-order', 'venue', 'po'] })
  await waitFor(() => expect(screen.getAllByText('Harina')).toHaveLength(2))
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'b', receivedQuantity: 5, quantityReceivedBefore: 0 }])
})

it('«Dañado» sigue por el PUT de hoy y manda el «Ya recibidos» que se veía al marcarlo (hz:b269897f:D1)', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount()
  await screen.findByText('Harina')
  fireEvent.pointerDown(screen.getByText('Harina').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put).toHaveBeenCalledWith('venue', 'po', 'item', {
    receiveStatus: PurchaseOrderItemStatus.DAMAGED,
    quantityReceived: 0,
    quantityReceivedBefore: 0,
  })
  expect(envio).not.toHaveBeenCalled()
})

it('🔴 «ya se recargó» sólo si la recarga funcionó (Codex r3 #4)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(rechazo(409, 'RECEIVE_ORDER_CHANGED', 'La orden cambió'))
  mount(conDos)
  await screen.findByText('Azucar')
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockRejectedValue(sinRespuesta())
  recibirEnDialogo('Azucar')
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveReloadFailed')
  expect(toast.mock.calls[0][0].description).not.toContain('actions.receiveReloaded')
  // hz:b269897f:D1 · El 409 prueba que no entró nada: el envío se suelta y la captura se borra aunque la recarga falle.
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveOrderChanged')
  expect(screen.queryByRole('button', { name: 'actions.undo' })).not.toBeInTheDocument()
})

it('mientras se guarda no se puede capturar otro renglón', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockReturnValue(new Promise(() => undefined))
  mount({ ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina')
  guardar()

  await waitFor(() =>
    expect(within(screen.getByText('Azucar').closest('tr')!).getByRole('button', { name: 'actions.receive' })).toBeDisabled(),
  )
})

it('el PUT y el envío salen sin la repetición sola del cliente HTTP; el envío lleva su número en Idempotency-Key', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: { success: true } })
  await purchaseOrderService.updatePurchaseOrderItemStatus('venue', 'po', 'item', {
    receiveStatus: PurchaseOrderItemStatus.DAMAGED,
    quantityReceived: 0,
  })
  await purchaseOrderService.recibirEnvio('venue', 'po', [{ itemId: 'item', receivedQuantity: 1 }], 'llave-1')
  expect(put.mock.calls[0][2]).toEqual({ repetible: false })
  expect(post).toHaveBeenCalledWith(
    '/api/v1/dashboard/venues/venue/inventory/purchase-orders/po/receive-delivery',
    { items: [{ itemId: 'item', receivedQuantity: 1 }] },
    { headers: { 'Idempotency-Key': 'llave-1' }, repetible: false },
  )
})

it.each(['0', '-5', '0.0004', 'abc', ''])('«¿Cuántos llegaron ahora?» rechaza %j', async texto => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount()
  await screen.findByText('Harina')
  recibirEnDialogo('Harina', texto)
  expect(toast).toHaveBeenCalledWith({ variant: 'destructive', description: 'actions.receiveInvalidQuantity' })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'common:cancel' }))
  guardar()
  await new Promise(r => setTimeout(r, 20))
  expect(envio).not.toHaveBeenCalled()
})

it('más de lo que falta por recibir no se acepta', async () => {
  mount({
    ...order,
    items: [renglon('a', 'Harina', { quantityReceived: 8, receiveStatus: PurchaseOrderItemStatus.RECEIVED })],
  } as PurchaseOrder)
  await screen.findAllByText('Harina')
  fireEvent.click(screen.getByRole('button', { name: 'actions.receive' }))
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), { target: { value: '3' } })
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'actions.save' })).toBeDisabled()
})

it('«Recibir todo» manda lo que FALTA de cada renglón, no el total, y se salta los dañados guardados', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount({
    ...order,
    items: [
      renglon('a', 'Harina', { quantityReceived: 4, receiveStatus: PurchaseOrderItemStatus.RECEIVED }),
      renglon('b', 'Azucar'),
      renglon('c', 'Sal', { receiveStatus: PurchaseOrderItemStatus.DAMAGED }),
    ],
  } as PurchaseOrder)
  await screen.findByText('Azucar')
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveAll' }))
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([
    { itemId: 'a', receivedQuantity: 6, quantityReceivedBefore: 4 },
    { itemId: 'b', receivedQuantity: 10, quantityReceivedBefore: 0 },
  ])
})

it('con lo que llegó y un «Dañado» juntos, manda primero el envío y después el PUT; el panel ya no pide recalcular (Codex r4 #1 y #3)', async () => {
  const orden: string[] = []
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockImplementation(async () => (orden.push('envio'), { success: true }))
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockImplementation(async () => (orden.push('dañado'), { success: true }))
  mount({ ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina')
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
  expect(orden).toEqual(['envio', 'dañado'])
  expect(purchaseOrderService.recalculateStatus).not.toHaveBeenCalled()
})

it('🔴 una recarga que contesta 200 con otra cosa (un portal) no cuenta como «ya se recargó» (Codex r4 #5)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(rechazo(409, 'RECEIVE_ORDER_CHANGED', 'La orden cambió'))
  mount(conDos)
  await screen.findByText('Azucar')
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue('<html>portal</html>' as any)
  recibirEnDialogo('Azucar')
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveReloadFailed')
})

it('al marcar un renglón «Dañado» avisa que la reposición va en una orden nueva (hz:a66e7173:D16)', async () => {
  mount({ ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder)
  await screen.findByText('Azucar')
  expect(screen.queryByText('details.replacementHint')).toBeNull()
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  expect(screen.getByText('details.replacementHint')).toBeInTheDocument()
})

// hz:ca369b5a:D2 · Un renglón recibido a medias se pinta en dos filas; cada una lleva SU subtotal, no el del renglón entero.
it('renglón recibido a medias: cada fila lleva su subtotal, también en presentación, y el Subtotal general no cambia', async () => {
  const recibido = { receiveStatus: PurchaseOrderItemStatus.RECEIVED }
  mount({
    ...order,
    subtotal: '1400',
    items: [
      renglon('a', 'Harina', { ...recibido, quantityReceived: 5, unitPrice: '30', total: '300' }),
      renglon('b', 'Azucar', { quantityOrdered: 2, unitPrice: '50', total: '100' }),
      renglon('c', 'Huevo', {
        ...recibido,
        quantityOrdered: 4,
        quantityReceived: 1,
        unitPrice: '250',
        total: '1000',
        presentationName: 'caja',
      }),
    ],
  } as PurchaseOrder)
  const filas = (nombre: string) => screen.getAllByText(nombre).map(n => n.closest('tr')!)
  await screen.findByText('Azucar')

  const [harinaRecibida, harinaFalta] = filas('Harina')
  expect(within(harinaRecibida).getByText('$150.00')).toBeInTheDocument()
  expect(within(harinaFalta).getByText('$150.00')).toBeInTheDocument()
  expect(screen.queryByText('$300.00')).not.toBeInTheDocument()

  expect(within(filas('Azucar')[0]).getByText('$100.00')).toBeInTheDocument()

  const [huevoRecibido, huevoFalta] = filas('Huevo')
  expect(within(huevoRecibido).getByText('1 caja')).toBeInTheDocument()
  expect(within(huevoRecibido).getAllByText('$250.00')).toHaveLength(2) // precio por caja y subtotal de 1 caja
  expect(within(huevoFalta).getByText('3 caja')).toBeInTheDocument()
  expect(within(huevoFalta).getByText('$750.00')).toBeInTheDocument()
  expect(screen.queryByText('$1,000.00')).not.toBeInTheDocument()

  expect(screen.getByText('$1,400.00')).toBeInTheDocument()
})

// hz:ca369b5a:D2 · La fila de lo que falta muestra la cantidad en milésimas exactas: 10 − 9.9 es 0.1, no 0.09999999999999964.
it('renglón recibido a medias con decimales: la fila de lo que falta muestra 0.1, sin el ruido del flotante', async () => {
  mount({
    ...order,
    subtotal: '100',
    items: [
      renglon('a', 'Harina', {
        receiveStatus: PurchaseOrderItemStatus.RECEIVED,
        quantityOrdered: 10,
        quantityReceived: 9.9,
        unitPrice: '10',
        total: '100',
      }),
    ],
  } as PurchaseOrder)
  await screen.findAllByText('Harina')
  const [harinaRecibida, harinaFalta] = screen.getAllByText('Harina').map(n => n.closest('tr')!)
  expect(within(harinaRecibida).getByText('$99.00')).toBeInTheDocument()
  expect(within(harinaFalta).getByText(/^0\.1\s/)).toBeInTheDocument()
  expect(within(harinaFalta).getByText('$1.00')).toBeInTheDocument()
  expect(screen.queryByText(/0\.0999/)).not.toBeInTheDocument()
})

// hz:b269897f:D1 (dirección 1, founder 7-dic) · Cada renglón lleva el «Ya recibidos» que se veía al capturarlo. Si otra entrega lo
// movió, el SERVIDOR contesta «La orden cambió» sin escribir nada, y la pantalla conserva sólo lo capturado sobre lo que todavía se ve.
const dosEnCero = { ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder
const conHarinaEn4 = {
  ...order,
  items: [renglon('a', 'Harina', { quantityReceived: 4, receiveStatus: PurchaseOrderItemStatus.RECEIVED }), renglon('b', 'Azucar')],
} as PurchaseOrder
const ordenCambio = () => rechazo(409, 'RECEIVE_ORDER_CHANGED', 'La orden cambió. Vuelve a abrirla.')

it('🔴 el envío lleva el «Ya recibidos» de cuando se capturó, no el de una recarga posterior', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const get = vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockResolvedValue({ data: dosEnCero } as any)
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Harina')
  recibirEnDialogo('Harina', '2')
  // Otra persona recibe 4 de Harina y la orden se recarga sola: lo que se vio al capturar sigue siendo 0.
  get.mockResolvedValue({ data: conHarinaEn4 } as any)
  await client.refetchQueries({ queryKey: ['purchase-order', 'venue', 'po'] })
  // 4 guardadas + 2 capturadas: faltan 4.
  await waitFor(() => expect(screen.getByText('4 KILOGRAM')).toBeInTheDocument())
  recibirEnDialogo('Harina', '1')
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'a', receivedQuantity: 3, quantityReceivedBefore: 0 }])
})

it('🔴 «La orden cambió» con Harina movida y Azúcar igual: se borra TODA la captura, el aviso lo explica y nada se vuelve a mandar solo', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValueOnce(ordenCambio()).mockResolvedValue({ success: true })
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount(dosEnCero)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina', '2')
  recibirEnDialogo('Azucar', '3')
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({ data: conHarinaEn4 } as any)
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  const aviso = toast.mock.calls[0][0].description
  // El aviso lo dice el panel; el «Vuelve a abrirla» del SERVIDOR no sale, porque la orden ya se recargó (full-testing, 8-dic).
  expect(aviso).not.toContain('Vuelve a abrirla')
  expect(aviso).toContain('actions.receiveOrderChanged')
  expect(aviso).toContain('actions.receiveReloaded')
  expect(toast.mock.calls[0][0].duration).toBe(20_000)
  // La tabla enseña la orden al día (Harina 4) y ninguna captura queda: ni de Harina ni de Azúcar.
  await waitFor(() => expect(within(screen.getAllByText('Harina')[0].closest('tr')!).getByText('4 KILOGRAM')).toBeInTheDocument())
  expect(screen.queryByRole('button', { name: 'actions.undo' })).not.toBeInTheDocument()

  guardar()
  await new Promise(r => setTimeout(r, 20))
  expect(envio).toHaveBeenCalledTimes(1)
  expect(put).not.toHaveBeenCalled()
})

it('🔴 «Dañado» con «La orden cambió»: se descarta el cambio de ese renglón y el aviso lo nombra (Codex r4 #7)', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockRejectedValue(ordenCambio())
  mount(dosEnCero)
  await screen.findByText('Azucar')
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  // Mientras tanto otra persona recibió 2 de Azúcar.
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({
    data: { ...dosEnCero, items: [dosEnCero.items[0], { ...dosEnCero.items[1], quantityReceived: 2 }] },
  } as any)
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(put).toHaveBeenCalledWith('venue', 'po', 'b', {
    receiveStatus: PurchaseOrderItemStatus.DAMAGED,
    quantityReceived: 0,
    quantityReceivedBefore: 0,
  })
  // Lo rechazado fue sólo el «Dañado»: no se pide «vuelve a capturar lo que llegó» (Codex r7 #1).
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveItemsChanged')
  expect(toast.mock.calls[0][0].description).not.toContain('actions.receiveOrderChanged')
  await waitFor(() => expect(screen.queryByText('details.replacementHint')).not.toBeInTheDocument())
  guardar()
  await new Promise(r => setTimeout(r, 20))
  expect(put).toHaveBeenCalledTimes(1)
})

it('🔴 lo que llegó entra y el «Dañado» de otro renglón da «La orden cambió»: dice que la Harina se guardó y no pide recapturarla (Codex r7 #1)', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockRejectedValue(ordenCambio())
  mount(dosEnCero)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina', '2')
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(envio).toHaveBeenCalledTimes(1)
  expect(put).toHaveBeenCalledTimes(1)
  const aviso = toast.mock.calls[0][0].description
  expect(aviso).toContain('actions.receiveSavedItems {"items":"Harina"}')
  expect(aviso).toContain('actions.receiveItemsChanged')
  expect(aviso).not.toContain('actions.receiveOrderChanged')
})

// hz:b269897f:D1, camino D (founder 8-dic): con la respuesta perdida el panel no guarda el envío ni lo repite.
it('🔴 respuesta perdida: borra la captura, relee la orden y dice que no se supo; no queda «Repetir»', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  // El envío sí entró: la orden releída lo trae.
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({
    data: { ...conDos, items: [conDos.items[0], { ...conDos.items[1], quantityReceived: 4 }] },
  } as any)
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0]).toMatchObject({
    variant: 'destructive',
    title: 'actions.receiveUnknownTitle',
    description: 'actions.receiveUnknown',
  })
  expect(envio).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: 'actions.undo' })).not.toBeInTheDocument()
  // Recibido a medias: la fila de lo recibido enseña los 4 que entraron.
  await waitFor(() => expect(within(screen.getAllByText('Azucar')[0].closest('tr')!).getByText('4 KILOGRAM')).toBeInTheDocument())
})

it('🔴 sin respuesta y sin poder releer, el aviso pide actualizar; recapturar lleva lo que se ve y el SERVIDOR decide', async () => {
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockRejectedValueOnce(sinRespuesta())
    .mockRejectedValueOnce(rechazo(409, 'RECEIVE_ORDER_CHANGED', 'La orden cambió'))
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockRejectedValue(sinRespuesta())
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toBe('actions.receiveUnknownNoReload')
  // Recaptura sobre lo que se ve (0): si el primero entró, el SERVIDOR (que tiene 4) contesta «La orden cambió» y no suma.
  recibirEnDialogo('Azucar', '4')
  guardar()
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  expect(envio.mock.calls[1][2]).toEqual([{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }])
  expect(envio.mock.calls[1][3]).not.toBe(envio.mock.calls[0][3])
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(2))
  expect(toast.mock.calls[1][0].description).toContain('actions.receiveOrderChanged')
})

it('un 2xx que no es el del servidor (sin success:true) tampoco da por recibido', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue('<html>portal</html>' as any)
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].title).toBe('actions.receiveUnknownTitle')
})

it('un 403 del servidor no entró: la captura se queda y dice el motivo', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(rechazo(403, undefined, 'Te falta el permiso de recibir'))
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toContain('Te falta el permiso de recibir')
  expect(screen.getByRole('button', { name: 'actions.undo' })).toBeInTheDocument()
})

it('🔴 un «Dañado» cuyo PUT contesta un 200 ajeno no se da por guardado: se borra su marca y dice que no se supo (Codex r14 #6)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue('<html>portal</html>' as any)
  mount(dosEnCero)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina', '2')
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  const aviso = toast.mock.calls[0][0].description
  expect(aviso).toContain('actions.receiveSavedItems {"items":"Harina"}')
  expect(aviso).toContain('actions.receiveUnknownItem {"item":"Azucar"}')
  expect(aviso).not.toContain('actions.receiveSuccess')
  expect(screen.queryByText('details.damaged')).not.toBeInTheDocument()
})

// hz:b269897f:D1 · La marca en la pestaña de r15 («No supimos si se guardó» al recargar) se quitó con el «¿Son otras?» del SERVIDOR
// (founder 8-dic «A»): si alguien vuelve a capturar lo que ya entró, el SERVIDOR pregunta.
it('🔴 sin saber si entró lo que llegó, el «Dañado» no salió: sigue marcado y el aviso lo nombra (Codex r15 #5)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus')
  mount(dosEnCero)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina', '2')
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(put).not.toHaveBeenCalled()
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveStatusNotSent {"items":"Azucar"}')
  expect(screen.getByText('details.damaged')).toBeInTheDocument()
})

it('🔴 el envío en duda que dejó la versión anterior del panel se suelta y se avisa una vez (Codex r14 #2, r19 #2)', async () => {
  sessionStorage.setItem(
    'avoqado:recepcion-en-duda:venue:po',
    JSON.stringify({ llave: 'k1', items: [{ itemId: 'b', receivedQuantity: 2 }] }),
  )
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio')
  mount(conDos)
  await screen.findByText('Azucar')

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0]).toMatchObject({ title: 'actions.receiveUnknownTitle', description: 'actions.receiveUnknown' })
  expect(sessionStorage.getItem('avoqado:recepcion-en-duda:venue:po')).toBeNull()
  expect(envio).not.toHaveBeenCalled()
})

// hz:b269897f:D1, founder 8-dic «A»: el SERVIDOR pregunta «¿Son otras?» si la misma cantidad entró hace minutos en ese renglón.
// Datos que el SERVIDOR sí puede dar (Codex r19 #6): de 10 pedidas ya hay 4 recibidas a la vista y se capturan otras 4.
const conAzucarEn4 = (
  harina: Partial<PurchaseOrder['items'][number]> = { quantityReceived: 10, receiveStatus: PurchaseOrderItemStatus.RECEIVED },
) =>
  ({
    ...order,
    items: [
      renglon('a', 'Harina', harina),
      renglon('b', 'Azucar', { quantityReceived: 4, receiveStatus: PurchaseOrderItemStatus.RECEIVED }),
    ],
  }) as PurchaseOrder
const repetida = () =>
  Object.assign(new Error('409'), {
    response: {
      status: 409,
      data: {
        code: 'RECEIVE_LOOKS_REPEATED',
        message: '¿Son otras?',
        details: {
          repetidos: [
            { itemId: 'b', nombre: 'Azucar', cantidad: 4, unidad: 'KILOGRAM', recibidoEn: new Date().toISOString(), por: 'Ana López' },
          ],
        },
      },
    },
  })

it('🔴 «¿Son otras?»: pregunta sin borrar la captura; «Sí, llegaron otras» la manda otra vez con la confirmación', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValueOnce(repetida()).mockResolvedValueOnce({ success: true })
  mount(conAzucarEn4())
  await screen.findAllByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  // La pregunta sale de inmediato: no espera a releer la orden, aunque esa lectura no conteste (Codex r20 #2).
  const lectura = vi.mocked(purchaseOrderService.getPurchaseOrder)
  const lecturas = lectura.mock.calls.length
  lectura.mockImplementation(() => new Promise(() => {}))
  guardar()

  const ventana = await screen.findByRole('alertdialog')
  expect(lectura).toHaveBeenCalledTimes(lecturas)
  // El foco queda en la ventana, no en un botón: un Enter sostenido no quita ni manda nada (Codex r21 #2).
  expect(ventana).toHaveFocus()
  expect(within(ventana).getByText(/Ana López/)).toBeInTheDocument()
  expect(toast).not.toHaveBeenCalled()
  lectura.mockResolvedValue({ data: conAzucarEn4() } as any)
  fireEvent.click(within(ventana).getByRole('button', { name: 'actions.receiveRepeatedConfirm' }))

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  expect(envio.mock.calls[1][2]).toEqual([{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 4 }])
  expect(envio.mock.calls[1][4]).toBe(true)
  expect(envio.mock.calls[1][3]).not.toBe(envio.mock.calls[0][3])
  expect(envio.mock.calls[0]).toHaveLength(4)
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
})

it('«Volver» cierra la ventana sin tocar la captura ni mandar nada; el siguiente «Guardar» manda lo mismo y vuelve a preguntar', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(repetida())
  mount(conAzucarEn4())
  await screen.findAllByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  guardar()

  const ventana = await screen.findByRole('alertdialog')
  // Con teclado se llega a la lista antes que a los botones, para poder leerla entera (Codex r24 #2).
  expect(ventana.querySelector('[data-tour="po-receive-repeated-list"]')).toHaveAttribute('tabindex', '0')
  expect(within(ventana).getByText('actions.receiveRepeatedHint')).toBeInTheDocument()
  fireEvent.click(within(ventana).getByRole('button', { name: 'actions.receiveRepeatedBack' }))

  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(toast).not.toHaveBeenCalled()
  expect(envio).toHaveBeenCalledTimes(1)
  // Con teclado, el foco regresa a la tabla de artículos (Codex r22 #4) y NUNCA a un botón: la tecla que cerró la ventana, sostenida,
  // no activa «Deshacer» ni nada más (Codex r23 #1).
  const tabla = document.querySelector<HTMLElement>('[data-tour="po-items-table"]')!
  await waitFor(() => expect(tabla).toHaveFocus())
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' })
  fireEvent.keyUp(document.activeElement!, { key: 'Enter' })
  expect(document.activeElement).toBe(tabla)
  expect(within(tabla).getAllByRole('button', { name: 'actions.undo' }).length).toBeGreaterThan(0)
  // La captura sigue igual: otro «Guardar» manda lo mismo, sin confirmación, y la pregunta vuelve.
  guardar()
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  expect(envio.mock.calls[1][2]).toEqual(envio.mock.calls[0][2])
  expect(envio.mock.calls[1]).toHaveLength(4)
  expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
})

it('🔴 con otro renglón y un «Dañado» en la captura, «Volver» no manda ni quita nada; ENCARGADO deshace lo repetido y lo demás sale con «Guardar» (Codex r17 a r21)', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValueOnce(repetida()).mockResolvedValueOnce({ success: true })
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount({ ...conAzucarEn4({}), items: [...conAzucarEn4({}).items, renglon('c', 'Sal')] } as PurchaseOrder)
  await screen.findAllByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  recibirEnDialogo('Harina', '3')
  fireEvent.pointerDown(screen.getByText('Sal').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  const ventana = await screen.findByRole('alertdialog')
  fireEvent.click(within(ventana).getByRole('button', { name: 'actions.receiveRepeatedBack' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  // Nada salió solo: ni lo demás ni el «Dañado».
  expect(envio).toHaveBeenCalledTimes(1)
  expect(put).not.toHaveBeenCalled()

  // ENCARGADO quita él mismo lo repetido (Azucar) con «Deshacer» y guarda lo demás.
  const filaDeLoCapturado = screen
    .getAllByText('Azucar')
    .map(n => n.closest('tr')!)
    .find(r => within(r).queryByRole('button', { name: 'actions.undo' }))!
  fireEvent.click(within(filaDeLoCapturado).getByRole('button', { name: 'actions.undo' }))
  guardar()
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  expect(envio.mock.calls[1][2]).toEqual([{ itemId: 'a', receivedQuantity: 3, quantityReceivedBefore: 0 }])
  expect(envio.mock.calls[1]).toHaveLength(4)
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put.mock.calls[0][2]).toBe('c')
})
