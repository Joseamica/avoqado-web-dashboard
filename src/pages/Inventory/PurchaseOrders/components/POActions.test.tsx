import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POActions } from './POActions'
import { PurchaseOrderStatus, type PurchaseOrder } from '@/services/purchaseOrder.service'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue', fullBasePath: '/venue' }) }))
const { toastMock, dismissMock, generatePDFMock } = vi.hoisted(() => ({
  toastMock: vi.fn(),
  dismissMock: vi.fn(),
  generatePDFMock: vi.fn(),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
vi.mock('@/services/purchaseOrder.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/purchaseOrder.service')>()),
  purchaseOrderService: { generatePDF: generatePDFMock },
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
