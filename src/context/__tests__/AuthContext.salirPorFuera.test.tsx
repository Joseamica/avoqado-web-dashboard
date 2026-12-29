import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * La sesión terminó por fuera (otra pestaña, o venció): la página se recarga en la pantalla de entrar, como con un 401. Si sólo cambiaba de
 * pantalla, por debajo seguía viva: un lote mandaba el siguiente renglón y «Guardando…» se quedaba pegado (hz:dffff673:D9, Codex r19).
 */
const h = vi.hoisted(() => ({ getAuthStatus: vi.fn(), logout: vi.fn() }))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: () => h.getAuthStatus(),
  logout: () => h.logout(),
}))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/features/master-catalog/use-master-catalog-access', () => ({
  useMasterCatalogAccess: () => ({ access: {}, isLoading: false, canRead: false, canMutateContent: false, reasonCode: 'NO' }),
}))

import { AuthProvider, useAuth } from '../AuthContext'
import { ProtectedRoute } from '@/routes/ProtectedRoute'

const SIN_SESION = { authenticated: false, user: null }
const CENTRO = {
  id: 'v1',
  name: 'centro',
  slug: 'centro',
  organizationId: 'o',
  organization: { id: 'o', name: 'Norte' },
  role: 'MANAGER',
  status: 'ACTIVE',
}
const persona = (id: string) => ({
  authenticated: true,
  user: { id, email: `${id}@b.c`, emailVerified: true, role: 'MANAGER', onboardingCompleted: true, venues: [CENTRO] },
  allVenues: [],
})
const Panel = () => {
  const { logout } = useAuth()
  return <button onClick={() => void logout()}>SALIR</button>
}
const recargar = vi.fn()
const ubicacionReal = window.location
let cliente: QueryClient
const abre = async () => {
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      {
        element: (
          <AuthProvider>
            <Outlet />
          </AuthProvider>
        ),
        children: [
          { path: '/login', element: <p>ENTRAR</p> },
          { element: <ProtectedRoute />, children: [{ path: '/panel', element: <Panel /> }] },
        ],
      },
    ],
    { initialEntries: ['/panel'] },
  )
  render(
    <QueryClientProvider client={cliente}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}
const vuelveAPreguntar = (contesta: object | Error) =>
  act(async () => {
    if (contesta instanceof Error) h.getAuthStatus.mockRejectedValue(contesta)
    else h.getAuthStatus.mockResolvedValue(contesta)
    await cliente.refetchQueries({ queryKey: ['status'] })
  })

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(window, 'location', { configurable: true, value: { ...ubicacionReal, reload: recargar } })
  h.logout.mockResolvedValue({})
})
afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: ubicacionReal }))

it('🔴 la sesión terminó por fuera: la página se recarga, una sola vez', async () => {
  h.getAuthStatus.mockResolvedValue(persona('a'))
  await abre()
  await screen.findByText('SALIR')
  await vuelveAPreguntar(SIN_SESION)
  await screen.findByText('ENTRAR')
  await vuelveAPreguntar(SIN_SESION)
  expect(recargar).toHaveBeenCalledTimes(1)
})

it('el botón «Cerrar sesión» no recarga, ni entonces ni al volver a preguntar: borraría lo que ya teclea para entrar', async () => {
  h.getAuthStatus.mockResolvedValue(persona('a'))
  await abre()
  const salir = await screen.findByText('SALIR')
  h.getAuthStatus.mockResolvedValue(SIN_SESION)
  await act(async () => salir.click())
  await screen.findByText('ENTRAR')
  await act(() => new Promise(r => setTimeout(r, 700))) // `isLoggingOutRef` se suelta a los 500 ms
  await vuelveAPreguntar(SIN_SESION)
  await waitFor(() => expect(h.logout).toHaveBeenCalledTimes(1))
  expect(recargar).not.toHaveBeenCalled()
})

it('no recarga si nunca hubo sesión, si el SERVIDOR falla o si sólo cambió la persona', async () => {
  h.getAuthStatus.mockResolvedValue(SIN_SESION)
  await abre()
  await screen.findByText('ENTRAR')
  await vuelveAPreguntar(SIN_SESION)
  await vuelveAPreguntar(persona('a'))
  await vuelveAPreguntar(new Error('503'))
  await vuelveAPreguntar(persona('b'))
  expect(recargar).not.toHaveBeenCalled()
})
