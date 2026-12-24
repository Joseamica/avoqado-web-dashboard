/**
 * hz:99e19f75:D5 — quien dejó un alta propia a medias abre una invitación con su sesión iniciada.
 *
 * El `AuthProvider` y las pantallas son los REALES (el desvío lo hacía el proveedor, no la página); sólo se simula la API.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthContext'
import InviteAccept from '@/pages/InviteAccept'
import GoogleOAuthCallback from '@/pages/Auth/GoogleOAuthCallback'
import { reiniciarCanjesParaPruebas } from '@/lib/googleSignupIntent'
import { stashInviteToken } from '@/lib/pendingInvitation'
import api from '@/api'

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/api', () => ({ __esModule: true, default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('react-i18next', () => {
  const t = (key: string) => key
  const translation = { t, i18n: { language: 'es' } }
  return { useTranslation: () => translation }
})

const mockedApi = vi.mocked(api) as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> }

const CORREO = 'persona@test.com'
const INVITACION = {
  id: 'inv-1',
  email: CORREO,
  role: 'CASHIER',
  roleDisplayName: null,
  organizationName: 'Org que invita',
  venueName: 'Sucursal Centro',
  inviterName: 'La dueña',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  status: 'PENDING',
  firstName: null,
  lastName: null,
  userAlreadyHasPassword: false,
  existsInDifferentOrg: false,
  requirePin: true,
}

// Se llama igual que la que invita: quien abre un alta por error suele ponerle el nombre del negocio donde trabaja.
const VACIA = { id: 'v-vacia', slug: 'vacia', name: 'Sucursal Centro', organizationId: 'org-propia', role: 'OWNER', status: 'ONBOARDING' }
const LA_QUE_INVITA = {
  id: 'v-invita',
  slug: 'la-que-invita',
  name: 'Sucursal Centro',
  organizationId: 'org-invita',
  role: 'CASHIER',
  status: 'ACTIVE',
}
const OTRA_ACTIVA = { id: 'v-otra', slug: 'otra-activa', name: 'Otra', organizationId: 'org-otra', role: 'ADMIN', status: 'ACTIVE' }

type Usuario = Record<string, unknown> & { venues: object[] }
const ALTA_A_MEDIAS: Usuario = {
  id: 's-1',
  email: CORREO,
  role: 'OWNER',
  wizardVersion: 2,
  onboardingCompleted: false,
  venues: [VACIA],
}
const CON_SUCURSAL_ACTIVA: Usuario = { id: 's-1', email: CORREO, role: 'ADMIN', onboardingCompleted: true, venues: [OTRA_ACTIVA] }

/** `cuenta` es quien inicia sesión con contraseña cuando se abrió sin sesión. */
function abrir(ruta: string, { sesion, cuenta, invitacion = {} }: { sesion?: Usuario; cuenta?: Usuario; invitacion?: object }) {
  let actual = sesion ?? null
  let aceptada = false
  mockedApi.get.mockImplementation(async (url: string) => {
    if (url.endsWith('/auth/status')) {
      const user = actual && aceptada ? { ...actual, venues: [...actual.venues, LA_QUE_INVITA] } : actual
      return { data: { authenticated: !!user, user } }
    }
    return { data: { ...INVITACION, ...invitacion } }
  })
  mockedApi.post.mockImplementation(async (url: string) => {
    if (url.endsWith('/accept')) {
      aceptada = true
      return { data: { message: 'ok', user: { id: 's-1', organizationId: LA_QUE_INVITA.organizationId }, tokens: {} } }
    }
    if (url.endsWith('/auth/login')) actual = cuenta ?? null
    return { data: { isNewUser: false } }
  })

  const Donde = () => <output data-testid="ruta">{useLocation().pathname}</output>
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[ruta]}>
        <Donde />
        <Routes>
          <Route
            element={
              <AuthProvider>
                <Outlet />
              </AuthProvider>
            }
          >
            <Route path="/invite/:token" element={<InviteAccept />} />
            <Route path="/auth/google/callback" element={<GoogleOAuthCallback />} />
            <Route path="/venues/:slug/*" element={null} />
            <Route path="*" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const ruta = () => screen.getByTestId('ruta').textContent
const botonDeAceptar = () => screen.findByRole('button', { name: 'directAccept.acceptButton' })
const caeEn = (esperada: string) => waitFor(() => expect(ruta()).toBe(esperada), { timeout: 3000 })

beforeEach(() => {
  // El `localStorage` de src/test/setup.ts no guarda nada, y aquí la última sucursal usada es parte del caso.
  const guardado = new Map<string, string>()
  vi.mocked(localStorage.getItem).mockImplementation(k => guardado.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void guardado.set(k, v))
  sessionStorage.clear()
  reiniciarCanjesParaPruebas()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('Invitación abierta con un alta propia a medias', () => {
  it('🔴 con PIN: se queda en la invitación, acepta y cae en la sucursal que invitó, no en la suya vacía', async () => {
    localStorage.setItem('avoqado_current_venue_slug', VACIA.slug)
    abrir('/invite/tok-1', { sesion: ALTA_A_MEDIAS })

    const aceptar = await botonDeAceptar()
    expect(ruta()).toBe('/invite/tok-1')

    await userEvent.type(screen.getByLabelText('labels.pinRequired'), '4321')
    await userEvent.click(aceptar)

    expect(mockedApi.post).toHaveBeenCalledWith('/api/v1/invitations/tok-1/accept', { pin: '4321' })
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 sin PIN: igual', async () => {
    abrir('/invite/tok-1', { sesion: ALTA_A_MEDIAS, invitacion: { requirePin: false } })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 el alta que todavía no tiene ni sucursal tampoco la saca', async () => {
    abrir('/invite/tok-1', { sesion: { ...ALTA_A_MEDIAS, venues: [] } })
    await botonDeAceptar()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it('🔴 al volver de Google regresa a la invitación y ahí se queda', async () => {
    stashInviteToken('tok-1')
    abrir('/auth/google/callback?code=c-1&state=s-1', { sesion: ALTA_A_MEDIAS })
    await botonDeAceptar()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it('🔴 con la sesión de otro correo ve el aviso de que no coinciden', async () => {
    abrir('/invite/tok-1', { sesion: { ...ALTA_A_MEDIAS, email: 'otra@test.com' } })
    expect(await screen.findByText('emailMismatch.title')).toBeInTheDocument()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it('🔴 sin sesión y con contraseña: tras verificarla cae en la sucursal que invitó', async () => {
    abrir('/invite/tok-1', { cuenta: ALTA_A_MEDIAS, invitacion: { userAlreadyHasPassword: true, requirePin: false } })
    await userEvent.type(await screen.findByLabelText('labels.password'), 'mi-contrasena')
    await userEvent.click(screen.getByRole('button', { name: 'existingAccount.acceptButton' }))
    await caeEn('/venues/la-que-invita/home')
  })
})

describe('Invitación abierta por otras personas con sesión', () => {
  it('🔴 quien ya no tiene ninguna sucursal (y no es dueña) tampoco sale a /venues/new', async () => {
    abrir('/invite/tok-1', { sesion: { id: 's-1', email: CORREO, role: null, onboardingCompleted: false, venues: [] } })
    await botonDeAceptar()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it('🔴 quien ya trabaja en otra sucursal cae en la que la invitó, no en la última que usó', async () => {
    localStorage.setItem('avoqado_current_venue_slug', OTRA_ACTIVA.slug)
    abrir('/invite/tok-1', { sesion: CON_SUCURSAL_ACTIVA, invitacion: { requirePin: false } })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })
})

describe('Lo que no cambia', () => {
  it.each(['/', '/venues/vacia/home'])('un alta a medias sin invitación sigue yendo a /setup desde %s', async desde => {
    abrir(desde, { sesion: ALTA_A_MEDIAS })
    await caeEn('/setup')
  })

  it('quien no tiene sucursales ni invitación sigue yendo a /venues/new', async () => {
    abrir('/', { sesion: { id: 's-1', email: CORREO, role: null, venues: [] } })
    await caeEn('/venues/new')
  })

  it('quien tiene una sucursal activa entra a su panel', async () => {
    abrir('/', { sesion: CON_SUCURSAL_ACTIVA })
    await caeEn('/venues/otra-activa/home')
  })
})
