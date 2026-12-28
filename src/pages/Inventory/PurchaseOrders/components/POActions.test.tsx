import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POActions } from './POActions'
import { PurchaseOrderStatus, type PurchaseOrder } from '@/services/purchaseOrder.service'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue', fullBasePath: '/venue' }) }))
const { toastMock, dismissMock, generatePDFMock, updateMock, cancelMock } = vi.hoisted(() => ({
  cancelMock: vi.fn(),
  updateMock: vi.fn(),
  toastMock: vi.fn(),
  dismissMock: vi.fn(),
  generatePDFMock: vi.fn(),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/purchaseOrder.service')>()),
  purchaseOrderService: { generatePDF: generatePDFMock, updatePurchaseOrder: updateMock, cancelPurchaseOrder: cancelMock },
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('./PurchaseOrderWizard', () => ({ PurchaseOrderWizard: () => null }))
vi.mock('./LabelPrintDialog', () => ({ LabelPrintDialog: () => null }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))

beforeEach(() => {
  toastMock.mockImplementation(() => ({ dismiss: dismissMock }))
})

afterEach(() => {
  cleanup()
  toastMock.mockReset()
  dismissMock.mockReset()
  generatePDFMock.mockReset()
  updateMock.mockReset()
})

function mount(status: PurchaseOrderStatus, props: { hasUnsavedChanges?: boolean; isSaving?: boolean } = {}) {
  const onSave = vi.fn()
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <POActions purchaseOrder={{ id: 'po', status, items: [] } as unknown as PurchaseOrder} onSave={onSave} {...props} />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  return onSave
}

// hz:b269897f:D2 · Cada renglón deja «Recibir» y el diálogo dice que se manda con «Guardar», arriba. En los estados donde el
// SERVIDOR acepta recibir (receive-delivery: borrador, aprobada, enviada, confirmada, en camino, parcial) ese «Guardar» tiene que estar.
const recibibles = [
  PurchaseOrderStatus.DRAFT,
  PurchaseOrderStatus.APPROVED,
  PurchaseOrderStatus.SENT,
  PurchaseOrderStatus.CONFIRMED,
  PurchaseOrderStatus.SHIPPED,
  PurchaseOrderStatus.PARTIAL,
]

it.each(recibibles)('%s: con algo apartado, «Guardar» está prendido y lo manda', status => {
  const onSave = mount(status, { hasUnsavedChanges: true })
  const guardar = screen.getByRole('button', { name: 'actions.save' })
  expect(guardar).toBeEnabled()
  fireEvent.click(guardar)
  expect(onSave).toHaveBeenCalledTimes(1)
})

it.each(recibibles)('%s: sin nada apartado, «Guardar» está apagado', status => {
  mount(status)
  expect(screen.getByRole('button', { name: 'actions.save' })).toBeDisabled()
})

it('enviada, mientras se guarda: «Guardar» y «Marcar como Confirmada» se apagan (no cambia el estado a media recepción)', () => {
  mount(PurchaseOrderStatus.SENT, { hasUnsavedChanges: true, isSaving: true })
  expect(screen.getByRole('button', { name: 'actions.save' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'actions.markConfirmed' })).toBeDisabled()
})

// El SERVIDOR rechaza recibir en estos estados: aquí no hay «Guardar».
it.each([PurchaseOrderStatus.PENDING_APPROVAL, PurchaseOrderStatus.REJECTED, PurchaseOrderStatus.CANCELLED, PurchaseOrderStatus.RECEIVED])(
  '%s: no hay «Guardar»',
  status => {
    mount(status, { hasUnsavedChanges: true })
    expect(screen.queryByRole('button', { name: 'actions.save' })).not.toBeInTheDocument()
  },
)

// hz:7b93121d:D8 · «Guardar como PDF»: el menú se cierra al tocar y el PDF tarda; antes no salía ningún aviso y se tocaba otra vez.
it('«Guardar como PDF»: avisa «Generando PDF», apaga el botón de los tres puntos mientras tarda y lo vuelve a prender al terminar', async () => {
  let terminar: (blob: Blob) => void = () => {}
  generatePDFMock.mockReturnValue(new Promise<Blob>(resolve => (terminar = resolve)))
  URL.createObjectURL = vi.fn(() => 'blob:pdf')
  URL.revokeObjectURL = vi.fn()
  mount(PurchaseOrderStatus.SENT)

  const tresPuntos = () => document.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
  fireEvent.pointerDown(tresPuntos(), { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'actions.saveAsPDF' }))

  expect(toastMock).toHaveBeenCalledWith({ description: 'actions.generatingPDF' })
  await waitFor(() => expect(tresPuntos()).toBeDisabled())
  expect(generatePDFMock).toHaveBeenCalledTimes(1)

  await act(async () => terminar(new Blob(['%PDF'])))
  await waitFor(() => expect(tresPuntos()).toBeEnabled())
  expect(dismissMock).toHaveBeenCalledTimes(1) // el «Generando PDF…» se quita al terminar
  expect(toastMock).toHaveBeenCalledWith({ description: 'actions.pdfDownloaded' })
})

it('«Guardar como PDF» que falla: avisa el error y el botón vuelve a quedar libre', async () => {
  generatePDFMock.mockRejectedValue(new Error('red'))
  mount(PurchaseOrderStatus.SENT)

  const tresPuntos = () => document.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
  fireEvent.pointerDown(tresPuntos(), { button: 0, ctrlKey: false })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'actions.saveAsPDF' }))

  await waitFor(() => expect(toastMock).toHaveBeenCalledWith({ description: 'actions.pdfError', variant: 'destructive' }))
  await waitFor(() => expect(tresPuntos()).toBeEnabled())
})

// hz:5e629f81:D1 · Con mercancía ya recibida la orden no se cancela (el SERVIDOR contesta PURCHASE_ORDER_HAS_RECEIPTS): el menú
// ofrece «Cerrar lo que falta». Sin mercancía, «Cancelar pedido» como siempre.
it.each([
  [PurchaseOrderStatus.PARTIAL, 3, 'actions.closeRemaining', 'actions.cancelOrder'],
  [PurchaseOrderStatus.SENT, 0, 'actions.cancelOrder', 'actions.closeRemaining'],
  [PurchaseOrderStatus.PARTIAL, 0, 'actions.cancelOrder', 'actions.closeRemaining'],
])('%s con %d recibidos: el menú ofrece «%s» y no «%s»', async (status, recibido, sale, noSale) => {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <POActions
          purchaseOrder={
            { id: 'po', status, items: [{ id: 'i', quantityOrdered: 5, quantityReceived: recibido }] } as unknown as PurchaseOrder
          }
        />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  fireEvent.pointerDown(document.querySelector('button[aria-haspopup="menu"]')!, { button: 0, ctrlKey: false })
  expect(await screen.findByRole('menuitem', { name: sale })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: noSale })).toBeNull()
})

// Codex r3 #3: con una recepción capturada y sin guardar, la ventana usaría la orden del SERVIDOR y cerraría lo que sí llegó.
it('con capturas sin guardar, «Cerrar lo que falta» sale apagado y pide guardar primero', async () => {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <POActions
          hasUnsavedChanges
          onSave={() => {}}
          purchaseOrder={
            {
              id: 'po',
              status: PurchaseOrderStatus.PARTIAL,
              items: [{ id: 'i', quantityOrdered: 5, quantityReceived: 3 }],
            } as unknown as PurchaseOrder
          }
        />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  fireEvent.pointerDown(document.querySelector('button[aria-haspopup="menu"]')!, { button: 0, ctrlKey: false })
  const item = await screen.findByRole('menuitem', { name: /actions\.closeRemaining/ })
  expect(item).toHaveAttribute('aria-disabled', 'true')
  expect(item).toHaveTextContent('actions.closeRemainingSaveFirst')
})

// hz:77bc0e80:D45 · Un borrador no tenía cómo volverse orden: sólo «Editar». Estos dos botones son los que le mandan el correo al proveedor.
const VISTA = '2026-12-25T18:00:00.000Z'
function montarOrden(orden: Partial<PurchaseOrder>, conCambios = false) {
  const client = new QueryClient()
  const releer = vi.spyOn(client, 'invalidateQueries')
  render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <POActions
          purchaseOrder={
            {
              id: 'po',
              orderNumber: 'PO-1',
              items: [],
              updatedAt: VISTA,
              supplier: { email: 'compras@proveedor.mx', active: true },
              ...orden,
            } as unknown as PurchaseOrder
          }
          onSave={() => undefined}
          hasUnsavedChanges={conCambios}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  return releer
}

it.each([
  [PurchaseOrderStatus.DRAFT, 'wizard.submit', PurchaseOrderStatus.CONFIRMED, 'messages.createSuccess'],
  [PurchaseOrderStatus.APPROVED, 'actions.sendToSupplier', PurchaseOrderStatus.SENT, 'actions.sendSuccess'],
])('%s: «%s» la pasa a %s con la versión que se ve, y un doble clic manda uno solo', async (status, boton, nuevo, aviso) => {
  updateMock.mockResolvedValue({ success: true, data: { id: 'po' } })
  montarOrden({ status })
  const crear = screen.getByRole('button', { name: boton })
  act(() => {
    crear.click()
    crear.click()
  })
  await waitFor(() => expect(toastMock).toHaveBeenCalledWith({ description: aviso }))
  expect(updateMock).toHaveBeenCalledTimes(1)
  expect(updateMock).toHaveBeenCalledWith('venue', 'po', { status: nuevo, version: VISTA, operationId: expect.any(String) })
})

// hz:fefe1a4f:D4 — con la red caída justo después de cancelar, la ventana se quedaba esperando hasta que volviera.
it('cancelar: la ventana se cierra en cuanto quedó; «Cancelar» sigue apagado hasta que la pantalla trae la orden', async () => {
  cancelMock.mockResolvedValue({ success: true })
  montarOrden({ status: PurchaseOrderStatus.SENT }).mockReturnValue(new Promise(() => undefined))
  fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }))
  const ventana = await screen.findByRole('alertdialog')
  fireEvent.change(ventana.querySelector('textarea')!, { target: { value: 'Ya no la queremos' } })
  fireEvent.click(within(ventana).getAllByRole('button').slice(-1)[0])
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(cancelMock).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'actions.cancel' })).toBeDisabled()
})

it('si alguien cambió el borrador mientras lo veías: dice por qué y vuelve a leer la orden', async () => {
  updateMock.mockRejectedValue({ response: { status: 409, data: { message: 'La orden cambió mientras la editabas; ábrela de nuevo.' } } })
  const releer = montarOrden({ status: PurchaseOrderStatus.DRAFT })
  fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
  await waitFor(() =>
    expect(toastMock).toHaveBeenCalledWith({
      description: 'La orden cambió mientras la editabas; ábrela de nuevo.',
      variant: 'destructive',
    }),
  )
  expect(releer).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] })
})

it('sin internet no salió nada: lo dice y no vuelve a leer la orden (esa lectura fallida dejaba el botón apagado)', async () => {
  updateMock.mockRejectedValue({ code: 'ERR_INTERNET_DISCONNECTED' })
  const releer = montarOrden({ status: PurchaseOrderStatus.DRAFT })
  fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
  await waitFor(() => expect(toastMock).toHaveBeenCalledWith({ description: 'common:errors.offline', variant: 'destructive' }))
  expect(releer).not.toHaveBeenCalled()
})

it.each([
  ['se cortó la red', { code: 'ERR_NETWORK' }],
  ['el SERVIDOR se estaba reiniciando', { response: { status: 502, data: { message: 'Bad gateway' } } }],
])('si no hubo respuesta clara (%s), no dice «Error»: pudo quedar, y vuelve a leer la orden', async (_caso, error) => {
  updateMock.mockRejectedValue(error)
  const releer = montarOrden({ status: PurchaseOrderStatus.DRAFT })
  fireEvent.click(screen.getByRole('button', { name: 'wizard.submit' }))
  await waitFor(() => expect(toastMock).toHaveBeenCalledWith({ description: 'actions.statusUnconfirmed', variant: 'destructive' }))
  expect(releer).toHaveBeenCalledWith({ queryKey: ['purchase-order', 'venue', 'po'] })
})

it('con una recepción capturada sin guardar, «Crear Orden» sigue activo: al guardarla primero, la orden saldría de Borrador sin correo', () => {
  montarOrden({ status: PurchaseOrderStatus.DRAFT }, true)
  expect(screen.getByRole('button', { name: 'wizard.submit' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'actions.save' })).toBeEnabled()
})

it.each([
  ['sin correo en su ficha', { email: null, active: true }],
  ['dado de baja', { email: 'compras@proveedor.mx', active: false }],
])('«Enviar a Proveedor» con un proveedor %s: no afirma que le llegó', async (_caso, supplier) => {
  updateMock.mockResolvedValue({ success: true, data: { id: 'po' } })
  montarOrden({ status: PurchaseOrderStatus.APPROVED, supplier })
  fireEvent.click(screen.getByRole('button', { name: 'actions.sendToSupplier' }))
  await waitFor(() => expect(toastMock).toHaveBeenCalledWith({ description: 'actions.sendWithoutEmail' }))
})

it('la compra hecha desde la factura del proveedor no ofrece «Enviar a Proveedor»: ya la surtió, no sale correo y ya no se recibía desde la factura', () => {
  montarOrden({ status: PurchaseOrderStatus.APPROVED, orderNumber: 'XML-cfactura' })
  expect(screen.queryByRole('button', { name: 'actions.sendToSupplier' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'actions.save' })).toBeInTheDocument()
})
