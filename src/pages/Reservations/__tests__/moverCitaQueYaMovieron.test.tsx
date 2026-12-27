/**
 * hz:4088e050:D6 — arrastrar una cita en el calendario manda el horario que se veía al arrastrarla. Si alguien ya la había movido, el SERVIDOR
 * no guarda: se dice cómo está hoy, se cierra la pregunta y el calendario se relee.
 */
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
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
  vi.clearAllMocks()
  // jsdom no lo tiene: se suelta sobre la columna del día.
  document.elementsFromPoint = () => [...document.querySelectorAll('[data-day-key]')]
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T12:00:00.000Z') })
  api.get.mockImplementation(async (url: string) => ({
    data: /reservations\/calendar/.test(url) ? { reservations: [CITA] } : { data: [], blocks: [] },
  }))
})
afterEach(() => vi.useRealTimers())

it.each([
  [
    'ya la habían movido: manda lo que se veía, lo dice, cierra la pregunta y relee',
    'Ya la habían movido: ahora es mar 15 de ene, 10:15 a 11:15.',
  ],
  ['se movió: su ficha también enseña la hora nueva', 'toasts.rescheduleSuccess'],
])('🔴 %s', async (_caso, texto) => {
  const hoy = { startsAt: '2030-01-15T16:15:00.000Z', endsAt: '2030-01-15T17:15:00.000Z', updatedAt: '2030-01-15T11:00:00.000Z' }
  if (texto === 'toasts.rescheduleSuccess') api.post.mockResolvedValue({ data: { ...CITA, ...hoy } })
  else api.post.mockRejectedValue({ response: { status: 409, data: { code: 'APPOINTMENT_TIME_CHANGED', message: texto, details: hoy } } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Su ficha ya se había abierto, y otra consulta suya salió antes del cambio (Codex r5 #2).
  const ficha = ['reservation', 'v1', 'r1']
  const antes = { ...CITA, updatedAt: '2030-01-15T10:00:00.000Z' }
  qc.setQueryData(ficha, antes)
  let contesta = (_: unknown) => {}
  void qc.fetchQuery({ queryKey: ficha, queryFn: () => new Promise(si => (contesta = si)) }).catch(() => {})
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ReservationCalendar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const cita = (await screen.findByText('Ana')).closest('[data-reservation]') as HTMLElement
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
  contesta(antes)
  await new Promise(r => setTimeout(r, 20))
  expect(qc.getQueryData(ficha)).toMatchObject(hoy)
})

it.each([
  ['se movió', 200],
  ['ya la habían movido', 409],
])(
  '🔴 %s mientras su ficha se estaba abriendo por primera vez: la ficha se vuelve a leer y no se queda vacía (Codex r6 #8)',
  async (_caso, status) => {
    const hoy = { startsAt: '2030-01-15T16:15:00.000Z', endsAt: '2030-01-15T17:15:00.000Z', updatedAt: '2030-01-15T11:00:00.000Z' }
    let responde = () => {}
    api.post.mockReturnValue(
      new Promise((si, no) => {
        responde = () =>
          status === 200
            ? si({ data: { ...CITA, ...hoy } })
            : no({ response: { status, data: { code: 'APPOINTMENT_TIME_CHANGED', message: 'Ya la habían movido.', details: hoy } } })
      }),
    )
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ReservationCalendar />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const cita = (await screen.findByText('Ana')).closest('[data-reservation]') as HTMLElement
    fireEvent.mouseDown(cita, { clientX: 10, clientY: 100 })
    fireEvent.mouseMove(document, { clientX: 10, clientY: 420 })
    fireEvent.mouseUp(document, { clientX: 10, clientY: 420 })
    const pregunta = await screen.findByRole('alertdialog')
    fireEvent.click(Array.from(pregunta.querySelectorAll('button')).pop()!)
    await waitFor(() => expect(api.post).toHaveBeenCalled())

    // Mientras se guarda, RECEPCIÓN abre la ficha: su primera consulta sigue en camino cuando contesta el movimiento.
    const leer = vi
      .fn()
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue({ ...CITA, ...hoy })
    const ficha = new QueryObserver(qc, { queryKey: ['reservation', 'v1', 'r1'], queryFn: leer })
    const cerrar = ficha.subscribe(() => {})
    responde()

    await waitFor(() => expect(toast).toHaveBeenCalled())
    await waitFor(() => expect(ficha.getCurrentResult().data).toMatchObject(hoy))
    cerrar()
  },
)
