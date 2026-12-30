/**
 * hz:99e19f75:D5 — quien dejó un alta propia a medias abre una invitación con su sesión iniciada.
 *
 * El `AuthProvider` y las pantallas son los REALES (el desvío lo hacía el proveedor, no la página); sólo se simula la API.
 */
import { act, cleanup, configure, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import InviteAccept from '@/pages/InviteAccept'
import GoogleOAuthCallback from '@/pages/Auth/GoogleOAuthCallback'
import { aceptacionEnviada, olvidarAceptacion, recordarAceptacion } from '@/lib/pendingInvitation'
import { reiniciarCanjesParaPruebas } from '@/lib/googleSignupIntent'
import { stashInviteToken } from '@/lib/pendingInvitation'
import api from '@/api'

// En una máquina cargada, la primera búsqueda pasa del segundo que da Testing Library.
configure({ asyncUtilTimeout: 5_000 })

const avisos = vi.hoisted(() => [] as { title?: string; description?: string }[])
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: object) => void avisos.push(a) }) }))
const reconectar = vi.hoisted(() => vi.fn())
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ reconectar }) }))
const cerroSesion = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ __esModule: true, default: { get: vi.fn(), post: vi.fn() }, guardados: { cerroSesion } }))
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
 * `cuenta` es quien inicia sesión con contraseña cuando se abrió sin sesión. `seCorta`: el SERVIDOR acepta pero se pierden sus
 * primeras N respuestas, como diga `corte`. `noSeLeeLaSesion`: después de aceptar falla esa lectura una vez, así. `alAbrirNoSeLeyo`: falló la primera, la de abrir la página. `sesionVence`: tras el primer envío. `yaNoSirve`: la cancelaron o la aceptó otra persona. `google`: lo que contesta el SERVIDOR al volver de Google.
 */
function abrir(
  ruta: string,
  {
    sesion,
    cuenta,
    invitacion = {},
    seCorta = 0,
    corte = new Error('Network Error'),
    noSeLeeLaSesion,
    alAbrirNoSeLeyo = false,
    sesionVence = false,
    ligaUsada = false,
    yaNoSirve = false,
    laQueInvita = LA_QUE_INVITA,
    google = {},
    cambioFalla = false,
  }: {
    sesion?: Usuario
    cuenta?: Usuario
    invitacion?: object
    seCorta?: number
    corte?: unknown
    noSeLeeLaSesion?: () => unknown
    alAbrirNoSeLeyo?: boolean
    sesionVence?: boolean
    ligaUsada?: boolean
    yaNoSirve?: boolean
    laQueInvita?: { role?: string }
    google?: { rechazo?: string; entra?: Usuario; respuesta?: object }
    cambioFalla?: boolean
  },
) {
  let actual = sesion ?? null
  let aceptada = false
  mockedApi.get.mockImplementation(async (url: string) => {
    if (url.endsWith('/auth/status')) {
      if (!aceptada && alAbrirNoSeLeyo) throw { response: { status: 502, data: '<html>' } }
      if (aceptada) await new Promise(r => setTimeout(r, 30)) // que alcance a pintarse lo que se ve mientras
      if (aceptada && noSeLeeLaSesion) {
        const asi = noSeLeeLaSesion
        noSeLeeLaSesion = undefined
        return asi()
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
    if (url.endsWith('/google/url')) return { data: { authUrl: '#google' } }
    if (aceptada || ligaUsada) throw { response: { status: 404, data: {} } } // la liga ya se usó: volver a abrirla no sirve
    return { data: { ...INVITACION, ...invitacion } }
  })
  mockedApi.post.mockImplementation(async (url: string, datos?: { password?: string }) => {
    if (url.endsWith('/accept')) {
      if (aceptada && !datos?.password && !actual)
        throw { response: { status: 404, data: { message: 'Invitación no encontrada o ya utilizada' } } }
      if (yaNoSirve) throw { response: { status: 404, data: { message: 'Invitación no encontrada o ya utilizada' } } }
      aceptada = true // repetirla contesta lo mismo a quien ya la aceptó
      if (sesionVence) actual = null
      if (seCorta-- > 0) throw corte
      return { data: { message: 'ok', user: { id: 's-1', organizationId: LA_QUE_INVITA.organizationId }, tokens: {} } }
    }
    if (url.endsWith('/auth/login')) actual = cuenta ?? null
    if (url.endsWith('/auth/switch-venue') && cambioFalla) throw new Error('Network Error')
    if (url.includes('/auth/google/')) {
      if (google.rechazo) throw { response: { status: 403, data: { code: google.rechazo, message: 'motivo del servidor' } } }
      actual = google.entra ?? actual
      return { data: { isNewUser: false, ...google.respuesta } }
    }
    return { data: { isNewUser: false } }
  })

  const Donde = () => <output data-testid="ruta">{useLocation().pathname}</output>
  const Entrar = () => {
    const { login, loginWithGoogle, loginWithOneTap } = useAuth()
    return (
      <>
        <button onClick={() => login({ email: CORREO, password: 'x' })}>entrar</button>
        <button onClick={() => loginWithGoogle()}>entrar con Google</button>
        <button onClick={() => loginWithOneTap('credencial')}>un toque</button>
      </>
    )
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
const caeEn = (esperada: string) => waitFor(() => expect(ruta()).toBe(esperada), { timeout: 4500 })

beforeEach(() => {
  avisos.length = 0
  mockedApi.post.mockClear()
  // El `localStorage` de src/test/setup.ts no guarda nada, y aquí la última sucursal usada es parte del caso.
  const guardado = new Map<string, string>()
  vi.mocked(localStorage.getItem).mockImplementation(k => guardado.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void guardado.set(k, v))
  sessionStorage.clear()
  for (const t of ['tok-1', 'tok-2']) olvidarAceptacion(t)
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

    expect(mockedApi.post).toHaveBeenCalledWith('/api/v1/invitations/tok-1/accept', { pin: '4321' }, { timeout: 10_000 })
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

describe('Ya trabaja en otra sucursal del mismo negocio que se llama igual', () => {
  const HOMONIMA = { ...LA_QUE_INVITA, id: 'v-homonima', slug: 'homonima' }
  const EMPLEADA: Usuario = { id: 's-1', email: CORREO, role: 'CASHIER', onboardingCompleted: true, venues: [HOMONIMA] }
  const INVITACION = { requirePin: false, venueId: LA_QUE_INVITA.id }

  it('🔴 con su sesión abierta entra a la que invitó', async () => {
    abrir('/invite/tok-1', { sesion: EMPLEADA, invitacion: INVITACION })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 con su contraseña, igual', async () => {
    abrir('/invite/tok-1', { cuenta: EMPLEADA, invitacion: { ...INVITACION, userAlreadyHasPassword: true } })
    await userEvent.type(await screen.findByLabelText('labels.password'), 'mi-contrasena')
    await userEvent.click(screen.getByRole('button', { name: 'existingAccount.acceptButton' }))
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 la invitan desde la suya a todas y se pierden las respuestas: gana la otra y entra a la suya', async () => {
    abrir('/invite/tok-1', { sesion: EMPLEADA, invitacion: { ...INVITACION, venueId: HOMONIMA.id }, seCorta: 1 })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/homonima/home')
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
    abrir('/invite/tok-1', { ...SIN_PIN, seCorta: 1 })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })

  // hz:dffff673:D3. Las tres puertas: con la sesión abierta, con su contraseña y creando la cuenta.
  const conSuContrasena = async () => {
    await userEvent.type(await screen.findByLabelText('labels.password'), 'mi-contrasena')
    return screen.getByRole('button', { name: 'existingAccount.acceptButton' })
  }
  const creandoLaCuenta = async () => {
    await userEvent.type(await screen.findByLabelText(/^labels\.password/), 'Una-clave-2026')
    await userEvent.type(screen.getByLabelText(/^labels\.confirmPassword/), 'Una-clave-2026')
    return screen.getByRole('button', { name: 'acceptButton' })
  }
  const PUERTAS = [
    ['con la sesión abierta', SIN_PIN, botonDeAceptar],
    ['con su contraseña', { cuenta: ALTA_A_MEDIAS, invitacion: { userAlreadyHasPassword: true, requirePin: false } }, conSuContrasena],
    [
      'creando la cuenta',
      { cuenta: CON_SUCURSAL_ACTIVA, invitacion: { firstName: 'Ana', lastName: 'Ruiz', requirePin: false } },
      creandoLaCuenta,
    ],
  ] as const
  const errores = () => avisos.filter(a => a.title === 'common:error').map(a => a.description)

  const CORTES = [
    ['se corta la conexión', new Error('Network Error')],
    ['no contesta a tiempo', Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' })],
    ['contesta el intermediario con 502', { response: { status: 502, data: '<html>' } }],
  ] as const
  const envios = () => mockedApi.post.mock.calls.filter(([url]) => String(url).endsWith('/accept')).length

  describe.each(PUERTAS)('🔴 %s', (_puerta, opciones, boton) => {
    it.each(CORTES)('%s una vez: se manda otra vez sola y entra sin ver ningún error', async (_n, corte) => {
      abrir('/invite/tok-1', { ...opciones, seCorta: 1, corte })
      await userEvent.click(await boton())
      await caeEn('/venues/la-que-invita/home')
      expect(errores()).toEqual([])
      expect(envios()).toBe(2)
    })

    it.each(CORTES)('%s dos veces, y vence mientras tanto: pide revisar la conexión y al tocar otra vez entra', async (_n, corte) => {
      const vence = { expiresAt: new Date(Date.now() + 900).toISOString() }
      abrir('/invite/tok-1', { ...opciones, invitacion: { ...opciones.invitacion, ...vence }, seCorta: 2, corte })
      await userEvent.click(await boton())
      await waitFor(() => expect([...errores(), screen.queryByText('errors.loadError')?.textContent]).toContain('errors.loadError'), {
        timeout: 3000,
      })
      expect(ruta()).toBe('/invite/tok-1')

      await userEvent.click(screen.getByRole('button', { name: /acceptButton$/ }))
      await caeEn('/venues/la-que-invita/home')
    })
  })

  // Esta puerta es sólo de quien no tiene contraseña: su salida es Google, que reconoce la invitación que ya aceptó.
  it('🔴 ya trabaja en otra y el SERVIDOR perdió su sesión justo ahí: no dice «aceptada» ni se va, y le queda Google', async () => {
    abrir('/invite/tok-1', {
      sesion: CON_SUCURSAL_ACTIVA,
      invitacion: { requirePin: false },
      noSeLeeLaSesion: () => ({ data: { authenticated: false, user: null } }),
    })
    await userEvent.click(await botonDeAceptar())
    await waitFor(() => expect(errores()).toEqual(['errors.loadError']))
    expect(avisos.map(a => a.title)).toEqual(['common:error'])
    expect(await screen.findByRole('button', { name: /google/i })).toBeEnabled()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it('🔴 ya trabaja en otra y no se pudo leer la nueva: no dice «aceptada» ni abre la otra, y otro toque entra', async () => {
    abrir('/invite/tok-1', {
      sesion: CON_SUCURSAL_ACTIVA,
      invitacion: { requirePin: false },
      noSeLeeLaSesion: () => Promise.reject(new Error('Network Error')),
    })
    const aceptar = await botonDeAceptar()
    await userEvent.click(aceptar)
    await waitFor(() => expect(errores()).toEqual(['errors.loadError']))
    expect(avisos.map(a => a.title)).toEqual(['common:error'])
    expect(ruta()).toBe('/invite/tok-1')

    await userEvent.click(aceptar)
    await caeEn('/venues/la-que-invita/home')
  })

  it.each([
    ['y la segunda sí', undefined],
    ['ni la segunda', () => Promise.reject(new Error('Network Error'))],
  ])('🔴 no se pudo leer la sesión al abrir la página, %s: no se desmonta a media aceptación', async (_n, noSeLeeLaSesion) => {
    abrir('/invite/tok-1', {
      cuenta: ALTA_A_MEDIAS,
      invitacion: { userAlreadyHasPassword: true, requirePin: false },
      alAbrirNoSeLeyo: true,
      seCorta: 1,
      noSeLeeLaSesion,
    })
    await userEvent.click(await conSuContrasena())
    if (noSeLeeLaSesion) {
      await userEvent.click(await screen.findByRole('button', { name: /retry/ }, { timeout: 3000 }))
    }
    await caeEn('/venues/la-que-invita/home')
    expect(screen.queryByText('invalidTitle')).toBeNull()
  })

  it('🔴 no se pudo leer al abrir que seguía la sesión de otra persona: entra con la suya, no con la de ella', async () => {
    abrir('/invite/tok-1', {
      sesion: { ...CON_SUCURSAL_ACTIVA, id: 's-ajena', email: 'otra@test.mx' },
      cuenta: ALTA_A_MEDIAS,
      invitacion: { userAlreadyHasPassword: true, requirePin: false },
      alAbrirNoSeLeyo: true,
    })
    await userEvent.click(await conSuContrasena())
    await caeEn('/venues/la-que-invita/home')
    expect(mockedApi.post).toHaveBeenCalledWith(
      '/api/v1/dashboard/auth/login',
      expect.objectContaining({ email: CORREO }),
      expect.anything(),
    )
  })

  it('🔴 el navegador no tiene espacio para recordar la sucursal: entra igual', async () => {
    abrir('/invite/tok-1', SIN_PIN)
    const aceptar = await botonDeAceptar()
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException('lleno', 'QuotaExceededError')
    })
    await userEvent.click(aceptar)
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 ya venía en camino una lectura de antes de aceptar: no la usa, y abre la que la invitó', async () => {
    const queryClient = abrir('/invite/tok-1', { sesion: CON_SUCURSAL_ACTIVA, invitacion: { requirePin: false } })
    const aceptar = await botonDeAceptar()
    const deAntes = { authenticated: true, user: CON_SUCURSAL_ACTIVA }
    void queryClient
      .fetchQuery({ queryKey: ['status'], staleTime: 0, queryFn: () => new Promise(r => setTimeout(() => r(deAntes), 800)) })
      .catch(() => {})
    await userEvent.click(aceptar)
    await caeEn('/venues/la-que-invita/home')
    expect(mockedApi.get).toHaveBeenLastCalledWith('/api/v1/dashboard/auth/status', expect.objectContaining({ timeout: 10_000 }))
  })

  describe('🔴 la página pierde el hilo después de mandarla: retoma, nunca dice «ya se usó»', () => {
    const DOS_PERDIDAS = { cuenta: ALTA_A_MEDIAS, invitacion: { userAlreadyHasPassword: true, requirePin: false }, seCorta: 2 }
    const perderLasDos = async () => {
      await userEvent.click(await conSuContrasena())
      expect(await screen.findByText('errors.loadError', undefined, { timeout: 3000 })).toBeInTheDocument()
    }

    it('vuelve el internet y el panel relee la sesión solo: el formulario y lo escrito siguen ahí', async () => {
      const queryClient = abrir('/invite/tok-1', { ...DOS_PERDIDAS, alAbrirNoSeLeyo: true })
      await perderLasDos()
      mockedApi.get.mockImplementation(() => new Promise(() => {})) // la relectura no contesta nunca
      act(() => void queryClient.refetchQueries({ queryKey: ['status'] }))
      await new Promise(res => setTimeout(res, 100))
      expect(screen.getByLabelText('labels.password')).toHaveValue('mi-contrasena')
      expect(screen.getByRole('button', { name: 'existingAccount.acceptButton' })).toBeEnabled()
    })

    it('se va a iniciar sesión y vuelve: termina sola y entra a la que la invitó', async () => {
      abrir('/invite/tok-1', { cuenta: ALTA_A_MEDIAS, invitacion: { firstName: 'Ana', lastName: 'Ruiz', requirePin: false }, seCorta: 2 })
      await userEvent.click(await creandoLaCuenta())
      await waitFor(() => expect(errores()).toEqual(['errors.loadError']), { timeout: 3000 })
      await userEvent.click(screen.getByRole('button', { name: 'loginHere' }))
      await userEvent.click(await screen.findByRole('button', { name: 'entrar' }))
      await caeEn('/venues/la-que-invita/home')
      expect(screen.queryByText('invalidTitle')).toBeNull()
      expect(sessionStorage.getItem('avoqado_invitacion_enviada')).toBeNull()
    })

    it('nunca guarda la contraseña ni el PIN', async () => {
      abrir('/invite/tok-1', DOS_PERDIDAS)
      await perderLasDos()
      expect(sessionStorage.getItem('avoqado_invitacion_enviada')).toContain('tok-1')
      expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/mi-contrasena/)
      expect(sessionStorage.getItem('avoqado_invitacion_enviada')).not.toMatch(/mi-contrasena|4321/)
    })

    it('su sesión venció entre los dos envíos: lo dice, no «ya utilizada»', async () => {
      abrir('/invite/tok-1', { ...SIN_PIN, seCorta: 1, sesionVence: true })
      await userEvent.click(await botonDeAceptar())
      await waitFor(() => expect(errores()).toEqual(['errors.sessionLost']), { timeout: 3000 })
      expect(await screen.findByRole('button', { name: /google/i })).toBeEnabled()
      // Su cuenta no tiene contraseña: inventar una aquí acababa en «ya utilizada»
      expect(screen.queryByText('orCreatePassword')).toBeNull()
      expect(screen.getByLabelText(/labels\.confirmPassword/)).not.toBeVisible()
    })

    const MANDADA = { ...INVITACION, requirePin: false, userAlreadyHasPassword: true }

    it('retomada con su contraseña: termina UNA vez, no dos', async () => {
      recordarAceptacion('tok-1', MANDADA)
      abrir('/invite/tok-1', { cuenta: ALTA_A_MEDIAS, ligaUsada: true })
      await userEvent.click(await conSuContrasena())
      await caeEn('/venues/la-que-invita/home')
      const veces = (fin: string) => mockedApi.post.mock.calls.filter(([url]) => String(url).endsWith(fin)).length
      expect([veces('/accept'), veces('/auth/switch-venue')]).toEqual([1, 1])
    })

    it('se fue de la página y la respuesta llega tarde: no la mueve, no inicia sesión ni borra la de otra persona', async () => {
      abrir('/invite/tok-1', { cuenta: ALTA_A_MEDIAS, invitacion: { firstName: 'Ana', lastName: 'Ruiz', requirePin: false } })
      const boton = await creandoLaCuenta()
      const contesta = mockedApi.post.getMockImplementation() as (url: string, datos?: object) => Promise<unknown>
      let soltar!: () => void
      const tarde = new Promise<void>(res => (soltar = res))
      mockedApi.post.mockImplementation(async (url: string, datos?: object) => {
        if (url.endsWith('/accept')) await tarde
        return contesta(url, datos)
      })
      await userEvent.click(boton)
      await userEvent.click(screen.getByRole('button', { name: 'loginHere' }))
      recordarAceptacion('tok-2', MANDADA)
      soltar()
      await new Promise(res => setTimeout(res, 1300))
      expect(ruta()).toBe('/login')
      expect(mockedApi.post.mock.calls.map(([url]) => url)).not.toContain('/api/v1/dashboard/auth/login')
      expect(aceptacionEnviada('tok-2')).not.toBeNull()
    })

    it('la rechazaron de forma clara (409): no queda nada que retomar', async () => {
      abrir('/invite/tok-1', DOS_PERDIDAS)
      const boton = await conSuContrasena()
      mockedApi.post.mockRejectedValue({ response: { status: 409, data: { message: 'Tu acceso cambió' } } })
      await userEvent.click(boton)
      expect(await screen.findByText('Tu acceso cambió')).toBeInTheDocument()
      expect(aceptacionEnviada('tok-1')).toBeNull()
    })

    it('la pestaña no tiene espacio para recordarla: se va a iniciar sesión, vuelve y entra igual', async () => {
      const lleno = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('lleno', 'QuotaExceededError')
      })
      abrir('/invite/tok-1', { cuenta: ALTA_A_MEDIAS, invitacion: { firstName: 'Ana', lastName: 'Ruiz', requirePin: false }, seCorta: 2 })
      await userEvent.click(await creandoLaCuenta())
      await waitFor(() => expect(errores()).toEqual(['errors.loadError']), { timeout: 3000 })
      await userEvent.click(screen.getByRole('button', { name: 'loginHere' }))
      await userEvent.click(await screen.findByRole('button', { name: 'entrar' }))
      await caeEn('/venues/la-que-invita/home')
      lleno.mockRestore()
    })

    it('«Cerrar sesión y continuar» sin poder cerrarla: lo dice y no presume que se cerró', async () => {
      abrir('/invite/tok-1', { sesion: { ...CON_SUCURSAL_ACTIVA, email: 'otra@test.mx' } })
      const boton = await screen.findByRole('button', { name: /emailMismatch\.logoutAndContinue/ })
      mockedApi.post.mockRejectedValue(new Error('Network Error'))
      await userEvent.click(boton)
      await waitFor(() => expect(errores()).toEqual(['errors.loadError']))
      expect(JSON.stringify(avisos)).not.toContain('emailMismatch.loggedOut')
      expect(screen.getByText('emailMismatch.title')).toBeInTheDocument()
      expect(cerroSesion).not.toHaveBeenCalled()
    })

    // Codex código r22 #3 de hz:dffff673:D9
    it('🔴 «Cerrar sesión y continuar»: lo que esa cuenta tenía por confirmar se olvida, como con cualquier «Cerrar sesión»', async () => {
      abrir('/invite/tok-1', { sesion: { ...CON_SUCURSAL_ACTIVA, email: 'otra@test.mx' } })
      const boton = await screen.findByRole('button', { name: /emailMismatch\.logoutAndContinue/ })
      mockedApi.post.mockResolvedValue({ data: {} })
      await userEvent.click(boton)
      await waitFor(() => expect(cerroSesion).toHaveBeenCalledTimes(1))
    })

    // Todos los rechazos del SERVIDOR al aceptar, tras un envío sin respuesta: en la repetición sola y al tocar otra vez.
    const SE_OLVIDA = { 400: false, 401: false, 403: false, 404: true, 409: true, 410: true, 429: false }
    const CASOS = Object.entries(SE_OLVIDA).flatMap(([status, seOlvida]) =>
      [1, 2].map(perdidas => ({ status: Number(status), seOlvida, perdidas })),
    )
    it.each(CASOS)('se pierden $perdidas y luego $status: ¿se olvida? $seOlvida', async ({ status, seOlvida, perdidas }) => {
      abrir('/invite/tok-1', DOS_PERDIDAS)
      const boton = await conSuContrasena()
      let van = 0
      mockedApi.post.mockImplementation(async () => {
        if (van++ < perdidas) throw new Error('Network Error')
        throw { response: { status, data: { message: 'Rechazo claro' } } }
      })
      await userEvent.click(boton)
      if (perdidas === 2) {
        expect(await screen.findByText('errors.loadError', undefined, { timeout: 3000 })).toBeInTheDocument()
        await userEvent.click(screen.getByRole('button', { name: 'existingAccount.acceptButton' }))
      }
      expect(await screen.findByText('Rechazo claro', undefined, { timeout: 3000 })).toBeInTheDocument()
      expect(aceptacionEnviada('tok-1') === null).toBe(seOlvida)
    })

    it('se pierde una, el PIN está ocupado, sale y la cancelan: al volver no le inventa una cuenta', async () => {
      abrir('/invite/tok-1', { cuenta: ALTA_A_MEDIAS, invitacion: { firstName: 'Ana', lastName: 'Ruiz', requirePin: false } })
      const boton = await creandoLaCuenta()
      let van = 0
      const contesta = mockedApi.post.getMockImplementation() as (url: string) => Promise<unknown>
      mockedApi.post.mockImplementation(async (url: string) => {
        if (!url.endsWith('/accept')) return contesta(url)
        if (van++ < 1) throw new Error('Network Error')
        throw { response: { status: 409, data: { message: 'PIN no disponible' } } }
      })
      await userEvent.click(boton)
      await waitFor(() => expect(van).toBe(2), { timeout: 3000 })
      const lee = mockedApi.get.getMockImplementation() as (url: string) => Promise<unknown>
      mockedApi.get.mockImplementation(async (url: string) => {
        if (url.includes('/invitations/')) throw { response: { status: 404, data: {} } }
        return lee(url)
      })
      await userEvent.click(screen.getByRole('button', { name: 'loginHere' }))
      await userEvent.click(await screen.findByRole('button', { name: 'entrar' }))
      expect(await screen.findByText('invalidTitle')).toBeInTheDocument()
      expect(screen.queryByText('existingAccount.title')).toBeNull()
    })

    it('el rechazo de un envío viejo llega después de mandar otro: no borra el nuevo', () => {
      const olvidarElViejo = recordarAceptacion('tok-1', MANDADA)
      const olvidarElNuevo = recordarAceptacion('tok-1', MANDADA)
      olvidarElViejo()
      expect(aceptacionEnviada('tok-1')).not.toBeNull()
      olvidarElNuevo()
      expect(aceptacionEnviada('tok-1')).toBeNull()
    })

    it('con su sesión pierde las dos y después se le vence: sólo le ofrece volver a entrar', async () => {
      const queryClient = abrir('/invite/tok-1', { ...SIN_PIN, seCorta: 2 })
      await userEvent.click(await botonDeAceptar())
      await waitFor(() => expect(errores()).toEqual(['errors.loadError']), { timeout: 3000 })
      act(() => void queryClient.setQueryData(['status'], { authenticated: false, user: null }))
      expect(await screen.findByRole('button', { name: /google/i })).toBeEnabled()
      expect(screen.queryByText('orCreatePassword')).toBeNull()
    })

    it('la mandó, no llegó y la cancelaron: al retomarla dice que ya no sirve, y no se queda recordada', async () => {
      sessionStorage.setItem(
        'avoqado_invitacion_enviada',
        JSON.stringify({ token: 'tok-1', invitacion: { ...INVITACION, requirePin: false } }),
      )
      abrir('/invite/tok-1', { sesion: ALTA_A_MEDIAS, yaNoSirve: true, ligaUsada: true })
      expect(await screen.findByText('invalidTitle')).toBeInTheDocument()
      expect(sessionStorage.getItem('avoqado_invitacion_enviada')).toBeNull()
    })
  })

  it('🔴 la cancelaron y mientras tanto ganó otra sucursal que se llama igual: no dice «aceptada»', async () => {
    const queryClient = abrir('/invite/tok-1', { ...SIN_PIN, yaNoSirve: true })
    const aceptar = await botonDeAceptar()
    const HOMONIMA = { ...LA_QUE_INVITA, id: 'v-homonima', slug: 'homonima' }
    act(() =>
      queryClient.setQueryData(['status'], {
        authenticated: true,
        user: { ...ALTA_A_MEDIAS, venues: [...ALTA_A_MEDIAS.venues, HOMONIMA] },
      }),
    )
    await userEvent.click(aceptar)
    await waitFor(() => expect(avisos.map(a => a.title)).toEqual(['common:error']))
    expect(avisos[0].description).toBe('Invitación no encontrada o ya utilizada')
    expect(ruta()).toBe('/invite/tok-1')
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

  it('🔴 aceptar una invitación abre la sucursal que invitó, no el panel de quien ya es dueña de varias', async () => {
    const DUENA_DE_VARIAS = {
      ...CON_SUCURSAL_ACTIVA,
      role: 'OWNER',
      businessPanel: { entry: { kind: 'ALL' }, organizations: [] },
      venues: [{ ...OTRA_ACTIVA, role: 'OWNER' }],
    }
    abrir('/invite/tok-1', { sesion: DUENA_DE_VARIAS, invitacion: { requirePin: false } })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 y si es una marca blanca sin Inicio, en la primera pantalla de su menú', async () => {
    const config = { enabledFeatures: [], navigation: { items: [{ featureCode: 'SERIALIZED_STOCK', order: 1 }] } }
    const modules = [{ enabled: true, module: { code: 'WHITE_LABEL_DASHBOARD' }, config }]
    const laQueInvita = { ...LA_QUE_INVITA, modules }
    abrir('/invite/tok-1', { sesion: CON_SUCURSAL_ACTIVA, invitacion: { requirePin: false }, laQueInvita })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/wl/venues/la-que-invita/stock')
  })

  // hz:99e19f75:D15. Aceptar no toca la sesión: seguía siendo la del otro negocio y «Menú» o la ficha daban 404 hasta volver a entrar.
  // La conexión en vivo tampoco se enteraba: se reabre DESPUÉS del cambio, con las cookies nuevas.
  it('🔴 la sesión se cambia a la sucursal que invitó antes de entrar', async () => {
    abrir('/invite/tok-1', { sesion: CON_SUCURSAL_ACTIVA, invitacion: { requirePin: false } })
    await userEvent.click(await botonDeAceptar())
    await waitFor(() => expect(reconectar).toHaveBeenCalledOnce())
    const cambio = mockedApi.post.mock.calls.findIndex(([url]) => url === '/api/v1/dashboard/auth/switch-venue')
    // Con tope: si nunca contesta, no se queda en «Aceptando…».
    expect(mockedApi.post.mock.calls[cambio].slice(1)).toEqual([{ venueId: LA_QUE_INVITA.id }, { timeout: 20_000, deFondo: true }])
    expect(mockedApi.post.mock.invocationCallOrder[cambio]).toBeLessThan(reconectar.mock.invocationCallOrder[0])
    await caeEn('/venues/la-que-invita/home')
  })

  it('si ese cambio falla, entra igual: la invitación ya quedó aceptada', async () => {
    abrir('/invite/tok-1', { sesion: CON_SUCURSAL_ACTIVA, invitacion: { requirePin: false }, cambioFalla: true })
    await userEvent.click(await botonDeAceptar())
    await caeEn('/venues/la-que-invita/home')
    expect(reconectar).not.toHaveBeenCalled()
  })
})

// hz:99e19f75:D8. Con PIN, Google no puede terminar la invitación de quien todavía no tiene cuenta: el SERVIDOR contesta 403.
describe('«Continuar con Google» desde la invitación', () => {
  const DESDE_LA_INVITACION = ['/invite/tok-1', 'continueWithGoogle'] as const
  const DESDE_INICIA_SESION_AQUI = ['/login?returnTo=%2Finvite%2Ftok-1', 'entrar con Google'] as const
  const DESDE_EL_LOGIN = ['/login', 'entrar con Google'] as const

  async function irAGoogleYVolver([desde, boton]: readonly [string, string], vuelta: string, opciones: Parameters<typeof abrir>[1] = {}) {
    window.location.hash = ''
    abrir(desde, {})
    await userEvent.click(await screen.findByRole('button', { name: boton }))
    await waitFor(() => expect(window.location.hash).toBe('#google'))
    cleanup() // Google es otra página: al volver sólo queda lo guardado en la pestaña.
    abrir(`/auth/google/callback?${vuelta}`, opciones)
  }

  it.each([
    ['pide PIN', DESDE_LA_INVITACION, 'code=c-1&state=s-1', 'INVITACION_PIDE_PIN', 'auth.google.invitePin'],
    [
      'pide PIN y entró por «Inicia sesión aquí»',
      DESDE_INICIA_SESION_AQUI,
      'code=c-1&state=s-1',
      'INVITACION_PIDE_PIN',
      'auth.google.invitePin',
    ],
    ['eligió otro correo, sin cuenta', DESDE_LA_INVITACION, 'code=c-1&state=s-1', 'INVITACION_NO_VALIDA', 'auth.google.inviteOtherAccount'],
    ['otro rechazo', DESDE_LA_INVITACION, 'code=c-1&state=s-1', 'OTRO', 'motivo del servidor'],
    ['canceló en Google', DESDE_LA_INVITACION, 'error=access_denied', undefined, 'auth.google.cancelled'],
  ])(
    '🔴 %s: regresa a su invitación, con el formulario para terminarla y un aviso que sirve ahí',
    async (_, desde, vuelta, rechazo, aviso) => {
      avisos.length = 0
      await irAGoogleYVolver(desde, vuelta, { google: { rechazo } })
      await waitFor(() => expect(avisos[avisos.length - 1]?.description).toBe(aviso))
      expect(await screen.findByLabelText('labels.pinRequired')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'acceptButton' })).toBeInTheDocument()
      expect(ruta()).toBe('/invite/tok-1')
      expect(sessionStorage).toHaveLength(0) // nada se queda para el siguiente inicio de sesión
    },
  )

  it('control: en un inicio de sesión normal el aviso sigue siendo el del SERVIDOR («Ábrela desde su correo»)', async () => {
    avisos.length = 0
    await irAGoogleYVolver(DESDE_EL_LOGIN, 'code=c-1&state=s-1', { google: { rechazo: 'INVITACION_PIDE_PIN' } })
    await waitFor(() => expect(avisos[avisos.length - 1]?.description).toBe('motivo del servidor'))
    await caeEn('/login')
  })

  // La borraron con la invitación viva: Google le crea la cuenta sin sucursal y la invitación sigue esperando su PIN.
  const SIN_SUCURSAL: Usuario = { id: 's-1', email: CORREO, role: 'VIEWER', venues: [] }
  const ESPERA_SU_PIN = { entra: SIN_SUCURSAL, respuesta: { isNewUser: true, pendingInvitations: [{ token: 'tok-1' }] } }

  it.each([
    ['desde la invitación', DESDE_LA_INVITACION],
    ['desde un inicio de sesión normal', DESDE_EL_LOGIN],
  ])('🔴 la cuenta recién creada que espera su PIN va a ponerlo, no a crear una sucursal (%s)', async (_, desde) => {
    await irAGoogleYVolver(desde, 'code=c-1&state=s-1', { google: ESPERA_SU_PIN })
    await botonDeAceptar()
    expect(screen.getByLabelText('labels.pinRequired')).toBeInTheDocument()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it('sin PIN, Google ya la dejó aceptada: entra a su panel y no reabre la liga usada', async () => {
    await irAGoogleYVolver(DESDE_LA_INVITACION, 'code=c-1&state=s-1', {
      google: { entra: { ...SIN_SUCURSAL, venues: [LA_QUE_INVITA] }, respuesta: { isNewUser: true } },
    })
    await caeEn('/venues/la-que-invita/home')
  })

  it('🔴 al entrar, el título del aviso es el del panel y no el del SERVIDOR, que viene en inglés', async () => {
    avisos.length = 0
    await irAGoogleYVolver(DESDE_EL_LOGIN, 'code=c-1&state=s-1', {
      google: { entra: CON_SUCURSAL_ACTIVA, respuesta: { message: 'Login successful' } },
    })
    await waitFor(() => expect(avisos[avisos.length - 1]?.title).toBe('auth.google.success'))
  })

  it('quien ya tenía cuenta regresa a su invitación pendiente', async () => {
    await irAGoogleYVolver(DESDE_LA_INVITACION, 'code=c-1&state=s-1', { google: { entra: CON_SUCURSAL_ACTIVA } })
    await botonDeAceptar()
    expect(ruta()).toBe('/invite/tok-1')
  })

  it.each([
    ['la que espera su PIN va a su invitación', ESPERA_SU_PIN, '/invite/tok-1'],
    [
      'la que ya quedó aceptada entra a su panel',
      { entra: { ...SIN_SUCURSAL, venues: [LA_QUE_INVITA] }, respuesta: { isNewUser: true } },
      '/venues/la-que-invita/home',
    ],
  ])('One Tap: %s', async (_, google, esperada) => {
    abrir('/login', { google })
    await userEvent.click(await screen.findByRole('button', { name: 'un toque' }))
    await caeEn(esperada)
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
