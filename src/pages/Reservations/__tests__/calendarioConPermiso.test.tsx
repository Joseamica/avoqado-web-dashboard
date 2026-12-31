/**
 * hz:0e9fdf20:D10 — el calendario sólo ofrece lo que el SERVIDOR deja: «Crear» y el clic en una hora vacía piden
 * reservations:create; arrastrar una clase, reservations:update. Antes salían igual y al usarlos daba error.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const access = vi.hoisted(() => ({ allowed: [] as string[] }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => access.allowed.includes(p), canAny: () => true, canAll: () => true }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k, i18n: { language: 'es' } }),
  Trans: () => null,
}))
const venue = vi.hoisted(() => ({ id: 'v1', type: 'FITNESS', timezone: 'America/Mexico_City', settings: {} }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue, fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: venue, user: { id: 'u1' }, checkFeatureAccess: () => true }) }))
vi.mock('@/services/classSession.service', () => ({
  default: {
    getClassSessions: async () => [
      {
        id: 's1',
        startsAt: '2030-01-15T16:00:00.000Z',
        endsAt: '2030-01-15T17:00:00.000Z',
        capacity: 12,
        enrolled: 1,
        status: 'SCHEDULED',
        product: { id: 'p1', name: 'Yoga' },
        reservations: [],
      },
    ],
  },
}))
vi.mock('@/api', () => {
  const responder = async (url: string) => ({ data: /reservations\/calendar/.test(url) ? { reservations: [] } : { data: [], blocks: [] } })
  const cliente = { get: responder, post: responder, interceptors: { request: { use() {} }, response: { use() {} } } }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})

import ReservationCalendar from '../ReservationCalendar'

const pintar = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ReservationCalendar />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return (await screen.findByText('Yoga')).closest('[data-reservation]') as HTMLElement
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2030-01-15T12:00:00.000Z') })
})

describe('ReservationCalendar con permisos (D10)', () => {
  it.each([
    ['sólo ver', [], false, false, false],
    ['crear', ['reservations:create'], true, false, false],
    ['editar', ['reservations:update'], false, true, false],
    ['configurar', ['reservations:configure'], false, false, true],
  ] as const)('🔴 con permiso de %s', async (_caso, permisos, crea, mueve, configura) => {
    access.allowed = ['reservations:read', ...permisos]
    const clase = await pintar()

    expect(!!screen.queryByRole('button', { name: 'Crear' })).toBe(crea)
    expect(clase.className.includes('cursor-grab')).toBe(mueve)
    expect(clase.querySelectorAll('.cursor-n-resize, .cursor-s-resize')).toHaveLength(mueve ? 2 : 0)
    // El reloj cambia el horario del negocio, no una cita: pide «Configurar reservaciones» (hz:0e9fdf20:D25).
    expect(!!screen.queryByRole('button', { name: 'Editar disponibilidad' })).toBe(configura)

    // El clic en una hora vacía abre el menú de crear (Cita · Clase) sólo a quien puede crear.
    fireEvent.click(clase.parentElement as HTMLElement, { clientX: 10, clientY: 100 })
    expect(screen.queryAllByText(/calendar\.newAppointment|Cita|Clase/).length > 0).toBe(crea)
  })
})
