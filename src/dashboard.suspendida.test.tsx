import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Dashboard from './dashboard'

// hz:627e2d60:D8: «Reactivar sucursal» y la fecha del plan salen con el permiso que el servidor pide para reactivar, no con un puesto.
const m = vi.hoisted(() => ({ rolGlobal: 'OWNER', rolAqui: 'OWNER', access: null as null | { permisos: string[] }, pantalla: vi.fn() }))

vi.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    user: { role: m.rolGlobal, venues: [{ id: 'v-a', slug: 'a', role: m.rolAqui, status: 'SUSPENDED' }] },
    allVenues: [],
    activeVenue: null,
    authorizeVenue: () => true,
    switchVenue: vi.fn(),
  }),
}))
vi.mock('./hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venue: { id: 'v-a', slug: 'a', name: 'A', status: 'SUSPENDED' },
    venueSlug: 'a',
    fullBasePath: '/venues/a',
    isLoading: false,
    hasVenueAccess: true,
  }),
}))
vi.mock('./hooks/use-access', () => ({ useAccess: () => ({ access: m.access, can: (p: string) => !!m.access?.permisos.includes(p) }) }))
vi.mock('./components/VenueSuspendedScreen', () => ({
  VenueSuspendedScreen: (props: unknown) => {
    m.pantalla(props)
    return null
  },
}))
vi.mock('./hooks/useInventoryWelcomeTour', () => ({ useInventoryWelcomeTourOrchestrator: () => {} }))
vi.mock('./hooks/useAutoLaunchPlatformWelcomeTour', () => ({ useAutoLaunchPlatformWelcomeTour: () => {} }))
vi.mock('./hooks/useHomeChecklistAutoMark', () => ({ useHomeChecklistAutoMark: () => {} }))
vi.mock('./hooks/useTourProgressSync', () => ({ useTourProgressSync: () => {} }))
vi.mock('./hooks/useDemoTour', () => ({ useDemoTour: () => {} }))
vi.mock('./hooks/useAtomicTourListener', () => ({ consumeAtomicTourReturnPath: () => null, usePeekAtomicTourCompletion: () => {} }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('./api', () => ({ default: {} }))

const MANDA = { permisos: ['venues:manage'] }
const NO_MANDA = { permisos: ['orders:read'] }

beforeEach(() => {
  m.pantalla.mockClear()
})

describe('sucursal suspendida: quién ve «Reactivar» y la fecha del plan', () => {
  it.each([
    ['dueño de la organización con puesto de cajero aquí', 'OWNER', 'CASHIER', MANDA, true],
    ['cajera aquí, administradora en otra', 'ADMIN', 'CASHIER', NO_MANDA, false],
    ['administradora aquí, cajera en otra', 'CASHIER', 'ADMIN', MANDA, true],
    ['el dueño, si sus permisos no cargan', 'OWNER', 'OWNER', null, true],
    ['la cajera, si sus permisos no cargan', 'CASHIER', 'CASHIER', null, false],
  ])('%s', (_caso, rolGlobal, rolAqui, access, manda) => {
    Object.assign(m, { rolGlobal, rolAqui, access })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Dashboard />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(m.pantalla).toHaveBeenLastCalledWith(expect.objectContaining({ canReactivate: manda, planVenueId: manda ? 'v-a' : undefined }))
  })
})
