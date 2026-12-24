/**
 * hz:99e19f75:D7 — quien escribe mal su contraseña en la invitación ve por qué no entró, se queda ahí y no pierde su PIN.
 *
 * `api.ts`, el `AuthProvider` y la pantalla son los REALES: el defecto lo hacía el cliente de la API (todo 401 mandaba a `/login`), y
 * simulándolo no se veía. Sólo se simulan las respuestas del SERVIDOR.
 */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError } from 'axios'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/context/AuthContext'
import InviteAccept from '@/pages/InviteAccept'
import api from '@/api'

const avisos = vi.hoisted(() => [] as { title?: string; description?: string }[])
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: object) => void avisos.push(a) }) }))
vi.mock('react-i18next', () => {
  const t = (key: string) => key
  const translation = { t, i18n: { language: 'es' } }
  return { useTranslation: () => translation }
})

const CORREO = 'persona@test.com'
const BUENA = 'la-buena-2026'
const LIGA = '/invite/tok-1'
const PROPIA = { id: 'v-propia', slug: 'propia', name: 'Propia', organizationId: 'org-propia', role: 'OWNER', status: 'ACTIVE' }
const LA_QUE_INVITA = {
  id: 'v-invita',
  slug: 'la-que-invita',
  name: 'Centro',
  organizationId: 'org-invita',
  role: 'CASHIER',
  status: 'ACTIVE',
}
const PERSONA = { id: 's-1', email: CORREO, role: 'OWNER', onboardingCompleted: true, venues: [PROPIA] }

type Respuesta = { status: number; data: object }
type Caso = {
  conSesion?: boolean
  correo?: string
  invitacion?: object
  /** Cambia la respuesta de una petición; sin valor, contesta la de siempre. */
  contesta?: (metodo: string, url: string, cuerpo: any) => Respuesta | undefined
}
let pedidas: string[]
const cuantas = (final: string) => pedidas.filter(p => p.endsWith(final)).length

function abrir({ conSesion = false, correo = CORREO, invitacion = {}, contesta }: Caso = {}) {
  let sesion = conSesion
  let aceptada = false
  api.defaults.adapter = async config => {
    const metodo = config.method!.toUpperCase()
    const url = config.url!
    const cuerpo = config.data ? JSON.parse(config.data) : {}
    pedidas.push(`${metodo} ${url}`)
    const normal = (): Respuesta => {
      if (url.endsWith('/auth/status')) {
        const user = { ...PERSONA, email: correo, venues: aceptada ? [PROPIA, LA_QUE_INVITA] : [PROPIA] }
        return { status: 200, data: sesion ? { authenticated: true, user } : { authenticated: false, user: null } }
      }
      if (url.endsWith('/accept')) {
        if (aceptada) return { status: 404, data: { message: 'Invitación no encontrada o ya utilizada' } }
        if (cuerpo.password !== BUENA) return { status: 401, data: { message: 'Contraseña incorrecta' } }
        aceptada = true
        return { status: 200, data: { user: { id: 's-1', organizationId: 'org-invita' } } }
      }
      if (url.endsWith('/auth/login')) sesion = true
      if (metodo === 'POST') return { status: 200, data: {} }
      return {
        status: 200,
        data: {
          id: 'inv-1',
          email: CORREO,
          role: 'CASHIER',
          organizationName: 'Org que invita',
          venueName: 'Centro',
          inviterName: 'La dueña',
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          status: 'PENDING',
          userAlreadyHasPassword: true,
          requirePin: true,
          ...invitacion,
        },
      }
    }
    const { status, data } = contesta?.(metodo, url, cuerpo) ?? normal()
    const response = { status, statusText: '', headers: {}, config, data }
    if (status >= 400) throw new AxiosError(String(status), AxiosError.ERR_BAD_REQUEST, config, null, response)
    return response
  }

  // Si el cliente de la API manda a iniciar sesión, `href` cambia: en el navegador eso recarga la página y borra lo escrito.
  vi.stubGlobal('location', { hostname: 'localhost', pathname: LIGA, search: '', hash: '', href: LIGA })
  const Donde = () => {
    const { pathname, search } = useLocation()
    return <output data-testid="ruta">{pathname + search}</output>
  }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[LIGA]}>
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
            <Route path="/venues/:slug/*" element={null} />
            <Route path="*" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const ruta = () => screen.getByTestId('ruta').textContent
const caeEn = (esperada: string) => waitFor(() => expect(ruta()).toBe(esperada), { timeout: 3000 })
const verificar = () => userEvent.click(screen.getByRole('button', { name: 'existingAccount.acceptButton' }))
const escribirContrasena = async (contrasena: string) => {
  const campo = await screen.findByLabelText('labels.password')
  await userEvent.clear(campo)
  await userEvent.type(campo, contrasena)
}

const adaptadorOriginal = api.defaults.adapter
beforeEach(() => {
  const guardado = new Map<string, string>()
  vi.mocked(localStorage.getItem).mockImplementation(k => guardado.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void guardado.set(k, v))
  sessionStorage.clear()
  avisos.length = 0
  pedidas = []
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => {
  api.defaults.adapter = adaptadorOriginal
  vi.unstubAllGlobals()
})

describe('Contraseña mal escrita en la invitación', () => {
  it.each([
    ['sin sesión', false],
    ['con su sesión abierta', true],
  ])('🔴 %s: dice por qué, conserva el PIN, y al corregirla entra a la sucursal que invitó', async (_n, conSesion) => {
    abrir({ conSesion })
    await escribirContrasena('la-mala')
    await userEvent.type(screen.getByLabelText('labels.pinRequired'), '9063')
    await verificar()

    expect(await screen.findByText('Contraseña incorrecta')).toBeInTheDocument()
    expect(window.location.href).toBe(LIGA)
    expect(screen.getByLabelText('labels.pinRequired')).toHaveValue('9063')

    await escribirContrasena(BUENA)
    await verificar()
    await caeEn('/venues/la-que-invita/home')
    expect(cuantas('/accept')).toBe(2)
    expect(window.location.href).toBe(LIGA)
  })

  it('🔴 quien no la recuerda ve de qué correo es la cuenta y puede recuperarla sin perder la invitación', async () => {
    abrir()
    const liga = await screen.findByRole('link', { name: 'auth:login.forgotPassword' })
    expect(liga).toHaveAttribute('href', '/auth/forgot-password')
    expect(liga).toHaveAttribute('target', '_blank') // en otra pestaña: aquí sigue la invitación con lo que ya escribió
    expect(screen.getByText(CORREO)).toBeInTheDocument()
  })

  it('🔴 a quien ya tenía cuenta no le dice que se la creó', async () => {
    abrir({ invitacion: { requirePin: false } })
    await escribirContrasena(BUENA)
    await verificar()
    await caeEn('/venues/la-que-invita/home')
    expect(avisos.map(a => a.title)).toEqual(['directAccept.successTitle'])
  })

  it('🔴 al crear la cuenta, si ese correo ya tenía una de Google, le dice que inicie sesión y no la saca', async () => {
    const YA_TIENES = 'Ya tienes una cuenta en Avoqado. Inicia sesión con ella'
    abrir({
      invitacion: { userAlreadyHasPassword: false, requirePin: false, firstName: 'Ana', lastName: 'Ruiz' },
      contesta: (_m, url) => (url.endsWith('/accept') ? { status: 401, data: { message: YA_TIENES } } : undefined),
    })
    await userEvent.type(await screen.findByLabelText(/^labels\.password/), BUENA)
    await userEvent.type(screen.getByLabelText(/^labels\.confirmPassword/), BUENA)
    await userEvent.click(screen.getByRole('button', { name: 'acceptButton' }))

    await waitFor(() => expect(avisos).toContainEqual(expect.objectContaining({ description: YA_TIENES })))
    expect(window.location.href).toBe(LIGA)
  })

  it('control: si a quien acepta con su sesión (sin contraseña) se le venció, sí va a iniciarla y regresa a la invitación', async () => {
    abrir({
      conSesion: true,
      invitacion: { userAlreadyHasPassword: false, requirePin: false },
      contesta: (_m, url) => (url.endsWith('/accept') ? { status: 401, data: { message: 'Inicia sesión con ella' } } : undefined),
    })
    await userEvent.click(await screen.findByRole('button', { name: 'directAccept.acceptButton' }))
    await waitFor(() => expect(window.location.href).toBe(`/login?returnTo=${encodeURIComponent(LIGA)}`))
  })
})

describe('Ya aceptó con su contraseña, pero no se pudo abrir la sesión', () => {
  const BLOQUEADA = 'Tu cuenta está bloqueada por 60 minutos'
  const aceptar = async () => {
    await escribirContrasena(BUENA)
    await verificar()
    expect(await screen.findByText('directAccept.successTitle')).toBeInTheDocument()
    expect(screen.queryByText('creatingAccount')).not.toBeInTheDocument()
  }

  it.each([
    ['sin sesión', false],
    ['con su sesión abierta', true],
  ])('🔴 %s: le dice que ya quedó aceptada y con «Reintentar» entra, sin aceptar dos veces', async (_n, conSesion) => {
    let fallas = 1
    abrir({
      conSesion,
      invitacion: { requirePin: false },
      contesta: (_m, url) =>
        url.endsWith('/auth/status') && cuantas('/accept') && fallas-- > 0 ? { status: 503, data: { message: 'x' } } : undefined,
    })
    await aceptar()
    expect(screen.getByText('errors.loadError')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'retry' }))
    await caeEn('/venues/la-que-invita/home')
    expect(cuantas('/accept')).toBe(1)
  })

  it('al crear la cuenta es igual: dice que ya quedó creada y con «Reintentar» entra', async () => {
    let fallas = 1
    abrir({
      invitacion: { userAlreadyHasPassword: false, requirePin: false, firstName: 'Ana', lastName: 'Ruiz' },
      contesta: (_m, url) => (url.endsWith('/auth/login') && fallas-- > 0 ? { status: 503, data: { message: 'x' } } : undefined),
    })
    await userEvent.type(await screen.findByLabelText(/^labels\.password/), BUENA)
    await userEvent.type(screen.getByLabelText(/^labels\.confirmPassword/), BUENA)
    await userEvent.click(screen.getByRole('button', { name: 'acceptButton' }))
    expect(await screen.findByText('success.title')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'retry' }))
    await caeEn('/venues/la-que-invita/home')
    expect(cuantas('/accept')).toBe(1)
  })

  it('🔴 si la entrada la rechaza el SERVIDOR, enseña su motivo y deja ir a iniciar sesión', async () => {
    abrir({
      invitacion: { requirePin: false },
      contesta: (_m, url) => (url.endsWith('/auth/login') ? { status: 403, data: { message: BLOQUEADA } } : undefined),
    })
    await aceptar()
    expect(screen.getByText(BLOQUEADA)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'goToLogin' }))
    await caeEn('/login')
  })
})

describe('Las otras salidas de la invitación', () => {
  it('🔴 «Inicia sesión aquí» lleva a la entrada con el regreso a esta invitación', async () => {
    abrir({ invitacion: { userAlreadyHasPassword: false } })
    await userEvent.click(await screen.findByRole('button', { name: 'loginHere' }))
    await caeEn(`/login?returnTo=${encodeURIComponent(LIGA)}`)
  })

  it('🔴 «Cancelar» con la sesión de otro correo lleva a su panel, aunque la pestaña esté recién abierta', async () => {
    abrir({ conSesion: true, correo: 'otra@test.com' })
    await userEvent.click(await screen.findByRole('button', { name: 'common:cancel' }))
    await caeEn('/venues/propia/home')
  })
})
