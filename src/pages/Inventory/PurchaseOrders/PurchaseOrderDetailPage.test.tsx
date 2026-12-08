import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { firstName: 'Ana' } }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: vi.fn(), clearCustomSegment: vi.fn() }) }))
const toast = vi.hoisted(() => vi.fn())

// `src/test/setup.ts` deja `localStorage` como vi.fn() vacíos (y `mockReset` los limpia): aquí se les da un almacén real, porque
// la recepción en duda vive ahí (hz:b269897f:D1, Codex r11 #2).
const almacen = new Map<string, string>()
beforeEach(() => {
  almacen.clear()
  vi.mocked(localStorage.getItem).mockImplementation((k: string) => almacen.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k: string, v: string) => void almacen.set(k, String(v)))
  vi.mocked(localStorage.removeItem).mockImplementation((k: string) => void almacen.delete(k))
  vi.mocked(localStorage.clear).mockImplementation(() => almacen.clear())
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => (values ? `${key} ${JSON.stringify(values)}` : key) }),
}))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnitWithQuantity: (_qty: number, unit: string) => unit }),
}))
vi.mock('./components/POActions', () => ({ POActions: ({ onSave }: { onSave: () => void }) => <button onClick={onSave}>guardar</button> }))
vi.mock('./components/InvoiceSection', () => ({ InvoiceSection: () => null }))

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
  // También el envío de una prueba que quedó viajando (su promesa nunca terminó): si no, la siguiente vería «Guardando…».
  localStorage.clear()
})
function mount(value = order) {
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockResolvedValue({ data: value } as any)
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

it('🔴 respuesta perdida: «No se supo si se guardó» con un solo botón que repite EL MISMO envío con EL MISMO número', async () => {
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockRejectedValueOnce(sinRespuesta())
    .mockResolvedValueOnce({ success: true })
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  guardar()

  const aviso = await screen.findByText('actions.receiveUnknownBanner')
  expect(within(aviso.closest('[role="alert"]')!).getAllByRole('button')).toHaveLength(1)
  // Mientras está en duda no se captura ni se guarda otra cosa en esta orden.
  expect(screen.getByRole('button', { name: 'actions.receive' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveRepeat' }))

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  expect(envio.mock.calls[1]).toEqual(envio.mock.calls[0])
  await waitFor(() => expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument())
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
})

it('mientras el primer envío viaja no sale «No se supo si se guardó»: el rojo sólo con duda de verdad (QA con red lenta)', async () => {
  let entra!: (valor: unknown) => void
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockImplementationOnce(() => new Promise(resolver => (entra = resolver)) as any)
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
  entra({ success: true })
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
})

it('un 2xx que no es el del servidor (sin success:true) también queda en duda', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue('<html>portal</html>' as any)
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()
  expect(await screen.findByText('actions.receiveUnknownBanner')).toBeInTheDocument()
})

it('la duda sobrevive a salir de la orden y volver', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()
  await screen.findByText('actions.receiveUnknownBanner')
  cleanup()
  mount(conDos)
  expect(await screen.findByText('actions.receiveUnknownBanner')).toBeInTheDocument()
})

it('tras la duda, un 401/403 sigue en duda y dice qué contestó el servidor (Codex r10 #6); un 400 dice el texto del servidor y suelta el número', async () => {
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockRejectedValueOnce(sinRespuesta())
    .mockRejectedValueOnce(rechazo(403, undefined, 'Te falta el permiso de recibir'))
    .mockRejectedValueOnce(rechazo(400, undefined, 'Excede lo pedido'))
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()
  await screen.findByText('actions.receiveUnknownBanner')
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.getByRole('button', { name: 'actions.receiveRepeat' })).not.toBeDisabled())
  // El recuadro se queda y ahora dice qué contestó (Codex r12 #6: el motivo se guarda con el envío).
  expect(screen.getByText('actions.receiveKeptWithReason {"reason":"Te falta el permiso de recibir"}')).toBeInTheDocument()
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('Te falta el permiso de recibir') }))
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveRepeat' }))

  await waitFor(() => expect(screen.queryByRole('button', { name: 'actions.receiveRepeat' })).not.toBeInTheDocument())
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(2))
  expect(toast.mock.calls[1][0].description).toContain('Excede lo pedido')
})

it('409 del número ya usado: suelta, recarga y muestra el texto del servidor', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(
    rechazo(409, 'RECEIVE_KEY_REUSED', 'Ese número ya se usó con otros datos'),
  )
  mount(conDos)
  await screen.findByText('Azucar')
  const cargas = vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length
  recibirEnDialogo('Azucar')
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length).toBeGreaterThan(cargas)
  expect(toast.mock.calls[0][0].description).toContain('Ese número ya se usó con otros datos')
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveReloaded')
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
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
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
  expect(localStorage.getItem('avoqado:recepcion-en-duda:venue:po')).toBeNull()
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

it('🔴 la duda se guarda en el navegador, no en la memoria ni en la pestaña: sobrevive a recargar, a «Iniciar sesión» y a cerrar la pestaña (Codex r4 #2, r11 #2)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  guardar()
  await screen.findByText('actions.receiveUnknownBanner')
  const guardado = JSON.parse(localStorage.getItem('avoqado:recepcion-en-duda:venue:po')!)
  expect(guardado.items).toEqual([{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }])
  expect(typeof guardado.llave).toBe('string')
  // Con quién lo capturó, para otra persona del mismo navegador; y no en la pestaña (se perdía al cerrarla).
  expect(guardado.quien).toBe('Ana')
  expect(screen.getByText('actions.receiveCapturedBy {"name":"Ana"}')).toBeInTheDocument()
  expect(sessionStorage.getItem('avoqado:recepcion-en-duda:venue:po')).toBeNull()
})

it('🔴 en duda, la tabla pinta sólo lo guardado: si el envío sí entró no se cuenta dos veces (Codex r4 #6)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  // El envío sí entró: la orden recargada ya trae las 4.
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({
    data: {
      ...conDos,
      items: [conDos.items[0], { ...conDos.items[1], quantityReceived: 4, receiveStatus: PurchaseOrderItemStatus.RECEIVED }],
    },
  } as any)
  guardar()
  await screen.findByText('actions.receiveUnknownBanner')

  await waitFor(() => expect(screen.getByText('6 KILOGRAM')).toBeInTheDocument())
  expect(screen.getByText('4 KILOGRAM')).toBeInTheDocument()
  expect(screen.queryByText('8 KILOGRAM')).not.toBeInTheDocument()
})

it('🔴 en duda, «Repetir» no espera a la recarga: sin red la recarga se queda en pausa (Codex r4 #5)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockImplementation(() => new Promise(() => {}))
  recibirEnDialogo('Azucar', '4')
  guardar()

  await screen.findByText('actions.receiveUnknownBanner')
  await waitFor(() => expect(screen.getByRole('button', { name: 'actions.receiveRepeat' })).not.toBeDisabled())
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

it('🔴 con el envío en duda, el «Dañado» no sale: se queda capturado y «Repetir» no espera a nadie (Codex r5 #4 y #6)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  mount({ ...order, items: [renglon('a', 'Harina'), renglon('b', 'Azucar')] } as PurchaseOrder)
  await screen.findByText('Azucar')
  recibirEnDialogo('Harina')
  fireEvent.pointerDown(screen.getByText('Azucar').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await screen.findByText('actions.receiveUnknownBanner')
  await waitFor(() => expect(screen.getByRole('button', { name: 'actions.receiveRepeat' })).not.toBeDisabled())
  expect(put).not.toHaveBeenCalled()
})

it('🔴 una recarga que trae otra cosa (un portal con 200) no borra la orden ni el «Repetir» (Codex r5 #5)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue('<html>portal</html>' as any)
  recibirEnDialogo('Azucar', '4')
  guardar()

  await screen.findByText('actions.receiveUnknownBanner')
  await waitFor(() => expect(vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length).toBeGreaterThan(1))
  expect(screen.getByText('Azucar')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'actions.receiveRepeat' })).toBeInTheDocument()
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
const CLAVE_DUDA = 'avoqado:recepcion-en-duda:venue:po'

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
  expect(aviso).toContain('La orden cambió. Vuelve a abrirla.')
  expect(aviso).toContain('actions.receiveOrderChanged')
  expect(aviso).toContain('actions.receiveReloaded')
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
  expect(localStorage.getItem(CLAVE_DUDA)).toBeNull()
  // La tabla enseña la orden al día (Harina 4) y ninguna captura queda: ni de Harina ni de Azúcar.
  await waitFor(() => expect(within(screen.getAllByText('Harina')[0].closest('tr')!).getByText('4 KILOGRAM')).toBeInTheDocument())
  expect(screen.queryByRole('button', { name: 'actions.undo' })).not.toBeInTheDocument()

  guardar()
  await new Promise(r => setTimeout(r, 20))
  expect(envio).toHaveBeenCalledTimes(1)
  expect(put).not.toHaveBeenCalled()
})

it('🔴 «Repetir» tras recargar la pestaña con «La orden cambió»: se suelta el envío y no queda captura (Codex r4 #3)', async () => {
  localStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({
      llave: 'k-1',
      items: [
        { itemId: 'a', receivedQuantity: 2, quantityReceivedBefore: 0 },
        { itemId: 'b', receivedQuantity: 3, quantityReceivedBefore: 0 },
      ],
    }),
  )
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValueOnce(ordenCambio()).mockResolvedValue({ success: true })
  mount(conHarinaEn4)
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][3]).toBe('k-1')
  expect(toast.mock.calls[0][0].description).toContain('actions.receiveOrderChanged')
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
  expect(localStorage.getItem(CLAVE_DUDA)).toBeNull()

  guardar()
  await new Promise(r => setTimeout(r, 20))
  expect(envio).toHaveBeenCalledTimes(1)
})

it('🔴 salir a la lista mientras «La orden cambió» se resuelve: al volver no queda «Repetir» ni envío guardado (Codex r6 #1)', async () => {
  let contesta!: (e: unknown) => void
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockImplementationOnce(() => new Promise((_, rechazar) => (contesta = rechazar)) as any)
  mount(dosEnCero)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '3')
  guardar()
  await waitFor(() => expect(localStorage.getItem(CLAVE_DUDA)).not.toBeNull())
  cleanup()
  contesta(ordenCambio())
  await waitFor(() => expect(localStorage.getItem(CLAVE_DUDA)).toBeNull())
  mount(dosEnCero)
  await screen.findByText('Azucar')
  expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'actions.receiveRepeat' })).not.toBeInTheDocument()
})

it('🔴 si el navegador no deja guardar el envío, no se manda: avisa y la captura se queda para intentarlo otra vez (Codex r6 #2)', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount(dosEnCero)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '3')
  let lleno = true
  vi.mocked(localStorage.setItem).mockImplementation((k: string, v: string) => {
    if (lleno) throw new Error('QuotaExceededError')
    almacen.set(k, String(v))
  })
  guardar()

  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toBe('actions.receiveCannotStore')
  expect(envio).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'actions.undo' })).toBeInTheDocument()

  lleno = false
  guardar()
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'b', receivedQuantity: 3, quantityReceivedBefore: 0 }])
})

it('un envío en duda de la versión anterior (sin «Ya recibidos») se repite tal cual', async () => {
  localStorage.setItem(CLAVE_DUDA, JSON.stringify({ llave: 'k-viejo', items: [{ itemId: 'b', receivedQuantity: 4 }] }))
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount(conDos)
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0]).toStrictEqual(['venue', 'po', [{ itemId: 'b', receivedQuantity: 4 }], 'k-viejo'])
  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveSuccess' }))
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

it('🔴 otra visita a la orden mientras K1 viaja no ofrece «Repetir»; la respuesta vieja de K1 no borra el K2 que se guardó después (Codex r5 #2, r7 #2 y #9)', async () => {
  let terminaK1!: (valor: unknown) => void
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockImplementationOnce(() => new Promise(resolver => (terminaK1 = resolver)) as any) // K1, todavía viaja
    .mockResolvedValue({ success: true })
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  guardar()
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))

  // ALMACÉN vuelve a la lista y abre la misma orden: K1 sigue viajando, así que NO hay «Repetir» (sería una segunda copia de K1).
  cleanup()
  mount(conDos)
  await screen.findByText('Azucar')
  expect(screen.queryByRole('button', { name: 'actions.receiveRepeat' })).not.toBeInTheDocument()
  // Esta visita no deja capturar mientras K1 viaja (regla 3); el K2 lo guarda otra pestaña del navegador y pierde su respuesta.
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).toBeDisabled()
  const k2 = 'k-2-otra-pestana'
  const guardadoK2 = JSON.stringify({ llave: k2, items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] })
  localStorage.setItem(CLAVE_DUDA, guardadoK2)
  window.dispatchEvent(new StorageEvent('storage', { key: CLAVE_DUDA, newValue: guardadoK2 }))
  expect(await screen.findByText('actions.receiveUnknownBanner')).toBeInTheDocument()

  // Termina la petición original de K1: no toca el envío guardado, que ya es K2.
  terminaK1({ success: true })
  await new Promise(r => setTimeout(r, 20))
  expect(JSON.parse(localStorage.getItem(CLAVE_DUDA)!).llave).toBe(k2)
  await waitFor(() => expect(screen.getByRole('button', { name: 'actions.receiveRepeat' })).not.toBeDisabled())
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  expect(envio.mock.calls[1][3]).toBe(k2)
})

// Codex r8 #2 y r9 #1: «Repetir» también viaja. Otra visita a la orden mientras la repetición viaja no ofrece otro «Repetir» NI deja
// capturar: dice «Guardando…» hasta que termine, y luego se repinta sola.
it('🔴 otra visita a la orden mientras «Repetir» viaja no repite ni captura hasta que termine (Codex r8 #2, r9 #1)', async () => {
  localStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({ llave: 'k-repite', items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] }),
  )
  let termina!: (valor: unknown) => void
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockImplementationOnce(() => new Promise(resolver => (termina = resolver)) as any)
  mount(conDos)
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))

  cleanup()
  mount(conDos)
  await screen.findByText('Azucar')
  expect(screen.queryByRole('button', { name: 'actions.receiveRepeat' })).not.toBeInTheDocument()
  expect(screen.getByText('actions.receiveStillSaving')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).toBeDisabled()
  termina({ success: true })
  await waitFor(() => expect(localStorage.getItem(CLAVE_DUDA)).toBeNull())
  await waitFor(() => expect(screen.queryByText('actions.receiveStillSaving')).not.toBeInTheDocument())
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).not.toBeDisabled()
})

it('🔴 tras «La orden cambió» en la otra visita, ésta sigue sin capturar hasta tener la orden recargada (Codex r10 #4)', async () => {
  localStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({ llave: 'k-cambio', items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] }),
  )
  let falla!: (error: unknown) => void
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockImplementationOnce(() => new Promise((_, rechazar) => (falla = rechazar)) as any)
  mount(conDos)
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(falla).toBeDefined())

  cleanup()
  mount(conDos)
  expect(await screen.findByText('actions.receiveStillSaving')).toBeInTheDocument()
  // Toda recarga (la de esta visita y la de la que se desmontó) espera hasta que la prueba la suelte.
  const recargas: ((valor: unknown) => void)[] = []
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockImplementation(() => new Promise(resolver => recargas.push(resolver)) as any)
  falla(ordenCambio())
  await waitFor(() => expect(localStorage.getItem(CLAVE_DUDA)).toBeNull())
  await waitFor(() => expect(recargas.length).toBeGreaterThan(0))
  // Ya no se está guardando: se está leyendo cómo quedó (Codex r11 #3).
  expect(await screen.findByText('actions.receiveReloading')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).toBeDisabled()

  recargas.forEach(soltar => soltar({ data: conDos }))
  await waitFor(() => expect(screen.queryByText('actions.receiveReloading')).not.toBeInTheDocument())
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).not.toBeDisabled()
})

it('🔴 otra pestaña deja un envío en duda: ésta enseña «Repetir» con quién lo capturó y ya no deja capturar las mismas cajas (Codex r11 #2)', async () => {
  mount(conDos)
  const todo = await screen.findByRole('button', { name: 'actions.receiveAll' })
  expect(todo).not.toBeDisabled()

  const envio = JSON.stringify({
    llave: 'k-otra-pestana',
    quien: 'Beto',
    items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }],
  })
  localStorage.setItem(CLAVE_DUDA, envio)
  window.dispatchEvent(new StorageEvent('storage', { key: CLAVE_DUDA, newValue: envio }))

  expect(await screen.findByRole('button', { name: 'actions.receiveRepeat' })).toBeInTheDocument()
  expect(screen.getByText('actions.receiveCapturedBy {"name":"Beto"}')).toBeInTheDocument()
  expect(todo).toBeDisabled()
})

it('🔴 otra pestaña resolvió el envío: no se captura hasta leer la orden; si la lectura falla lo dice y deja reintentar (Codex r11 #3)', async () => {
  mount(conDos)
  const todo = await screen.findByRole('button', { name: 'actions.receiveAll' })
  expect(todo).not.toBeDisabled()

  vi.mocked(purchaseOrderService.getPurchaseOrder).mockRejectedValueOnce(sinRespuesta())
  window.dispatchEvent(new StorageEvent('storage', { key: CLAVE_DUDA, newValue: null }))

  expect(await screen.findByText('actions.receiveReloadFailedBanner')).toBeInTheDocument()
  expect(todo).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveReloadRetry' }))
  await waitFor(() => expect(screen.queryByText('actions.receiveReloadFailedBanner')).not.toBeInTheDocument())
  expect(screen.queryByText('actions.receiveReloading')).not.toBeInTheDocument()
  expect(todo).not.toBeDisabled()
})

it('🔴 si la repetición de la otra visita vuelve a quedar en duda, esta visita enseña «Repetir» sola (Codex r9 #1)', async () => {
  localStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({ llave: 'k-otra-vez', items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] }),
  )
  let falla!: (error: unknown) => void
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockImplementationOnce(() => new Promise((_, rechazar) => (falla = rechazar)) as any)
  mount(conDos)
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(falla).toBeDefined())

  cleanup()
  mount(conDos)
  expect(await screen.findByText('actions.receiveStillSaving')).toBeInTheDocument()
  falla(new Error('Network Error'))
  expect(await screen.findByRole('button', { name: 'actions.receiveRepeat' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).toBeDisabled()
})

it('🔴 «Repetir» que quedó pintado cuando otra visita ya resolvió el envío: no manda nada ni dice «recibido» (Codex r7 #2)', async () => {
  localStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({ llave: 'k-pintado', items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] }),
  )
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount(conDos)
  const repetir = await screen.findByRole('button', { name: 'actions.receiveRepeat' })
  // La otra visita a la orden recibió «La orden cambió» y soltó el envío; esta pantalla no se volvió a pintar.
  localStorage.removeItem(CLAVE_DUDA)
  fireEvent.click(repetir)

  await waitFor(() => expect(toast).toHaveBeenCalledWith({ description: 'actions.receiveNothingPending' }))
  expect(envio).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalledWith({ description: 'actions.receiveSuccess' })
  await waitFor(() => expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument())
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
  expect(localStorage.getItem(CLAVE_DUDA)).toBeNull()
})

it('🔴 un envío en duda que la versión anterior guardó en la pestaña no se pierde al recargar: se muda al navegador (Codex r12 #1)', async () => {
  sessionStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({ llave: 'k-pestana', items: [{ itemId: 'b', receivedQuantity: 2, quantityReceivedBefore: 0 }] }),
  )
  mount(conDos)
  expect(await screen.findByRole('button', { name: 'actions.receiveRepeat' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'actions.receiveAll' })).toBeDisabled()
  expect(JSON.parse(localStorage.getItem(CLAVE_DUDA)!).llave).toBe('k-pestana')
  expect(sessionStorage.getItem(CLAVE_DUDA)).toBeNull()
})

it('🔴 «Repetir» el envío de otra pestaña no borra lo que esta pestaña capturó y no ha guardado (Codex r12 #2)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '3')
  expect(screen.getByRole('button', { name: 'actions.undo' })).toBeInTheDocument()

  const envio = JSON.stringify({
    llave: 'k-de-a',
    pestana: 'otra-pestana',
    quien: 'Ana',
    items: [{ itemId: 'b', receivedQuantity: 2, quantityReceivedBefore: 0 }],
  })
  localStorage.setItem(CLAVE_DUDA, envio)
  window.dispatchEvent(new StorageEvent('storage', { key: CLAVE_DUDA, newValue: envio }))
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))

  await waitFor(() => expect(localStorage.getItem(CLAVE_DUDA)).toBeNull())
  await waitFor(() => expect(screen.queryByText('actions.receiveReloading')).not.toBeInTheDocument())
  // Las 3 de esta pestaña son otra entrega: siguen capturadas.
  expect(screen.getByRole('button', { name: 'actions.undo' })).toBeInTheDocument()
})

it('🔴 con «¿Cuántos llegaron ahora?» abierto, si otra pestaña resuelve un envío el diálogo se cierra (Codex r12 #3)', async () => {
  mount(conDos)
  await screen.findByText('Azucar')
  const fila = screen.getByText('Azucar').closest('tr')!
  fireEvent.click(within(fila).getByRole('button', { name: 'actions.receive' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockImplementation(() => new Promise(() => {}) as any)
  window.dispatchEvent(new StorageEvent('storage', { key: CLAVE_DUDA, newValue: null }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByText('actions.receiveReloading')).toBeInTheDocument()
})

it('🔴 un 401 en «Repetir» deja el motivo guardado con el envío: al volver de «Iniciar sesión» el recuadro lo dice (Codex r12 #6)', async () => {
  localStorage.setItem(
    CLAVE_DUDA,
    JSON.stringify({ llave: 'k-401', items: [{ itemId: 'b', receivedQuantity: 2, quantityReceivedBefore: 0 }] }),
  )
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(rechazo(401, undefined, 'Tu sesión venció'))
  mount(conDos)
  fireEvent.click(await screen.findByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(JSON.parse(localStorage.getItem(CLAVE_DUDA)!).motivo).toBe('Tu sesión venció'))

  cleanup()
  mount(conDos)
  expect(await screen.findByText('actions.receiveKeptWithReason {"reason":"Tu sesión venció"}')).toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem(CLAVE_DUDA)!).llave).toBe('k-401')
})
