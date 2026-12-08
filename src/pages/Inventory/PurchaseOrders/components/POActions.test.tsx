import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { POActions } from './POActions'
import { purchaseOrderService, PurchaseOrderStatus, type PurchaseOrder } from '@/services/purchaseOrder.service'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue', fullBasePath: '/venue' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('./PurchaseOrderWizard', () => ({
  PurchaseOrderWizard: ({ purchaseOrder, operationId }: { purchaseOrder: PurchaseOrder; operationId: string }) => (
    <p>
      {purchaseOrder.updatedAt} / {operationId}
    </p>
  ),
}))
vi.mock('./LabelPrintDialog', () => ({ LabelPrintDialog: () => null }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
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

it('Editar abre con la orden vigente después de leerla, aunque el detalle ya tenga una copia', async () => {
  let contestar!: (data: unknown) => void
  const get = vi.spyOn(purchaseOrderService, 'getPurchaseOrder').mockImplementationOnce(
    () =>
      new Promise(resolve => {
        contestar = resolve
      }),
  )
  mount(PurchaseOrderStatus.DRAFT)
  fireEvent.click(screen.getByRole('button', { name: 'actions.edit' }))
  await screen.findByRole('heading', { name: 'messages.loadingOrderForEdit' })
  expect(get).toHaveBeenCalledWith('venue', 'po', expect.any(AbortSignal))
  const updatedAt = '2026-12-07T18:05:00.000Z'
  await act(async () => {
    contestar({ data: { id: 'po', status: 'DRAFT', updatedAt } })
  })
  expect(await screen.findByText(new RegExp(updatedAt + ' / [0-9a-f-]{36}'))).toBeInTheDocument()
})
