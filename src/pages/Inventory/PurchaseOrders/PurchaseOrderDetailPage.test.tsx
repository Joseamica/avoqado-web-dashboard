import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import PurchaseOrderDetailPage from './PurchaseOrderDetailPage'
import api from '@/api'
import { llaveDeLaOrden, soltarEnvio } from './recepcionDelPanel'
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
  soltarEnvio(llaveDeLaOrden('venue', 'po'))
})
function mount(value = order) {
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockResolvedValue({ data: value } as any)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route path="/orders/:poId" element={<PurchaseOrderDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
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
  expect(envio).toHaveBeenCalledWith('venue', 'po', [{ itemId: 'b', receivedQuantity: 10 }], expect.stringMatching(/^[0-9a-f-]{36}$/))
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
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'a', receivedQuantity: 2 }])
})

it('dos capturas del mismo renglón se suman sin el ruido del flotante (0.6 + 1.1 = 1.7)', async () => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount({ ...order, items: [renglon('a', 'Harina', { quantityOrdered: 1.7 })] } as PurchaseOrder)
  await screen.findByText('Harina')
  recibirEnDialogo('Harina', '0.6')
  recibirEnDialogo('Harina', '1.1')
  guardar()

  await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'a', receivedQuantity: 1.7 }])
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
  expect(envio.mock.calls[0][2]).toEqual([{ itemId: 'b', receivedQuantity: 5 }])
})

it('«Dañado» sigue por el PUT de hoy, sin campos de «lo visto»', async () => {
  const put = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderItemStatus').mockResolvedValue({ success: true })
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount()
  await screen.findByText('Harina')
  fireEvent.pointerDown(screen.getByText('Harina').closest('tr')!.querySelectorAll('button')[1], { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByText('actions.markAsDamaged'))
  guardar()

  await waitFor(() => expect(put).toHaveBeenCalledTimes(1))
  expect(put).toHaveBeenCalledWith('venue', 'po', 'item', { receiveStatus: PurchaseOrderItemStatus.DAMAGED, quantityReceived: 0 })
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

it('tras la duda, un 401/403 sigue en duda; un 400 dice el texto del servidor y suelta el número', async () => {
  const envio = vi
    .spyOn(purchaseOrderService, 'recibirEnvio')
    .mockRejectedValueOnce(sinRespuesta())
    .mockRejectedValueOnce(rechazo(403))
    .mockRejectedValueOnce(rechazo(400, undefined, 'Excede lo pedido'))
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar')
  guardar()
  await screen.findByText('actions.receiveUnknownBanner')
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveRepeat' }))
  await waitFor(() => expect(envio).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.getByRole('button', { name: 'actions.receiveRepeat' })).not.toBeDisabled())
  expect(screen.getByText('actions.receiveUnknownBanner')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'actions.receiveRepeat' }))

  await waitFor(() => expect(screen.queryByText('actions.receiveUnknownBanner')).not.toBeInTheDocument())
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  expect(toast.mock.calls[0][0].description).toContain('Excede lo pedido')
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

// D43 (Codex r2 #7): lo que no es una cantidad apaga «Guardar» desde que se escribe y, al salir del campo, lo marca con el aviso.
it.each(['0', '-5', '0.0004', 'abc', '', '1,500'])('«¿Cuántos llegaron ahora?» rechaza %j', async texto => {
  const envio = vi.spyOn(purchaseOrderService, 'recibirEnvio').mockResolvedValue({ success: true })
  mount()
  await screen.findByText('Harina')
  recibirEnDialogo('Harina', texto)
  const ventana = within(screen.getByRole('dialog'))
  expect(ventana.getByRole('button', { name: 'actions.save' })).toBeDisabled()
  fireEvent.blur(ventana.getByRole('textbox'))
  if (texto) expect(ventana.getByText('actions.receiveInvalidQuantity')).toBeInTheDocument()
  fireEvent.click(ventana.getByRole('button', { name: 'common:cancel' }))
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
    { itemId: 'a', receivedQuantity: 6 },
    { itemId: 'b', receivedQuantity: 10 },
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

it('🔴 la duda se guarda en la pestaña, no en la memoria: sobrevive a recargar o a ir a «Iniciar sesión» (Codex r4 #2)', async () => {
  vi.spyOn(purchaseOrderService, 'recibirEnvio').mockRejectedValue(sinRespuesta())
  mount(conDos)
  await screen.findByText('Azucar')
  recibirEnDialogo('Azucar', '4')
  guardar()
  await screen.findByText('actions.receiveUnknownBanner')
  const guardado = JSON.parse(sessionStorage.getItem('avoqado:recepcion-en-duda:venue:po')!)
  expect(guardado.items).toEqual([{ itemId: 'b', receivedQuantity: 4 }])
  expect(typeof guardado.llave).toBe('string')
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

// D51 (hz:77bc0e80:D51): «Editar tarifas» guarda con la versión con que se abrió la orden; si otra persona la cambió
// mientras tanto, el SERVIDOR contesta 409 y la pantalla lo dice y vuelve a leer la orden en vez de un error genérico.
async function abrirTarifas() {
  fireEvent.click(await screen.findByRole('button', { name: 'actions.editFees' }))
  await screen.findByRole('button', { name: 'actions.save' })
}

it('«Editar tarifas» manda la versión con que se abrió la orden', async () => {
  const fees = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockResolvedValue({ success: true })
  mount({ ...order, status: PurchaseOrderStatus.DRAFT, updatedAt: '2026-12-07T18:00:00.123Z' })
  fireEvent.click(await screen.findByText('actions.editFees'))
  fireEvent.click(await screen.findByText('actions.save'))
  await waitFor(() => expect(fees).toHaveBeenCalledTimes(1))
  expect(fees.mock.calls[0][2]).toMatchObject({ version: '2026-12-07T18:00:00.123Z' })
})

it('si las tarifas devuelven 409 conserva lo escrito y muestra la orden vigente', async () => {
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockRejectedValue({
    response: { status: 409, data: { code: 'PURCHASE_ORDER_CHANGED' } },
  })
  mount({ ...order, status: PurchaseOrderStatus.DRAFT, taxRate: 0.16 })
  await abrirTarifas()
  const input = screen.getByLabelText('actions.taxRate')
  fireEvent.change(input, { target: { value: '8' } })
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({ data: { ...order, notes: 'Nota vigente' } })
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
  expect(await screen.findByText('messages.changedWhileEditing')).toBeInTheDocument()
  expect(await screen.findByText(/messages.currentOrder.*Nota vigente/)).toBeInTheDocument()
  expect(input).toHaveValue('8')
  expect(screen.getByRole('button', { name: 'actions.save' })).toBeDisabled()
})

it('si la orden se recarga con el diálogo de tarifas abierto, «Guardar» manda la versión con que se abrió (Codex r1 #2)', async () => {
  const fees = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockResolvedValue({ success: true })
  const client = mount({ ...order, status: PurchaseOrderStatus.DRAFT, updatedAt: '2026-12-07T18:00:00.123Z' })
  fireEvent.click(await screen.findByText('actions.editFees'))
  // Otra persona guardó: la recarga trae una versión nueva, pero el formulario sigue con lo que se vio al abrir.
  const get = vi.mocked(purchaseOrderService.getPurchaseOrder)
  get.mockResolvedValue({ data: { ...order, status: PurchaseOrderStatus.DRAFT, updatedAt: '2026-12-07T18:05:00.000Z' } } as any)
  const lecturas = get.mock.calls.length
  await client.invalidateQueries()
  await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(lecturas))
  fireEvent.click(await screen.findByText('actions.save'))
  await waitFor(() => expect(fees).toHaveBeenCalledTimes(1))
  expect(fees.mock.calls[0][2]).toMatchObject({ version: '2026-12-07T18:00:00.123Z' })
})

it('si se pierde la respuesta a Editar tarifas, repite la misma petición', async () => {
  const fees = vi
    .spyOn(purchaseOrderService, 'updatePurchaseOrderFees')
    .mockRejectedValueOnce(rechazo(504))
    .mockResolvedValueOnce({ success: true })
  mount({ ...order, status: PurchaseOrderStatus.DRAFT })
  await abrirTarifas()
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
  fireEvent.click(await screen.findByRole('button', { name: 'messages.retrySave' }))
  await waitFor(() => expect(fees).toHaveBeenCalledTimes(2))
  expect(fees.mock.calls[1]).toEqual(fees.mock.calls[0])
})

it('tarifas y edición con versión conservan su política de reintento y sólo editar exige el contrato', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
  await purchaseOrderService.updatePurchaseOrderFees('v1', 'po1', { taxRate: 0.16, version: '2026-12-07T18:00:00.123Z' })
  await purchaseOrderService.updatePurchaseOrder('v1', 'po1', { notes: 'x', version: '2026-12-07T18:00:00.123Z' } as any)
  await purchaseOrderService.updatePurchaseOrder('v1', 'po1', { status: PurchaseOrderStatus.CONFIRMED })
  expect(put.mock.calls[0][2]).toEqual({ repetible: false })
  expect(put.mock.calls[1][2]).toEqual({ repetible: false, headers: { 'X-Purchase-Order-Contract': '2' } })
  expect(put.mock.calls[2][2]).toEqual({})
})

it('🔴 «Editar tarifas» abierto en una orden no viaja a otra: al pasar a otra orden el diálogo se cierra (Codex r2 #5)', async () => {
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockImplementation(
    async (_venueId: string, id: string) => ({ data: { ...order, id, status: PurchaseOrderStatus.DRAFT } }) as any,
  )
  const IrAOtra = () => {
    const navigate = useNavigate()
    return <button onClick={() => navigate('/orders/po-b')}>ir a otra</button>
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route
            path="/orders/:poId"
            element={
              <>
                <PurchaseOrderDetailPage />
                <IrAOtra />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('actions.editFees'))
  expect(await screen.findByText('actions.editFeesTitle')).toBeInTheDocument()
  fireEvent.click(screen.getByText('ir a otra', { selector: 'button' }))
  // Ya cargó la otra orden (su botón vuelve a verse) y el diálogo con los datos de la primera no reaparece.
  await waitFor(() => expect(vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.some(c => c[1] === 'po-b')).toBe(true))
  await screen.findByText('actions.editFees')
  expect(screen.queryByText('actions.editFeesTitle')).toBeNull()
})

it('🔴 mientras la orden se vuelve a pedir (tras conciliar la factura), «Editar tarifas» espera y abre con la versión nueva (Codex r3 #3)', async () => {
  const fees = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockResolvedValue({ success: true })
  const client = mount({ ...order, status: PurchaseOrderStatus.DRAFT, updatedAt: '2026-12-07T18:00:00.123Z' })
  const boton = (await screen.findByText('actions.editFees')).closest('button')!
  let contestar!: (v: unknown) => void
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockImplementation(() => new Promise(r => (contestar = r)) as never)
  void client.invalidateQueries({ queryKey: ['purchase-order'] })
  await waitFor(() => expect(boton).toBeDisabled())
  fireEvent.click(boton)
  expect(screen.queryByText('actions.editFeesTitle')).toBeNull()
  const actualizada = { ...order, status: PurchaseOrderStatus.DRAFT, updatedAt: '2026-12-07T18:05:00.000Z' }
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({ data: actualizada })
  contestar({ data: actualizada })
  await waitFor(() => expect(boton).toBeEnabled())
  fireEvent.click(boton)
  fireEvent.click(await screen.findByText('actions.save'))
  await waitFor(() => expect(fees).toHaveBeenCalledTimes(1))
  expect(fees.mock.calls[0][2]).toMatchObject({ version: '2026-12-07T18:05:00.000Z' })
})

it('🔴 la respuesta del guardado de la orden A no cierra «Editar tarifas» de la orden B ni avisa ahí (Codex r3 #4)', async () => {
  let contestarA!: (v: unknown) => void
  const fees = vi
    .spyOn(purchaseOrderService, 'updatePurchaseOrderFees')
    .mockImplementationOnce(() => new Promise(r => (contestarA = r)) as never)
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockImplementation(
    async (_venueId: string, id: string) => ({ data: { ...order, id, status: PurchaseOrderStatus.DRAFT } }) as any,
  )
  const IrAOtra = () => {
    const navigate = useNavigate()
    return <button onClick={() => navigate('/orders/po-b')}>ir a otra</button>
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route
            path="/orders/:poId"
            element={
              <>
                <PurchaseOrderDetailPage />
                <IrAOtra />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByText('actions.editFees'))
  fireEvent.click(await screen.findByText('actions.save'))
  await waitFor(() => expect(fees).toHaveBeenCalledTimes(1))
  expect(fees.mock.calls[0][1]).toBe('po')
  fireEvent.click(screen.getByText('ir a otra', { selector: 'button' }))
  await waitFor(() => expect(vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.some(c => c[1] === 'po-b')).toBe(true))
  const botonB = (await screen.findByText('actions.editFees')).closest('button')!
  await waitFor(() => expect(botonB).toBeEnabled())
  fireEvent.click(botonB)
  expect(await screen.findByText('actions.editFeesTitle')).toBeInTheDocument()

  contestarA({ success: true })
  await waitFor(() => expect(vi.mocked(purchaseOrderService.getPurchaseOrder).mock.calls.length).toBeGreaterThan(0))
  await new Promise(r => setTimeout(r, 50))
  expect(screen.getByText('actions.editFeesTitle')).toBeInTheDocument()
  expect(toast).not.toHaveBeenCalledWith({ description: 'actions.updateFeesSuccess' })
})

it('r6-4: al vencer la lectura, dice por qué los editores están apagados y Reintentar los vuelve a habilitar', async () => {
  const currentOrder = { ...order, status: PurchaseOrderStatus.DRAFT }
  const getOrder = purchaseOrderService.getPurchaseOrder
  const client = mount(currentOrder)
  const fees = await screen.findByRole('button', { name: 'actions.editFees' })
  const controller = new AbortController()
  const plazo = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal)
  const get = vi
    .spyOn(api, 'get')
    .mockImplementation(
      (_url, config) => new Promise((_resolve, reject) => config?.signal?.addEventListener?.('abort', () => reject(new Error('timeout')))),
    )
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockImplementation(getOrder)
  void client.invalidateQueries({ queryKey: ['purchase-order'] })
  await waitFor(() => expect(get.mock.calls[0]?.[1]?.signal).toBe(controller.signal))
  expect(plazo).toHaveBeenCalledWith(20_000)
  expect(fees).toBeDisabled()
  expect(screen.getByText('messages.loadingOrderForEdit')).toBeInTheDocument()
  act(() => controller.abort())
  expect(await screen.findByText('messages.detailReloadFailed')).toBeInTheDocument()
  expect(fees).toBeDisabled()

  get.mockResolvedValue({ data: { data: currentOrder } })
  fireEvent.click(screen.getByRole('button', { name: 'messages.retrySave' }))
  await waitFor(() => expect(fees).toBeEnabled())
})

it('🔴 si la recarga de la orden falla, «Editar tarifas» queda apagado hasta que se lea bien: con la versión vieja daría un 409 falso (D51 r4 #5)', async () => {
  const client = mount({ ...order, status: PurchaseOrderStatus.DRAFT })
  const boton = (await screen.findByText('actions.editFees')).closest('button')!
  await waitFor(() => expect(boton).toBeEnabled())
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockRejectedValue(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
  await client.invalidateQueries({ queryKey: ['purchase-order'] }).catch(() => undefined)
  await waitFor(() => expect(boton).toBeDisabled())
  fireEvent.click(boton)
  expect(screen.queryByText('actions.editFeesTitle')).toBeNull()
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockResolvedValue({ data: { ...order, status: PurchaseOrderStatus.DRAFT } } as any)
  await client.invalidateQueries({ queryKey: ['purchase-order'] })
  await waitFor(() => expect(boton).toBeEnabled())
})

function montarConDosOrdenes() {
  vi.spyOn(purchaseOrderService, 'recalculateStatus').mockResolvedValue({})
  vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockImplementation(
    async (_venueId: string, id: string) =>
      ({ data: { ...order, id, orderNumber: id === 'po' ? 'OC-A' : 'OC-B', status: PurchaseOrderStatus.DRAFT } }) as any,
  )
  const Ir = () => {
    const navigate = useNavigate()
    return (
      <>
        <button onClick={() => navigate('/orders/po-b')}>ir a otra</button>
        <button onClick={() => navigate('/lista')}>ir a la lista</button>
      </>
    )
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/orders/po']}>
        <Routes>
          <Route
            path="/orders/:poId"
            element={
              <>
                <PurchaseOrderDetailPage />
                <Ir />
              </>
            }
          />
          <Route path="/lista" element={<p>lista de órdenes</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('🔴 el guardado tardío de A no avisa ni cierra el diálogo de B', async () => {
  let contestarA!: (v: unknown) => void
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockImplementationOnce(() => new Promise(r => (contestarA = r)) as never)
  montarConDosOrdenes()
  fireEvent.click(await screen.findByText('actions.editFees'))
  fireEvent.click(await screen.findByText('actions.save'))
  await waitFor(() => expect(purchaseOrderService.updatePurchaseOrderFees).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByText('ir a otra', { selector: 'button' }))
  const botonB = (await screen.findByText('actions.editFees')).closest('button')!
  await waitFor(() => expect(botonB).toBeEnabled())
  fireEvent.click(botonB)
  expect(await screen.findByText('actions.editFeesTitle')).toBeInTheDocument()
  await act(async () => {
    contestarA({ success: true })
  })
  expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'actions.updateFeesSuccess' }))
  expect(screen.getByText('actions.editFeesTitle')).toBeInTheDocument()
})

it('🔴 el guardado tardío de A puede invalidar su caché aunque se haya cerrado el detalle', async () => {
  let contestarA!: (v: unknown) => void
  vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockImplementationOnce(() => new Promise(r => (contestarA = r)) as never)
  montarConDosOrdenes()
  fireEvent.click(await screen.findByText('actions.editFees'))
  fireEvent.click(await screen.findByText('actions.save'))
  await waitFor(() => expect(purchaseOrderService.updatePurchaseOrderFees).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByText('ir a la lista', { selector: 'button' }))
  await screen.findByText('lista de órdenes')
  await act(async () => {
    contestarA({ success: true })
  })
  expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'actions.updateFeesSuccess' }))
})

it('r5-6: sin red no se puede abrir Editar tarifas con el caché y se puede reintentar', async () => {
  const client = mount({ ...order, status: PurchaseOrderStatus.DRAFT })
  const boton = await screen.findByRole('button', { name: 'actions.editFees' })
  vi.mocked(purchaseOrderService.getPurchaseOrder).mockRejectedValueOnce(sinRespuesta())
  act(() => onlineManager.setOnline(false))
  try {
    await client.invalidateQueries({ queryKey: ['purchase-order', 'venue', 'po'] })
    await waitFor(() => expect(boton).toBeDisabled())
    expect(screen.getByRole('button', { name: 'messages.retrySave' })).toBeEnabled()
  } finally {
    act(() => onlineManager.setOnline(true))
  }
})

it('r5-7: reabrir Editar tarifas del mismo folio no entrega a la captura nueva la respuesta de la anterior', async () => {
  let contestar!: (v: unknown) => void
  const fees = vi.spyOn(purchaseOrderService, 'updatePurchaseOrderFees').mockImplementationOnce(
    () =>
      new Promise(r => {
        contestar = r
      }),
  )
  mount({ ...order, status: PurchaseOrderStatus.DRAFT })
  fireEvent.click(await screen.findByRole('button', { name: 'actions.editFees' }))
  fireEvent.click(await screen.findByRole('button', { name: 'actions.save' }))
  await waitFor(() => expect(fees).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: /cancel/ }))
  await waitFor(() => expect(screen.queryByText('actions.editFeesTitle')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'actions.editFees' }))
  await screen.findByText('actions.editFeesTitle')
  await act(async () => {
    contestar({ success: true, data: { id: 'po' } })
  })
  expect(screen.getByText('actions.editFeesTitle')).toBeInTheDocument()
  expect(toast).not.toHaveBeenCalledWith({ description: 'actions.updateFeesSuccess' })
})
