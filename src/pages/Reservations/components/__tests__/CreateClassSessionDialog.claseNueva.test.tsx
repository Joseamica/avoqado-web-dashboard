/**
 * hz:0adff0ce:D13: la clase creada desde «Agendar clase» tiene que quedar elegida. Con el Select REAL de Radix: mientras la clase nueva
 * no está en la lista, su <select> oculto avisa un cambio a '' y borraba la elección.
 */
import { beforeEach, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Element.prototype.scrollIntoView = () => {}
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
;(globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City', formatDateISO: () => '2030-01-10' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/ui/time-picker', () => ({ TimePicker: () => null }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: async () => ({ data: [] }) } }))
vi.mock('@/services/classSession.service', () => ({ default: {} }))

const menu = vi.hoisted(() => ({ lista: [] as unknown[], espera: null as null | Promise<void> }))
vi.mock('@/services/menu.service', () => ({
  getProducts: async () => {
    if (menu.espera) await menu.espera
    return menu.lista
  },
}))
// La ficha de la clase es otra pantalla: aquí sólo avisa, como ella, que ya la creó.
vi.mock('@/pages/Menu/Services/ServiceFormDialog', () => ({
  ServiceFormDialog: (p: { open: boolean; onOpenChange: (o: boolean) => void; onSuccess: (id: string) => void }) =>
    p.open ? (
      <button
        type="button"
        onClick={() => {
          p.onOpenChange(false)
          p.onSuccess('nueva')
        }}
      >
        guardar clase nueva
      </button>
    ) : null,
}))

import { CreateClassSessionDialog } from '../CreateClassSessionDialog'

const clase = (id: string, name: string) => ({ id, name, type: 'CLASS', active: true, price: 100, duration: 50 })

beforeEach(() => {
  menu.lista = [clase('yoga', 'Yoga')]
  menu.espera = null
})

it.each([
  ['con otras clases en la lista', [clase('yoga', 'Yoga')], 'classSession.addClass'],
  ['siendo la primera clase del negocio', [], 'classSession.createClass'],
])('🔴 la clase recién creada queda elegida, %s', async (_caso, lista, boton) => {
  menu.lista = lista
  const user = userEvent.setup({ pointerEventsCheck: 0 })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CreateClassSessionDialog open onOpenChange={() => {}} />
    </QueryClientProvider>,
  )
  if (lista.length) {
    await user.click(await screen.findByLabelText('classSession.fields.className'))
    await user.click(await screen.findByRole('option', { name: boton }))
  } else {
    await user.click(await screen.findByRole('button', { name: boton }))
  }

  // La lista tarda en llegar con la clase nueva, como con internet de verdad.
  let llega: () => void = () => {}
  menu.espera = new Promise<void>(r => (llega = r))
  menu.lista = [...lista, clase('nueva', 'Pilates')]
  await user.click(await screen.findByText('guardar clase nueva'))
  await act(async () => {
    await new Promise(r => setTimeout(r, 50))
  })
  await act(async () => llega())

  await waitFor(() => expect(screen.getByLabelText('classSession.fields.className')).toHaveTextContent('Pilates'))
  expect(screen.queryByText('Selecciona una clase')).toBeNull()
})
