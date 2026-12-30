import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, Outlet, RouterProvider, useParams } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A dónde llega cada quien al entrar: con la contraseña, con la sesión ya abierta («/» y «/login») o por la liga corta «/go/home». El
 * `AuthProvider`, el resolvedor y los porteros son los de verdad; sólo se finge el SERVIDOR. Nombres inventados.
 */
const h = vi.hoisted(() => ({ getAuthStatus: vi.fn(), login: vi.fn(), requestEmailCode: vi.fn(), getGoogleAuthUrl: vi.fn() }))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: () => h.getAuthStatus(),
  login: () => h.login(),
  requestEmailCode: () => h.requestEmailCode(),
  getGoogleAuthUrl: () => h.getGoogleAuthUrl(),
}))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/features/master-catalog/use-master-catalog-access', () => ({
  useMasterCatalogAccess: () => ({ access: {}, isLoading: false, canRead: false, canMutateContent: false, reasonCode: 'NO' }),
}))

import { AuthProvider, useAuth } from '../AuthContext'
import { UserAuthForm } from '@/pages/Auth/components/UserAuthForm'
import { avisarSinPanel, separarSinPanel } from '@/lib/sinPanel'
import { AdminProtectedRoute } from '@/routes/AdminProtectedRoute'
import { DashboardRouteResolver } from '@/routes/DashboardRouteResolver'
import { MasterCatalogProtectedRoute } from '@/routes/MasterCatalogProtectedRoute'
import { OwnerProtectedRoute } from '@/routes/OwnerProtectedRoute'

const sucursal = (slug: string, role: string, extra: object = {}) => ({
  id: `id-${slug}`,
  name: slug,
  slug,
  organizationId: 'a',
  organization: { id: 'a', name: 'Negocio Norte' },
  role,
  status: 'ACTIVE',
  ...extra,
})
// Marca blanca sin Inicio: su primera pantalla es la primera de su menú.
const MARCA_BLANCA = {
  modules: [
    {
      enabled: true,
      module: { code: 'WHITE_LABEL_DASHBOARD' },
      config: {
        enabledFeatures: [{ code: 'SERIALIZED_STOCK' }],
        navigation: { items: [{ featureCode: 'SERIALIZED_STOCK', order: 1 }] },
      },
    },
  ],
}
const CENTRO = sucursal('centro', 'OWNER')
const LAGO = sucursal('lago', 'OWNER')
const panel = (entry: object | null) => ({ businessPanel: { entry, organizations: [] } })
const TODOS = panel({ kind: 'ALL' })
const UNO = panel({ kind: 'ORGANIZATION', organizationId: 'a' })

const sesion = (user: object, allVenues: object[] = []) => ({
  authenticated: true,
  user: { id: 'u1', email: 'a@b.c', emailVerified: true, role: 'OWNER', onboardingCompleted: true, venues: [CENTRO, LAGO], ...user },
  allVenues,
})

const Sucursal = () => <div>activa: {useAuth().activeVenue?.slug + ' en ' + useParams().slug}</div>
const Entrar = () => {
  const { login } = useAuth()
  return <button onClick={() => login({ email: 'a@b.c', password: 'x' } as never)}>ENTRAR</button>
}
const pintar = (ruta: string, login = <Entrar />) => {
  const router = createMemoryRouter(
    [
      {
        element: (
          <AuthProvider>
            <Outlet />
          </AuthProvider>
        ),
        children: [
          { path: '/login', element: login },
          { path: '/go', element: <DashboardRouteResolver /> },
          { path: '/go/*', element: <DashboardRouteResolver /> },
          { path: '/organizations/:orgId/master-catalog', element: <MasterCatalogProtectedRoute /> },
          { path: '/organizations/:orgId', element: <OwnerProtectedRoute />, children: [{ index: true, element: null }] },
          { path: '/venues/:slug/ajustes', element: <AdminProtectedRoute /> },
          { path: '/venues/:slug/*', element: <Sucursal /> },
          { path: '*', element: null },
        ],
      },
    ],
    { initialEntries: [ruta] },
  )
  let saltos = 0
  router.subscribe(() => void saltos++)
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router, cliente, saltos: () => saltos }
}
const reposa = () => act(() => new Promise(r => setTimeout(r, 120)))
const donde = ({ router }: ReturnType<typeof pintar>) => router.state.location.pathname + router.state.location.search
/** Llega, y ahí se queda: ningún salto de más ni ida y vuelta. */
const llegaA = async (app: ReturnType<typeof pintar>, ruta: string) => {
  await waitFor(() => expect(donde(app)).toBe(ruta))
  const antes = app.saltos()
  await reposa()
  expect(donde(app)).toBe(ruta)
  expect(app.saltos()).toBe(antes)
}
const conContrasena = async (respuesta: object, ruta = '/login') => {
  h.getAuthStatus.mockResolvedValue({ authenticated: false, user: null })
  h.login.mockImplementation(async () => {
    h.getAuthStatus.mockResolvedValue(respuesta)
    return {}
  })
  const app = pintar(ruta)
  await userEvent.click(await screen.findByText('ENTRAR'))
  return app
}

beforeEach(() => {
  // El `localStorage` de src/test/setup.ts no guarda nada, y la última sucursal usada es parte del caso.
  const guardado = new Map<string, string>()
  vi.mocked(localStorage.getItem).mockImplementation(k => guardado.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void guardado.set(k, v))
  localStorage.setItem('avoqado_current_venue_slug', 'lago')
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('A dónde llega al entrar', () => {
  const TIENDA = sucursal('tienda', 'OWNER', MARCA_BLANCA)
  const ALTA = sucursal('alta', 'OWNER', { status: 'ONBOARDING' })
  const PUESTOS = [sucursal('caja', 'CASHIER'), sucursal('gerencia', 'MANAGER')]

  it.each<[string, object, string, string?]>([
    ['dueño con varios negocios', sesion(TODOS), '/my-businesses'],
    ['dueño con varias sucursales de un solo negocio', sesion(UNO), '/organizations/a'],
    ['dueño con una sola que ya vende, abriendo otra', sesion({ ...panel(null), venues: [CENTRO, ALTA] }), '/venues/centro/home'],
    ['dueño de una sola sucursal', sesion({ venues: [CENTRO] }), '/venues/centro/home'],
    ['gerente en una, cajera en otra', sesion({ role: 'MANAGER', venues: PUESTOS }), '/venues/gerencia/home'],
    ['dueño del negocio cuya ficha no es de dueño', sesion({ role: 'ADMIN', venues: [sucursal('x', 'ADMIN')] }), '/venues/x/home'],
    ['SUPERADMIN', sesion({ role: 'SUPERADMIN', venues: [] }, [CENTRO, LAGO]), '/superadmin', '/venues/lago/home'],
    ['marca blanca sin Inicio', sesion({ ...panel(null), venues: [TIENDA] }), '/wl/venues/tienda/stock', '/wl/venues/tienda/home'],
    ['alta sin terminar', sesion({ onboardingCompleted: false, wizardVersion: 2, venues: [ALTA] }), '/setup'],
    ['SERVIDOR viejo: sin el campo', sesion({}), '/venues/lago/home'],
    ['el SERVIDOR no lo pudo leer', sesion({ businessPanel: null }), '/venues/lago/home'],
  ])('%s', async (_, respuesta, destino, porGo = destino) => {
    await llegaA(await conContrasena(respuesta), destino)
    for (const ruta of ['/', '/login', '/go/home']) {
      document.body.innerHTML = ''
      h.getAuthStatus.mockResolvedValue(respuesta)
      await llegaA(pintar(ruta), ruta === '/go/home' ? porGo : destino)
    }
  })

  it('sin panel en ninguna sucursal: llega a la suya (ahí `ProtectedRoute` se lo dice), no al alta ni a crear un negocio (hz:e255fb63:D1)', async () => {
    const respuesta = separarSinPanel(
      sesion({ role: 'CASHIER', onboardingCompleted: false, venues: [sucursal('caja', 'CASHIER', { panel: false })] }) as never,
    )
    await llegaA(await conContrasena(respuesta), '/venues/caja/home')
    for (const ruta of ['/login', '/']) {
      document.body.innerHTML = ''
      await llegaA(pintar(ruta), '/venues/caja/home')
    }
    document.body.innerHTML = ''
    await llegaA(pintar('/venues/caja/orders'), '/venues/caja/orders')
  })

  it('con panel en una y no en la otra: entra a la que sí; la liga de la otra se queda ahí', async () => {
    const respuesta = separarSinPanel(
      sesion({ role: 'MANAGER', venues: [sucursal('lago', 'CASHIER', { panel: false }), sucursal('gerencia', 'MANAGER')] }) as never,
    )
    await llegaA(await conContrasena(respuesta), '/venues/gerencia/home')
    document.body.innerHTML = ''
    await llegaA(pintar('/venues/lago/orders'), '/venues/lago/orders')
  })

  it('🔴 le quitan el panel con la pestaña abierta: una petición negada vuelve a leer la sesión, una sola vez aunque nieguen diez', async () => {
    const antes = sesion({ role: 'CASHIER', venues: [sucursal('caja', 'CASHIER')] })
    h.getAuthStatus.mockResolvedValue(antes)
    pintar('/venues/caja/orders')
    await screen.findByText('activa: caja en caja')
    h.getAuthStatus.mockClear()
    h.getAuthStatus.mockResolvedValue(
      separarSinPanel(sesion({ role: 'CASHIER', venues: [sucursal('caja', 'CASHIER', { panel: false })] }) as never),
    )
    act(() => Array.from({ length: 10 }).forEach(avisarSinPanel))
    await screen.findByText('activa: undefined en caja')
    expect(h.getAuthStatus).toHaveBeenCalledTimes(1)
  })

  it('returnTo gana: con contraseña y con la sesión ya abierta', async () => {
    const guardada = '/login?returnTo=' + encodeURIComponent('/venues/centro/orders?page=2')
    await llegaA(await conContrasena(sesion(TODOS), guardada), '/venues/centro/orders?page=2')
    await llegaA(pintar(guardada), '/venues/centro/orders?page=2')
  })

  it('recargar o abrir una liga guardada la deja donde está', async () => {
    h.getAuthStatus.mockResolvedValue(sesion(TODOS))
    await llegaA(pintar('/venues/centro/orders'), '/venues/centro/orders')
    await llegaA(pintar('/go/reports/sales?day=1'), '/venues/lago/reports/sales?day=1')
  })

  it('la dueña de dos negocios entra al que vende, aunque ahí sus fichas sean de ADMIN y la de OWNER esté en el otro', async () => {
    const venues = [
      sucursal('playa', 'OWNER', { organizationId: 'b', organization: { id: 'b', name: 'Negocio Sur' } }),
      { ...CENTRO, role: 'ADMIN' },
      { ...LAGO, role: 'ADMIN' },
    ]
    const organizations = [
      { id: 'a', name: 'Negocio Norte' },
      { id: 'b', name: 'Negocio Sur' },
    ]
    const suya = sesion({ venues, businessPanel: { ...UNO.businessPanel, organizations } })
    await llegaA(await conContrasena(suya), '/organizations/a')
    for (const ruta of ['/', '/organizations/a', '/organizations/b']) {
      document.body.innerHTML = ''
      await llegaA(pintar(ruta), ruta === '/' ? '/organizations/a' : ruta)
    }
    // Uno que no es suyo sigue cerrado.
    document.body.innerHTML = ''
    await llegaA(pintar('/organizations/c'), '/organizations/b')
  })

  it('un negocio que ya no es suyo no la deja dando vueltas: cae en el suyo', async () => {
    h.getAuthStatus.mockResolvedValue(sesion(panel({ kind: 'ORGANIZATION', organizationId: 'ajeno' })))
    await llegaA(pintar('/'), '/organizations/a')
  })
})

describe('con internet lento, al entrar mientras se revisa si ya había sesión (hz:18da2479:D2)', () => {
  // La respuesta de esa revisión puede borrar la sesión o traer la de otra persona: nada sale hasta que conteste.
  const conRevisionEnElAire = async () => {
    let contesta!: (r: object) => void
    let falla!: (e: Error) => void
    h.getAuthStatus.mockReset().mockReturnValueOnce(new Promise((si, no) => ((contesta = si), (falla = no))))
    for (const f of [h.login, h.requestEmailCode, h.getGoogleAuthUrl]) f.mockReset().mockRejectedValue(new Error('no debía salir'))
    h.login.mockImplementation(async () => {
      h.getAuthStatus.mockResolvedValue(sesion({ venues: [CENTRO] }))
      return {}
    })
    const app = pintar('/login', <UserAuthForm />)
    await userEvent.type(await screen.findByLabelText('login.emailLabel'), 'a@b.co')
    return { app, contesta, falla }
  }
  const escribeYEntra = async () => {
    await userEvent.type(screen.getByLabelText('login.passwordLabel'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'login.signInButton' }))
    await reposa()
    expect(screen.getByRole('button', { name: 'login.signingIn' })).toBeDisabled()
    expect(h.login).not.toHaveBeenCalled()
  }

  it.each(['contesta', 'falla'] as const)('se escribe desde el principio; la contraseña sale cuando la revisión %s, y entra', async como => {
    const { app, contesta, falla } = await conRevisionEnElAire()
    await escribeYEntra()
    if (como === 'contesta') contesta({ authenticated: false, user: null })
    else falla(new Error('sin respuesta'))
    await llegaA(app, '/venues/centro/home')
    expect(h.login).toHaveBeenCalledTimes(1)
  })

  it('si ya había una sesión, llega a su panel como siempre y no se manda nada', async () => {
    const { app, contesta } = await conRevisionEnElAire()
    await escribeYEntra()
    h.getAuthStatus.mockResolvedValue(sesion({ venues: [LAGO] }))
    contesta(sesion({ venues: [LAGO] }))
    await llegaA(app, '/venues/lago/home')
    expect(h.login).not.toHaveBeenCalled()
  })

  it('si mientras espera se va a otra pantalla, su contraseña ya no sale', async () => {
    const { app, contesta } = await conRevisionEnElAire()
    await escribeYEntra()
    await act(() => app.router.navigate('/signup'))
    contesta({ authenticated: false, user: null })
    await llegaA(app, '/signup')
    expect(h.login).not.toHaveBeenCalled()
  })

  it('el código por correo y Google también esperan', async () => {
    const { contesta } = await conRevisionEnElAire()
    await userEvent.click(screen.getByRole('button', { name: 'emailCode.enterWithCode' }))
    await userEvent.click(screen.getByRole('button', { name: 'emailCode.send' }))
    await reposa()
    expect(h.requestEmailCode).not.toHaveBeenCalled()
    contesta({ authenticated: false, user: null })
    await waitFor(() => expect(h.requestEmailCode).toHaveBeenCalledTimes(1))

    document.body.innerHTML = ''
    const otra = await conRevisionEnElAire()
    await userEvent.click(screen.getByRole('button', { name: 'login.continueWithGoogle' }))
    await reposa()
    expect(h.getGoogleAuthUrl).not.toHaveBeenCalled()
    otra.contesta({ authenticated: false, user: null })
    await waitFor(() => expect(h.getGoogleAuthUrl).toHaveBeenCalledTimes(1))
  })
})

describe('con una sucursal ya abierta, «/» regresa a esa sucursal', () => {
  const enCentro = async (respuesta = sesion(TODOS)) => {
    h.getAuthStatus.mockResolvedValue(respuesta)
    const app = pintar('/venues/centro/menu')
    await screen.findByText('activa: centro en centro')
    return app
  }

  it.each([
    ['guardar una categoría desde el resumen del menú', '/'],
    ['una pantalla negada', '/venues/centro/ajustes'],
    ['el catálogo maestro negado', '/organizations/a/master-catalog'],
  ])('%s', async (_, ruta) => {
    // En otra pestaña usó Lago; en la de Centro es cajera, así que «ajustes» se le niega.
    const app = await enCentro(sesion({ ...TODOS, venues: [{ ...CENTRO, role: 'CASHIER' }, LAGO] }))
    await act(() => app.router.navigate(ruta))
    await llegaA(app, '/venues/centro/home')
  })

  it('si ya no es suya, llega a otra de las suyas', async () => {
    const app = await enCentro()
    await act(() => app.router.navigate('/my-businesses'))
    h.getAuthStatus.mockResolvedValue(sesion({ venues: [LAGO] }))
    await act(() => app.cliente.refetchQueries())
    await act(() => app.router.navigate('/'))
    await llegaA(app, '/venues/lago/home')
  })
})
