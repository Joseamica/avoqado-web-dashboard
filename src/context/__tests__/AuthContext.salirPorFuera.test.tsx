import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/**
 * La sesión terminó por fuera (otra pestaña, o venció): la página se recarga en la pantalla de entrar, como con un 401. Si sólo cambiaba de
 * pantalla, por debajo seguía viva: un lote mandaba el siguiente renglón y «Guardando…» se quedaba pegado (hz:dffff673:D9, Codex r19).
 */
const h = vi.hoisted(() => ({ getAuthStatus: vi.fn(), logout: vi.fn(), switchVenue: vi.fn() }))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: () => h.getAuthStatus(),
  logout: () => h.logout(),
  switchVenue: () => h.switchVenue(),
}))
vi.mock('@/services/impersonation.service', () => ({ default: { getStatus: async () => ({ isImpersonating: false }) } }))
vi.mock('@/pages/Account/components/SupportWhatsappCard', () => ({ SupportWhatsappCard: () => <p>AYUDA</p> }))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/features/master-catalog/use-master-catalog-access', () => ({
  useMasterCatalogAccess: () => ({ access: {}, isLoading: false, canRead: false, canMutateContent: false, reasonCode: 'NO' }),
}))

import { AuthProvider, useAuth } from '../AuthContext'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import SupportWhatsappPage from '@/pages/Account/SupportWhatsappPage'
import { guardados } from '@/api'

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
  const { logout, switchVenue } = useAuth()
  return (
    <>
      <button onClick={() => void logout()}>SALIR</button>
      <button onClick={() => void logout(undefined, { allDevices: true })}>SALIR DE TODOS</button>
      <button onClick={() => void switchVenue('centro')}>CAMBIAR</button>
    </>
  )
}
const recargar = vi.fn()
const ubicacionReal = window.location
let cliente: QueryClient
const abre = async (ruta = '/panel') => {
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
          { path: '/support/whatsapp', element: <SupportWhatsappPage /> },
          { path: '/invite/x', element: <input aria-label="PIN" /> },
          { path: '/receipts/public/x', element: <input aria-label="RFC" /> },
          { element: <ProtectedRoute />, children: [{ path: '/panel', element: <Panel /> }] },
        ],
      },
    ],
    { initialEntries: [ruta] },
  )
  render(
    <QueryClientProvider client={cliente}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}
const vuelveAPreguntar = (contesta: object | Error) =>
  act(async () => {
    if (contesta instanceof Error) h.getAuthStatus.mockRejectedValue(contesta)
    else h.getAuthStatus.mockResolvedValue(contesta)
    await cliente.refetchQueries({ queryKey: ['status'] })
    await new Promise(r => setTimeout(r, 20)) // TanStack avisa a las pantallas en el siguiente turno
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

// Codex código r20 #2: cambió su contraseña en otra pestaña y, al volver a la invitación, el PIN que ya había escrito estaba vacío.
it.each([
  ['/invite/x', 'PIN'],
  ['/receipts/public/x', 'RFC'], // Codex código r23: ahí el cliente llena sus datos para facturar
])('🔴 en una página pública (%s) no recarga: borraría lo escrito, y ahí no hay nada de la anterior', async (ruta, campo) => {
  h.getAuthStatus.mockResolvedValue(persona('a'))
  await abre(ruta)
  await screen.findByLabelText(campo)
  await vuelveAPreguntar(persona('a')) // ya se sabe quién es
  await vuelveAPreguntar(SIN_SESION)
  expect(recargar).not.toHaveBeenCalled()
})

// Codex código r20 #1: el cierre anterior seguía en camino y apagaba la recarga de quien ya había entrado.
it('🔴 el «Cerrar sesión» de antes sigue en camino, ya entró otra y su sesión termina por fuera: recarga', async () => {
  h.logout.mockReturnValue(new Promise(() => undefined))
  h.getAuthStatus.mockResolvedValue(persona('a'))
  const router = await abre()
  const salir = await screen.findByText('SALIR')
  await act(async () => salir.click())
  await screen.findByText('ENTRAR')
  await act(() => new Promise(r => setTimeout(r, 150))) // `queryClient.clear()` va a los 100 ms
  await vuelveAPreguntar(persona('b'))
  await act(() => router.navigate('/panel'))
  await screen.findByText('SALIR')
  await vuelveAPreguntar(SIN_SESION)
  expect(recargar).toHaveBeenCalledTimes(1)
})

// Codex código r21 #2: la recarga vivía en `ProtectedRoute` y estas dos se le escapaban; lo de antes seguía mandando al volver a entrar.
it('🔴 recarga también en la ayuda por WhatsApp, que cuida su propia entrada', async () => {
  h.getAuthStatus.mockResolvedValue(persona('a'))
  await abre('/support/whatsapp')
  await screen.findByText('AYUDA')
  await vuelveAPreguntar(SIN_SESION)
  expect(recargar).toHaveBeenCalledTimes(1)
})
it('🔴 recarga también con un cambio de sucursal a medias', async () => {
  h.getAuthStatus.mockResolvedValue(persona('a'))
  h.switchVenue.mockReturnValue(new Promise(() => undefined))
  await abre()
  const cambiar = await screen.findByText('CAMBIAR')
  await act(async () => cambiar.click())
  await waitFor(() => expect(h.switchVenue).toHaveBeenCalled())
  await vuelveAPreguntar(SIN_SESION)
  expect(recargar).toHaveBeenCalledTimes(1)
})

// Codex código r21 #1
it.each(['SALIR', 'SALIR DE TODOS'])('🔴 «%s» olvida lo pendiente al dejar la pantalla, no antes', async boton => {
  let contesta = () => {}
  h.logout.mockReturnValue(new Promise<void>(listo => (contesta = listo)))
  h.getAuthStatus.mockResolvedValue(persona('a'))
  const olvida = vi.spyOn(guardados, 'cerroSesion')
  await abre()
  const salir = await screen.findByText(boton)
  await act(async () => salir.click())
  if (boton === 'SALIR DE TODOS') expect(olvida).not.toHaveBeenCalled()
  await act(async () => contesta())
  await screen.findByText('ENTRAR')
  expect(olvida).toHaveBeenCalledTimes(1)
  expect(recargar).not.toHaveBeenCalled()
})
