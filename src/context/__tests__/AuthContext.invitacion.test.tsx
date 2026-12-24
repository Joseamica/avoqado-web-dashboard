import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

/**
 * hz:99e19f75:D15 — quien no tiene sucursales y sí una invitación, al entrar con su contraseña cae en su invitación y no en
 * «abrir un negocio». Corre el `AuthProvider` de verdad: su efecto de rutas también decide, no sólo la entrada.
 */
const h = vi.hoisted(() => ({ getAuthStatus: vi.fn(), login: vi.fn() }))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: () => h.getAuthStatus(),
  login: (d: unknown) => h.login(d),
}))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

import { AuthProvider, useAuth } from '../AuthContext'

const invitacion = (token: string) => ({ id: token, token, organizationName: 'Org', venueName: 'Sucursal' })
const sinSucursal = (role: string | null) => ({
  authenticated: true,
  user: { id: 'u1', role, venues: [], email: 'a@b.c', onboardingCompleted: false, wizardVersion: 2 },
})
const Entrar = () => {
  const { login } = useAuth()
  return <button onClick={() => login({ email: 'a@b.c', password: 'x' } as never)}>ENTRAR</button>
}
// Como en la app: el router de datos, con la pantalla de la invitación bajándose aparte. Mientras llega, la ruta sigue en /login.
const tarda = (Pantalla: () => ReactNode) => async () => {
  await new Promise(r => setTimeout(r, 60))
  return { Component: Pantalla }
}
const pintar = (ruta: string) => {
  const router = createMemoryRouter(
    [
      {
        element: (
          <AuthProvider>
            <Outlet />
          </AuthProvider>
        ),
        children: [
          { path: '/login', element: <Entrar /> },
          { path: '/invite/A', lazy: tarda(() => <div>INVITACIÓN A</div>) },
          { path: '/invite/B', lazy: tarda(() => <div>INVITACIÓN B</div>) },
          { path: '/venues/new', element: <div>ABRIR UN NEGOCIO</div> },
          { path: '/setup', element: <div>ALTA</div> },
        ],
      },
    ],
    { initialEntries: [ruta] },
  )
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}
const reposa = () => new Promise(r => setTimeout(r, 400))
const entrar = async (role: string | null) => {
  h.getAuthStatus.mockResolvedValue({ authenticated: false, user: null })
  h.login.mockImplementation(async () => {
    h.getAuthStatus.mockResolvedValue(sinSucursal(role))
    return { pendingInvitations: [invitacion('A')] }
  })
  await userEvent.click(await screen.findByText('ENTRAR'))
  await reposa()
}

beforeEach(() => {
  h.getAuthStatus.mockReset().mockResolvedValue({ authenticated: false, user: null })
  h.login.mockReset()
  localStorage.clear()
})

describe('entrar con contraseña teniendo una invitación pendiente', () => {
  it.each([
    ['invitada sin ningún puesto', null],
    ['dueña que dejó a medias su propia alta', 'OWNER'],
  ])('%s: cae en su invitación y ahí se queda', async (_, role) => {
    pintar('/login')
    await entrar(role)
    expect(screen.getByText('INVITACIÓN A')).toBeInTheDocument()
  })

  it('venía de la invitación B: gana la que abrió, aunque la A sea más nueva', async () => {
    pintar('/login?returnTo=/invite/B')
    await entrar(null)
    expect(screen.getByText('INVITACIÓN B')).toBeInTheDocument()
  })

  it.each([null, 'OWNER'])('con la sesión ya abierta (%s), abrir la liga de la invitación no la saca de ahí', async role => {
    h.getAuthStatus.mockResolvedValue(sinSucursal(role))
    pintar('/invite/B')
    await reposa()
    expect(screen.getByText('INVITACIÓN B')).toBeInTheDocument()
  })

  it('sin invitación sigue igual: a abrir un negocio', async () => {
    h.getAuthStatus.mockResolvedValue(sinSucursal(null))
    pintar('/login')
    await reposa()
    expect(screen.getByText('ABRIR UN NEGOCIO')).toBeInTheDocument()
  })
})
