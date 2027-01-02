import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, Outlet, RouterProvider, useParams } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A dónde llega cada quien al entrar: con la contraseña, con la sesión ya abierta («/» y «/login») o por la liga corta «/go/home». El
 * `AuthProvider`, el resolvedor y los porteros son los de verdad; sólo se finge el SERVIDOR. Nombres inventados.
 */
const h = vi.hoisted(() => ({ getAuthStatus: vi.fn(), login: vi.fn() }))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: () => h.getAuthStatus(),
  login: () => h.login(),
}))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/features/master-catalog/use-master-catalog-access', () => ({
  useMasterCatalogAccess: () => ({ access: {}, isLoading: false, canRead: false, canMutateContent: false, reasonCode: 'NO' }),
}))

import { AuthProvider, useAuth } from '../AuthContext'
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
/** Su registro de dueña del negocio: la ficha OWNER de una sucursal sola no lo es (hz:0817eb11:D2). */
const duenaDe = (...ids: string[]) => ({ organizationMemberships: ids.map(organizationId => ({ organizationId, role: 'OWNER' })) })
const panel = (entry: object | null) => ({ businessPanel: { entry, organizations: [] } })
const TODOS = panel({ kind: 'ALL' })
const UNO = { ...panel({ kind: 'ORGANIZATION', organizationId: 'a' }), ...duenaDe('a') }

const sesion = (user: object, allVenues: object[] = []) => ({
  authenticated: true,
  user: { id: 'u1', email: 'a@b.c', emailVerified: true, role: 'OWNER', onboardingCompleted: true, venues: [CENTRO, LAGO], ...user },
  allVenues,
})

const Sucursal = () => <div>activa: {useAuth().activeVenue?.slug + ' en ' + useParams().slug}</div>
const Entrar = () => {
  const { login, loginError } = useAuth()
  return (
    <>
      <button onClick={() => login({ email: 'a@b.c', password: 'x' } as never)}>ENTRAR</button>
      <p>{loginError}</p>
    </>
  )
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
const conContrasena = async (respuesta: object, ruta = '/login', pica: (b: HTMLElement) => unknown = userEvent.click) => {
  h.getAuthStatus.mockResolvedValue({ authenticated: false, user: null })
  h.login.mockImplementation(async () => {
    h.getAuthStatus.mockResolvedValue(respuesta)
    return {}
  })
  const app = pintar(ruta)
  await pica(await screen.findByText('ENTRAR'))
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
    ['dueña de varias sucursales de un negocio ajeno', sesion(TODOS), '/my-businesses'],
    ['…con el SERVIDOR anterior, que la manda al negocio', sesion({ ...UNO, ...duenaDe() }), '/venues/lago/home'],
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
    const suya = sesion({ venues, ...duenaDe('a', 'b'), businessPanel: { ...UNO.businessPanel, organizations } })
    await llegaA(await conContrasena(suya), '/organizations/a')
    for (const ruta of ['/', '/organizations/a', '/organizations/b']) {
      document.body.innerHTML = ''
      await llegaA(pintar(ruta), ruta === '/' ? '/organizations/a' : ruta)
    }
    // Uno que no es suyo sigue cerrado.
    document.body.innerHTML = ''
    await llegaA(pintar('/organizations/c'), '/organizations/b')
  })

  it('un negocio que ya no es suyo no la deja dando vueltas: cae en su sucursal, y por la liga, en el suyo', async () => {
    h.getAuthStatus.mockResolvedValue(sesion({ ...panel({ kind: 'ORGANIZATION', organizationId: 'ajeno' }), ...duenaDe('a') }))
    await llegaA(pintar('/'), '/venues/lago/home')
    document.body.innerHTML = ''
    await llegaA(pintar('/organizations/ajeno'), '/organizations/a')
  })
})

describe('al mandar la contraseña (hz:18da2479:D4)', () => {
  const ANONIMA = { authenticated: false, user: null }

  it('dos toques seguidos la mandan una sola vez', async () => {
    h.login.mockClear()
    const app = await conContrasena(sesion({ venues: [CENTRO] }), '/login', b => (b.click(), b.click()))
    await llegaA(app, '/venues/centro/home')
    expect(h.login).toHaveBeenCalledTimes(1)
  })

  it('si falló, se puede mandar otra vez', async () => {
    h.getAuthStatus.mockResolvedValue(ANONIMA)
    h.login.mockReset().mockRejectedValue({ response: { status: 401, data: {} } })
    pintar('/login')
    const boton = await screen.findByText('ENTRAR')
    for (const veces of [1, 2]) {
      await userEvent.click(boton)
      await reposa()
      expect(h.login).toHaveBeenCalledTimes(veces)
    }
  })

  // Más de un minuto en la pantalla: al volver a la pestaña se vuelve a preguntar por la sesión.
  const vuelveALaPestana = async (app: ReturnType<typeof pintar>) => {
    act(() => void app.cliente.setQueryData(['status'], ANONIMA, { updatedAt: 1 }))
    h.getAuthStatus.mockClear()
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    await reposa()
  }

  it('volver a la pestaña a media entrada no pregunta por la sesión; en reposo, sí', async () => {
    h.getAuthStatus.mockReset().mockResolvedValue(ANONIMA)
    let entra!: (r: object) => void
    h.login.mockReset().mockReturnValue(new Promise(r => (entra = r)))
    const app = pintar('/login')
    const boton = await screen.findByText('ENTRAR')
    await vuelveALaPestana(app)
    expect(h.getAuthStatus).toHaveBeenCalledTimes(1)
    await userEvent.click(boton)
    await vuelveALaPestana(app)
    expect(h.getAuthStatus).not.toHaveBeenCalled()
    h.getAuthStatus.mockResolvedValue(sesion({ venues: [CENTRO] }))
    entra({})
    await llegaA(app, '/venues/centro/home')
  })

  it('una revisión que ya venía en camino al picar tampoco la deja afuera', async () => {
    h.getAuthStatus.mockReset().mockResolvedValue(ANONIMA)
    const app = pintar('/login')
    const boton = await screen.findByText('ENTRAR')
    let vieja!: (r: object) => void
    h.getAuthStatus.mockReturnValueOnce(new Promise(r => (vieja = r)))
    act(() => void app.cliente.refetchQueries({ queryKey: ['status'] }).catch(() => {}))
    h.login.mockReset().mockImplementation(async () => {
      h.getAuthStatus.mockResolvedValue(sesion({ venues: [CENTRO] }))
      return {}
    })
    await userEvent.click(boton)
    await reposa()
    vieja(ANONIMA)
    await llegaA(app, '/venues/centro/home')
  })

  it('si la contraseña pasó y falla lo que sigue, no dice que está mal', async () => {
    h.getAuthStatus.mockResolvedValue(ANONIMA)
    h.login.mockReset().mockImplementation(async () => {
      h.getAuthStatus.mockRejectedValue({ response: { status: 502, data: {} } })
      return {}
    })
    pintar('/login')
    await userEvent.click(await screen.findByText('ENTRAR'))
    await screen.findByText('login.sessionError')
  })

  it('si entró pero el navegador no guardó la sesión, lo dice', async () => {
    const app = await conContrasena(ANONIMA)
    await screen.findByText('login.sessionError')
    expect(donde(app)).toBe('/login')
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
