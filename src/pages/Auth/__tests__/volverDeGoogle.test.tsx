/**
 * hz:99e19f75:D19 — en la página de Google la persona toca «Atrás» y el navegador restaura la pantalla tal como estaba (bfcache):
 * el botón seguía girando y apagado. Las tres pantallas y el `AuthProvider` son los REALES; sólo se simula la API.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthContext'
import InviteAccept from '@/pages/InviteAccept'
import SignupWizard from '@/pages/Auth/SignupWizard'
import { UserAuthForm } from '@/pages/Auth/components/UserAuthForm'
import api from '@/api'

const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/api', () => ({ __esModule: true, default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('react-i18next', () => {
  const translation = { t: (key: string) => key, i18n: { language: 'es' } }
  return { useTranslation: () => translation, Trans: () => null }
})
vi.mock('@/components/layouts/SetupWizardLayout', () => ({
  SetupWizardLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const INVITACION = {
  id: 'inv-1',
  email: 'persona@test.com',
  role: 'CASHIER',
  organizationName: 'Org que invita',
  venueName: 'Sucursal Centro',
  inviterName: 'La dueña',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  status: 'PENDING',
  userAlreadyHasPassword: false,
  requirePin: false,
}

const pedirLigaDeGoogle = vi.fn<(config?: object) => Promise<object>>()

async function abrir(ruta: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route
            element={
              <AuthProvider>
                <Outlet />
              </AuthProvider>
            }
          >
            <Route path="/login" element={<UserAuthForm />} />
            <Route path="/signup" element={<SignupWizard />} />
            <Route path="/invite/:token" element={<InviteAccept />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const boton = await screen.findByRole('button', { name: /continueWithGoogle/ })
  if (ruta === '/signup') await userEvent.click(screen.getByRole('checkbox'))
  return boton
}

const mostrarPagina = (persisted: boolean) => act(async () => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted })))

beforeEach(() => {
  sessionStorage.clear()
  window.location.hash = ''
  pedirLigaDeGoogle.mockReset().mockResolvedValue({ data: { authUrl: '#google' } })
  vi.mocked(api.get).mockImplementation(async (url: string, config?: object) => {
    if (url.endsWith('/auth/status')) return { data: { authenticated: false, user: null } }
    if (url.endsWith('/google/url')) return pedirLigaDeGoogle(config)
    return { data: INVITACION }
  })
})

describe.each(['/login', '/signup', '/invite/tok-1'])('Volver de Google con «Atrás» en %s', ruta => {
  it('🔴 el botón vuelve a servir, y sólo entonces: mientras sale a Google sigue apagado', async () => {
    const boton = await abrir(ruta)
    await userEvent.dblClick(boton)
    await waitFor(() => expect(window.location.hash).toBe('#google'))
    await mostrarPagina(false)
    expect(boton).toBeDisabled()
    expect(pedirLigaDeGoogle).toHaveBeenCalledTimes(1)

    // Lo que Google necesita si la persona regresa con «Adelante» y termina no se borra.
    const guardado = JSON.stringify(sessionStorage)
    await mostrarPagina(true)
    expect(boton).toBeEnabled()
    expect(boton.querySelector('.animate-spin')).toBeNull()
    expect(JSON.stringify(sessionStorage)).toBe(guardado)

    await userEvent.click(boton)
    expect(boton).toBeDisabled()
    expect(pedirLigaDeGoogle).toHaveBeenCalledTimes(2)
    if (ruta.startsWith('/invite')) expect(pedirLigaDeGoogle).toHaveBeenLastCalledWith({ params: { invitationToken: 'tok-1' } })
    await mostrarPagina(true)
    expect(boton).toBeEnabled()
    expect(toast).not.toHaveBeenCalled()
  })

  it('si no se pudo pedir la liga de Google, avisa y el botón vuelve a servir', async () => {
    pedirLigaDeGoogle.mockRejectedValue(new Error('Network Error'))
    const boton = await abrir(ruta)
    await userEvent.click(boton)
    await waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
    expect(boton).toBeEnabled()
  })
})
