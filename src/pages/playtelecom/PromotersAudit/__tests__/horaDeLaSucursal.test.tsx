import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

// hz:nube0000:na082885: el negocio abierto está en Ciudad de México y la checada es de una sucursal de Tijuana: 9:05 allá, 11:05 acá.
const red = vi.hoisted(() => ({ staff: [] as unknown[] }))
vi.mock('@/api', () => ({ default: { get: async () => ({ data: { success: true, data: { staff: red.staff } } }) } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/access.service', () => ({ default: { getVenues: async () => ({ venues: [] }) } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: 'v1', organizationId: 'o1' } }) }))

import PromotersAuditPage from '../PromotersAuditPage'

Element.prototype.scrollIntoView = () => {}
Element.prototype.hasPointerCapture ??= () => false

const persona = (name: string, venueTimezone: string | undefined, clockInTime: string, clockOutTime: string) => ({
  id: name,
  name,
  venueId: name,
  venueName: 'Sucursal',
  venueTimezone,
  sales: 0,
  breakMinutes: 0,
  status: 'INACTIVE',
  allTimeEntries: [{ clockInTime, clockOutTime, status: 'CLOCKED_OUT' }],
})

const pintar = () =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PromotersAuditPage />
      </QueryClientProvider>
    </MemoryRouter>,
  )
afterEach(cleanup)

const fila = async (nombre: string) => within((await screen.findByText(nombre)).closest('tr')!)

it('🔴 cada fila y su detalle dicen la hora de SU sucursal, no la del negocio abierto', async () => {
  red.staff = [
    persona('Tijuana', 'America/Tijuana', '2026-12-31T17:05:00.000Z', '2027-01-01T01:30:00.000Z'),
    persona('Centro', 'America/Mexico_City', '2026-12-31T17:05:00.000Z', '2027-01-01T01:30:00.000Z'),
    persona('ServidorViejo', undefined, '2026-12-31T17:05:00.000Z', '2027-01-01T01:30:00.000Z'), // sin zona: como antes
  ]
  const user = userEvent.setup()
  pintar()
  const tijuana = await fila('Tijuana')
  expect(tijuana.getByText(/^0?9:05/)).toBeTruthy()
  expect(tijuana.getByText(/^(17|0?5):30/)).toBeTruthy()
  for (const nombre of ['Centro', 'ServidorViejo']) {
    const otra = await fila(nombre)
    expect(otra.getByText(/^11:05/)).toBeTruthy()
    expect(otra.getByText(/^(19|0?7):30/)).toBeTruthy()
  }

  await user.click(tijuana.getByText(/^0?9:05/))
  const detalle = within(await screen.findByRole('dialog'))
  expect(detalle.getByText(/^0?9:05/)).toBeTruthy()
  expect(detalle.queryByText(/^11:05/)).toBeNull()
})

it('🔴 con «es el 31-dic» no se pierde la checada de las 23:30 de Tijuana (ya es 1-ene en México)', async () => {
  red.staff = [persona('Tijuana', 'America/Tijuana', '2027-01-01T07:30:00.000Z', '2027-01-01T07:45:00.000Z')]
  const user = userEvent.setup()
  pintar()
  await screen.findByText('Tijuana')
  await user.click(screen.getByRole('button', { name: 'Fecha de Auditoría' }))
  const filtro = within(await screen.findByRole('dialog'))
  await user.click(filtro.getAllByRole('combobox')[0])
  await user.click((await screen.findAllByRole('option')).slice(-1)[0]) // «es el día», la última
  const campo = document.querySelector<HTMLInputElement>('input[type=date]')!
  await user.clear(campo)
  await user.type(campo, '2026-12-31')
  await user.keyboard('{Enter}')
  const tijuana = await fila('Tijuana')
  expect(tijuana.getByText(/^(23|11):30/)).toBeTruthy()
})
