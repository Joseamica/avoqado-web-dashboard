/**
 * hz:4088e050:D6 — arrastrar una cita en el calendario manda el horario que se veía al arrastrarla. Si alguien ya la había movido, el SERVIDOR
 * no guarda: se dice cómo está hoy, se cierra la pregunta y el calendario se relee.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k, i18n: { language: 'es' } }),
  Trans: () => null,
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const venue = vi.hoisted(() => ({ id: 'v1', type: 'SALON', timezone: 'America/Mexico_City', settings: {} }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue, fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: venue, user: { id: 'u1' }, checkFeatureAccess: () => true }) }))
vi.mock('@/services/classSession.service', () => ({ default: { getClassSessions: async () => [] } }))

const CITA = vi.hoisted(() => ({
  id: 'r1',
  startsAt: '2030-01-15T16:00:00.000Z',
  endsAt: '2030-01-15T17:00:00.000Z',
  duration: 60,
  status: 'CONFIRMED',
  guestName: 'Ana',
  partySize: 1,
  confirmationCode: 'RES-ANA',
  updatedAt: '2030-01-01T00:00:00.000Z',
}))
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/api', () => {
  const cliente = { ...api, interceptors: { request: { use() {} }, response: { use() {} } } }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})

import ReservationCalendar from '../ReservationCalendar'

const lecturas = () => api.get.mock.calls.filter(([url]) => /reservations\/calendar/.test(url)).length

beforeEach(() => {
  // jsdom no lo tiene: se suelta sobre la columna del día.
  document.elementsFromPoint = () => [...document.querySelectorAll('[data-day-key]')]
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T12:00:00.000Z') })
  api.get.mockImplementation(async (url: string) => ({
    data: /reservations\/calendar/.test(url) ? { reservations: [CITA] } : { data: [], blocks: [] },
  }))
})
afterEach(() => vi.useRealTimers())

it('🔴 ya la habían movido: manda lo que se veía, lo dice, cierra la pregunta, la pone donde está hoy y relee', async () => {
  const texto = 'Ya la habían movido: ahora es mar 15 de ene, 11:15 a 12:15.'
  const details = {
    reservationId: 'r1',
    startsAt: '2030-01-15T17:15:00.000Z',
    endsAt: '2030-01-15T18:15:00.000Z',
    updatedAt: '2030-01-02T00:00:00.000Z',
  }
  api.post.mockImplementation(() => {
    // Codex r2 #5: la relectura no contesta. Sin esto la tarjeta se quedaba en la hora vieja.
    api.get.mockImplementation(() => new Promise(() => {}))
    return Promise.reject({ response: { status: 409, data: { code: 'APPOINTMENT_TIME_CHANGED', message: texto, details } } })
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ReservationCalendar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const tarjeta = () => screen.getByText('Ana').closest('[data-reservation]') as HTMLElement
  await screen.findByText('Ana')
  const cita = tarjeta()
  const lugar = cita.style.top
  fireEvent.mouseDown(cita, { clientX: 10, clientY: 100 })
  fireEvent.mouseMove(document, { clientX: 10, clientY: 420 })
  fireEvent.mouseUp(document, { clientX: 10, clientY: 420 })

  const pregunta = await screen.findByRole('alertdialog')
  const leidas = lecturas()
  fireEvent.click(Array.from(pregunta.querySelectorAll('button')).pop()!)

  await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: texto }))
  expect(api.post.mock.calls[0][0]).toMatch(/reservations\/r1\/reschedule$/)
  expect(api.post.mock.calls[0][1]).toMatchObject({
    startsAt: expect.stringMatching(/^2030-01-15T/),
    expectedStartsAt: CITA.startsAt,
    expectedEndsAt: CITA.endsAt,
  })
  expect(api.post.mock.calls[0][1].startsAt).not.toBe(CITA.startsAt)
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await waitFor(() => expect(lecturas()).toBeGreaterThan(leidas))
  await waitFor(() => expect(tarjeta().style.top).not.toBe(lugar))
})
