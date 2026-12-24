/**
 * hz:99e19f75:D5 — quien dejó un alta propia a medias abre una invitación con su sesión iniciada.
 *
 * El `AuthProvider` y las pantallas son los REALES (el desvío lo hacía el proveedor, no la página); sólo se simula la API.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/context/AuthContext'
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

type Usuario = Record<string, unknown> & { venues: object[]; organizationMemberships?: object[] }
const ALTA_A_MEDIAS: Usuario = {
  id: 's-1',
  email: CORREO,
  role: 'OWNER',
  wizardVersion: 2,
  onboardingCompleted: false,
  venues: [VACIA],
  organizationMemberships: [{ organizationId: VACIA.organizationId, role: 'OWNER' }],
}
// Se registró y se fue antes de poner los datos de su negocio: todavía no nace su sucursal.
const ALTA_SIN_SUCURSAL: Usuario = { ...ALTA_A_MEDIAS, venues: [] }
const CON_SUCURSAL_ACTIVA: Usuario = { id: 's-1', email: CORREO, role: 'ADMIN', onboardingCompleted: true, venues: [OTRA_ACTIVA] }

/**
 * `cuenta` es quien inicia sesión con contraseña cuando se abrió sin sesión. `seCorta`: el SERVIDOR acepta pero su respuesta no
 * llega; con «y-la-sesion» tampoco llega la siguiente lectura de la sesión.
 */
function abrir(
  ruta: string,
  {
    sesion,
    cuenta,
    invitacion = {},
    seCorta,
    laQueInvita = LA_QUE_INVITA,
  }: { sesion?: Usuario; cuenta?: Usuario; invitacion?: object; seCorta?: 'aceptar' | 'y-la-sesion'; laQueInvita?: { role?: string } },
) {
  let actual = sesion ?? null
  let aceptada = false
  let sesionCaida = false
  mockedApi.get.mockImplementation(async (url: string) => {
    if (url.endsWith('/auth/status')) {
      if (sesionCaida) {
        sesionCaida = false
        throw new Error('Network Error')
      }
      const user =
        actual && aceptada
          ? {
              ...actual,
              venues: [...actual.venues, laQueInvita],
              organizationMemberships: [
                ...(actual.organizationMemberships ?? []),
                { organizationId: LA_QUE_INVITA.organizationId, role: laQueInvita.role === 'OWNER' ? 'OWNER' : 'MEMBER' },
              ],
            }
          : actual
      return { data: { authenticated: !!user, user } }
    }
    return { data: { ...INVITACION, ...invitacion } }
  })
  mockedApi.post.mockImplementation(async (url: string) => {
    if (url.endsWith('/accept')) {
      if (aceptada) throw { response: { status: 404, data: { message: 'Invitación no encontrada o ya utilizada' } } }
      aceptada = true
      sesionCaida = seCorta === 'y-la-sesion'
      if (seCorta) throw new Error('Network Error')
      return { data: { message: 'ok', user: { id: 's-1', organizationId: LA_QUE_INVITA.organizationId }, tokens: {} } }
    }
    if (url.endsWith('/auth/login')) actual = cuenta ?? null
    return { data: { isNewUser: false } }
  })

  const Donde = () => <output data-testid="ruta">{useLocation().pathname}</output>
  const Entrar = () => {
    const { login } = useAuth()
    return <button onClick={() => login({ email: CORREO, password: 'x' })}>entrar</button>
  }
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
            <Route path="/login" element={<Entrar />} />
            <Route path="/venues/:slug/*" element={null} />
            <Route path="*" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return queryClient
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

describe('La sucursal que invita todavía no está activada', () => {
  // La captura el equipo de Avoqado y se queda en ONBOARDING hasta aprobar sus documentos.
  const SIN_ACTIVAR = { ...LA_QUE_INVITA, status: 'ONBOARDING' }

  const CASOS = [
    ['CASHIER', 'con sucursal propia', ALTA_A_MEDIAS],
    ['OWNER', 'con sucursal propia', ALTA_A_MEDIAS],
    ['CASHIER', 'sin sucursal propia', ALTA_SIN_SUCURSAL],
    ['OWNER', 'sin sucursal propia', ALTA_SIN_SUCURSAL],
  ] as const

  it.each(CASOS)('🔴 invitada como %s, %s: entra a esa sucursal, no regresa a su alta', async (role, _, sesion) => {
    abrir('/invite/tok-1', { sesion, invitacion: { requirePin: false, role }, laQueInvita: { ...SIN_ACTIVAR, role } })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })

  const yaAceptada = (role: string, sesion: Usuario): Usuario => ({
    ...sesion,
    venues: [...sesion.venues, { ...SIN_ACTIVAR, role }],
    organizationMemberships: [
      ...sesion.organizationMemberships!,
      { organizationId: SIN_ACTIVAR.organizationId, role: role === 'OWNER' ? 'OWNER' : 'MEMBER' },
    ],
  })

  it.each(CASOS)('🔴 y al volver como %s, %s, tampoco', async (role, _, sesion) => {
    localStorage.setItem('avoqado_current_venue_slug', LA_QUE_INVITA.slug)
    abrir('/', { sesion: yaAceptada(role, sesion) })
    await caeEn('/venues/la-que-invita/home')
  })

  it.each(CASOS)('🔴 ni al iniciar sesión otra vez como %s, %s', async (role, _, sesion) => {
    localStorage.setItem('avoqado_current_venue_slug', LA_QUE_INVITA.slug)
    abrir('/login', { cuenta: yaAceptada(role, sesion) })
    await userEvent.click(await screen.findByRole('button', { name: 'entrar' }))
    await caeEn('/venues/la-que-invita/home')
  })
})

describe('Con la red mala', () => {
  const SIN_PIN = { sesion: ALTA_A_MEDIAS, invitacion: { requirePin: false } }
  const aceptadas = () => mockedApi.post.mock.calls.filter(([url]) => url.endsWith('/accept')).length

  it('🔴 mientras espera, el botón se apaga y dice que está aceptando: dos toques mandan uno', async () => {
    abrir('/invite/tok-1', SIN_PIN)
    await userEvent.dblClick(await botonDeAceptar())
    expect(screen.getByRole('button', { name: 'directAccept.accepting' })).toBeDisabled()
    expect(aceptadas()).toBe(1)
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 si se acepta pero la respuesta no llega, entra igual a la sucursal que invitó', async () => {
    localStorage.setItem('avoqado_current_venue_slug', VACIA.slug)
    abrir('/invite/tok-1', { ...SIN_PIN, seCorta: 'aceptar' })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 y si tampoco se pudo leer la sesión, puede volver a tocar y entra', async () => {
    const queryClient = abrir('/invite/tok-1', { ...SIN_PIN, seCorta: 'y-la-sesion' })
    await userEvent.click(await botonDeAceptar())
    await botonDeAceptar()
    // La sesión se vuelve a leer sola (al regresar a la pestaña): la sucursal ya aparece ANTES del segundo toque.
    await act(() => queryClient.refetchQueries({ queryKey: ['status'] }))
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })
})

describe('Quien crea su cuenta desde la invitación', () => {
  it('cae en la sucursal que la invitó', async () => {
    abrir('/invite/tok-1', {
      cuenta: CON_SUCURSAL_ACTIVA,
      invitacion: { firstName: 'Ana', lastName: 'Ruiz', requirePin: false },
    })
    await userEvent.type(await screen.findByLabelText(/^labels\.password/), 'Una-clave-2026')
    await userEvent.type(screen.getByLabelText(/^labels\.confirmPassword/), 'Una-clave-2026')
    await userEvent.click(screen.getByRole('button', { name: 'acceptButton' }))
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
  it('🔴 si la quitaron del otro negocio, regresa a su alta: la membresía de empleada se queda, su sucursal no', async () => {
    const otra = { organizationId: LA_QUE_INVITA.organizationId, role: 'MEMBER' }
    abrir('/', { sesion: { ...ALTA_A_MEDIAS, organizationMemberships: [...ALTA_A_MEDIAS.organizationMemberships!, otra] } })
    await caeEn('/setup')
  })

  it.each([ALTA_A_MEDIAS, ALTA_SIN_SUCURSAL])('un alta a medias sin invitación también va a /setup al iniciar sesión', async cuenta => {
    abrir('/login', { cuenta })
    await userEvent.click(await screen.findByRole('button', { name: 'entrar' }))
    await caeEn('/setup')
  })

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
