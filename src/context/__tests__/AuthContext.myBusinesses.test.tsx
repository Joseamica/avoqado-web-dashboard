import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, Outlet, RouterProvider, useParams } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { resolveRouteDocumentTitle } from '@/lib/document-title'

/**
 * «Todos mis negocios» con el `AuthProvider` de verdad: su efecto de rutas también decide quién se queda en /my-businesses, y es
 * él quien pone la sucursal de la dirección. Nombres inventados.
 */
const h = vi.hoisted(() => ({
  getAuthStatus: vi.fn(),
  switchVenue: vi.fn(),
  toast: vi.fn(),
  quitar: vi.fn(),
  verComo: vi.fn(),
  pintadas: 0,
}))
vi.mock('@/services/auth.service', async () => ({
  ...(await vi.importActual<object>('@/services/auth.service')),
  getAuthStatus: () => h.getAuthStatus(),
  switchVenue: (...a: unknown[]) => h.switchVenue(...a),
}))
vi.mock('@/lib/posthog', () => ({ track: vi.fn(), identifyUser: vi.fn(), resetUser: vi.fn() }))
vi.mock('@/services/liveDemo.service', () => ({ isLiveDemoEnvironment: () => false }))
vi.mock('@/services/impersonation.service', () => ({ default: { getStatus: () => h.verComo() } }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: h.toast }), toast: h.toast }))
vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => null }))
vi.mock('@/components/language-switcher', () => ({ default: () => null }))
vi.mock('@/components/theme-toggle', () => ({ ThemeToggle: () => null }))
// El panel ya tiene sus pruebas: aquí sólo importa su enlace de verdad.
vi.mock('@/pages/Businesses/BusinessPanel', async () => {
  const { VenueLink } = await vi.importActual<typeof import('@/pages/Businesses/components/VenueLink')>(
    '@/pages/Businesses/components/VenueLink',
  )
  return {
    BusinessPanel: ({ scope, onOpenVenue }: { scope: { kind: string; organizationId?: string }; onOpenVenue: never }) => (
      <section aria-label="panel" data-pintada={++h.pintadas}>
        PANEL {scope.kind} {scope.organizationId}
        <VenueLink venue={{ slug: 'puerto', state: 'open' }} destino="inicio" onOpenVenue={onOpenVenue}>
          abrir Puerto
        </VenueLink>
        <VenueLink venue={{ slug: 'puerto', state: 'open' }} destino="dispositivos" onOpenVenue={onOpenVenue}>
          terminal de Puerto
        </VenueLink>
        <VenueLink venue={{ slug: 'puerto', state: 'open' }} destino="caja" filtros={{ sesion: 'corte1' }} onOpenVenue={onOpenVenue}>
          corte de Puerto
        </VenueLink>
        <VenueLink venue={{ slug: 'recien-creada', state: 'open' }} destino="inicio" onOpenVenue={onOpenVenue}>
          abrir la recién creada
        </VenueLink>
      </section>
    ),
  }
})

import { impersonationStatusQueryKey } from '@/hooks/use-impersonation'
import { AuthProvider, useAuth } from '../AuthContext'
import MyBusinessesLayout from '@/pages/Businesses/MyBusinessesLayout'
import OrganizationPanel from '@/pages/Businesses/OrganizationPanel'

const sucursal = (name: string, organizationId: string, negocio: string) => ({
  id: `id-${name.toLowerCase()}`,
  name,
  slug: name.toLowerCase(),
  organizationId,
  organization: { id: organizationId, name: negocio },
  role: 'OWNER',
  status: 'ACTIVE',
})
const VENUES = [sucursal('Centro', 'a', 'Negocio Norte'), sucursal('Lago', 'a', 'Negocio Norte'), sucursal('Puerto', 'b', 'Negocio Sur')]
/** Su registro de dueña del negocio: la ficha OWNER de una sucursal sola no lo es (hz:0817eb11:D2). */
const duenaDe = (...ids: string[]) => ({ organizationMemberships: ids.map(organizationId => ({ organizationId, role: 'OWNER' })) })
const sesion = (panel: object, role = 'OWNER') => ({
  authenticated: true,
  user: { id: 'u1', role, email: 'a@b.c', emailVerified: true, onboardingCompleted: true, venues: VENUES, ...duenaDe('a', 'b'), ...panel },
})
const ALL = { businessPanel: { entry: { kind: 'ALL' }, organizations: [] } }

const Sucursal = () => {
  const { slug } = useParams()
  return (
    <div>
      INICIO DE {slug} · activa: {useAuth().activeVenue?.slug}
    </div>
  )
}
let cliente: QueryClient
const pintar = (entradas: string[]) => {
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
          { path: '/', element: <div>RAÍZ</div> },
          { path: '/my-businesses', element: <MyBusinessesLayout /> },
          { path: '/organizations/:orgId', element: <OrganizationPanel /> },
          { path: '/venues/:slug/home', element: <Sucursal /> },
          { path: '/venues/:slug/devices', element: <div>DISPOSITIVOS</div> },
          { path: '/venues/:slug/shifts', element: <div>CORTES</div> },
        ],
      },
    ],
    { initialEntries: entradas },
  )
  render(
    <QueryClientProvider client={cliente}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}
/** Entra por la sucursal activa y de ahí va a «Todos mis negocios»: así el rebote sí tendría a dónde mandarla. */
const desdeCentro = async () => {
  const router = pintar(['/venues/centro/home'])
  await screen.findByText(/activa: centro/)
  await act(() => router.navigate('/my-businesses'))
  return router
}
const reposa = () => act(() => new Promise(r => setTimeout(r, 200)))

beforeAll(async () => void (await i18n.changeLanguage('es')))
beforeEach(() => {
  h.getAuthStatus.mockReset().mockResolvedValue(sesion(ALL))
  h.switchVenue.mockReset().mockResolvedValue({})
  h.toast.mockReset().mockReturnValue({ dismiss: h.quitar })
  h.quitar.mockReset()
  h.verComo.mockReset().mockResolvedValue({ isImpersonating: false })
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

describe('/my-businesses', () => {
  it('en /my-businesses, AuthContext no rebota a la sucursal activa', async () => {
    const router = await desdeCentro()
    await reposa()
    expect(router.state.location.pathname).toBe('/my-businesses')
    expect(screen.getByText(/PANEL ALL/)).toBeInTheDocument()
  })

  it.each([
    ['el campo no viaja', {}, '/venues/centro/home'],
    [
      'tiene un solo negocio',
      { businessPanel: { entry: { kind: 'ORGANIZATION', organizationId: 'a' }, organizations: [] } },
      '/organizations/a',
    ],
    ['entra a su sucursal', { businessPanel: { entry: null, organizations: [] } }, '/venues/centro/home'],
  ])('/my-businesses regresa a "/" si no le toca: %s', async (_, panel, destino) => {
    h.getAuthStatus.mockResolvedValue(sesion(panel))
    const router = pintar(['/my-businesses'])
    // En «/» el AuthContext la lleva a donde entra.
    await waitFor(() => expect(router.state.location.pathname).toBe(destino))
    expect(screen.queryByText(/PANEL ALL/)).toBeNull()
  })

  it('si el campo llegó null, se queda y lo vuelve a pedir', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    h.getAuthStatus.mockResolvedValue(sesion({ businessPanel: null }))
    const router = await desdeCentro()
    await reposa()
    expect(router.state.location.pathname).toBe('/my-businesses')
    expect(screen.getByText(/PANEL ALL/)).toBeInTheDocument()

    const antes = h.getAuthStatus.mock.calls.length
    h.getAuthStatus.mockResolvedValue(sesion(ALL))
    await act(() => vi.advanceTimersByTimeAsync(31_000))
    expect(h.getAuthStatus.mock.calls.length).toBe(antes + 1)
    // Ya se sabe: se deja de pedir.
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(h.getAuthStatus.mock.calls.length).toBe(antes + 1)
  })

  it('fuera de ahí no se vuelve a pedir: adentro de su sucursal no cambia nada', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    h.getAuthStatus.mockResolvedValue(sesion({ businessPanel: null }))
    pintar(['/venues/centro/home'])
    await screen.findByText(/activa: centro/)
    const antes = h.getAuthStatus.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(300_000))
    expect(h.getAuthStatus.mock.calls.length).toBe(antes)
  })

  it('el selector tiene buscador, y en /my-businesses su botón dice «Todos mis negocios»', async () => {
    await desdeCentro()
    const boton = screen.getByRole('button', { name: /Todos mis negocios/ })
    expect(boton).toHaveTextContent('2 negocios · 3 sucursales')
    await userEvent.click(boton)
    const lista = within(await screen.findByRole('dialog'))
    expect(lista.getByPlaceholderText('Buscar negocio o sucursal…')).toHaveFocus()
    expect(lista.getByRole('option', { name: /Todos mis negocios/ })).toHaveAttribute('aria-current', 'page')
  })

  it('el menú trae Inicio y un renglón por negocio', async () => {
    const router = await desdeCentro()
    const menu = within(screen.getByRole('navigation', { name: 'Todos mis negocios' }))
    expect(menu.getAllByRole('link').map(l => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Inicio', '/my-businesses'],
      ['Negocio Norte', '/organizations/a'],
      ['Negocio Sur', '/organizations/b'],
    ])
    expect(menu.getAllByRole('link').map(l => l.dataset.active)).toEqual(['true', 'false', 'false']) // se ve dónde está
    await userEvent.click(menu.getByRole('link', { name: 'Negocio Sur' }))
    expect(router.state.location.pathname).toBe('/organizations/b')
    expect(screen.getByText('PANEL ORGANIZATION b')).toBeInTheDocument()
  })

  it('en el teléfono, tocar «Inicio» estando ya ahí cierra el menú', async () => {
    const ancho = window.innerWidth
    window.innerWidth = 390
    try {
      await desdeCentro()
      const encima = () => document.querySelector('[data-sidebar="mobile-overlay"]')
      await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Mostrar u ocultar el menú' }))
      expect(encima()).not.toBeNull()
      await userEvent.click(screen.getByRole('link', { name: 'Inicio' }))
      expect(encima()).toBeNull()
    } finally {
      window.innerWidth = ancho
    }
  })

  it('la configuración y los avisos de su cuenta se abren en su sucursal: aquí esas páginas no existen', async () => {
    await desdeCentro()
    await userEvent.click(screen.getByRole('button', { name: /a@b\.c/ }))
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getAllByRole('menuitem').flatMap(m => m.getAttribute('href') ?? [])).toEqual([
      '/venues/centro/settings/profile',
      '/venues/centro/notifications',
    ])
  })

  it.each([
    ['la última que usó', 'lago', '/venues/lago/notifications'],
    ['si no hay última, una donde es dueña: ni donde sólo trabaja ni una cerrada', null, '/venues/centro/notifications'],
  ])('…y recién entrada, sin ninguna abierta, en %s', async (_, ultima, avisos) => {
    vi.mocked(localStorage.getItem).mockImplementation(k => (k === 'avoqado_current_venue_slug' ? ultima : null))
    const ajena = { ...sucursal('Ajena', 'c', 'De otra persona'), role: 'MANAGER' }
    const cerrada = { ...sucursal('Cerrada', 'a', 'Negocio Norte'), status: 'CLOSED' }
    h.getAuthStatus.mockResolvedValue(sesion({ ...ALL, venues: [ajena, cerrada, ...VENUES] }))
    pintar(['/my-businesses'])
    await userEvent.click(await screen.findByRole('button', { name: /a@b\.c/ }))
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getByRole('menuitem', { name: 'Notificaciones' })).toHaveAttribute('href', avisos)
  })

  it('la pestaña del navegador dice «Todos mis negocios»', () => {
    const t = (llave: string) => i18n.t(llave)
    const titulo = resolveRouteDocumentTitle('/my-businesses', { sidebarT: t, organizationT: t, commonT: t, menuT: t } as never)
    expect(titulo).toBe('Todos mis negocios')
  })
})

describe('abrir una sucursal desde ahí', () => {
  it('desde /my-businesses, tocar la sucursal activa navega a su Inicio', async () => {
    const router = await desdeCentro()
    await userEvent.click(screen.getByRole('button', { name: /Todos mis negocios/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Ver sucursales de Negocio Norte' }))
    await userEvent.click(screen.getByRole('option', { name: 'Centro' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/venues/centro/home'))
  })

  it.each([
    ['desde todos', '/my-businesses'],
    ['desde un negocio', '/organizations/b'],
  ])('abrir una sucursal desde el panel deja la sesión en ella y «atrás» regresa al panel (%s)', async (_, panel) => {
    const router = await desdeCentro()
    await act(() => router.navigate(panel))
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    expect(await screen.findByText('INICIO DE puerto · activa: puerto')).toBeInTheDocument()
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledWith('id-puerto', { timeout: 20_000 }))

    await act(() => router.navigate(-1))
    await reposa()
    expect(router.state.location.pathname).toBe(panel)
  })

  it('al regresar, el panel queda a la altura donde lo dejó; entrando de nuevo, arriba', async () => {
    const router = await desdeCentro()
    screen.getByRole('main').scrollTop = 700
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await screen.findByText(/activa: puerto/)
    await act(() => router.navigate(-1))
    expect(screen.getByRole('main').scrollTop).toBe(700)
    await act(() => router.navigate('/venues/centro/home'))
    await act(() => router.navigate('/my-businesses'))
    expect(screen.getByRole('main').scrollTop).toBe(0)
  })

  it('un aviso de terminal abre los dispositivos de su sucursal', async () => {
    const router = await desdeCentro()
    await userEvent.click(screen.getByRole('link', { name: 'terminal de Puerto' }))
    expect(router.state.location.pathname).toBe('/venues/puerto/devices')
  })

  it('un aviso de caja abre ese corte: el toque llega a la misma dirección que la liga', async () => {
    const router = await desdeCentro()
    const liga = screen.getByRole('link', { name: 'corte de Puerto' })
    expect(liga).toHaveAttribute('href', '/venues/puerto/shifts?sesion=corte1')
    await userEvent.click(liga)
    const { pathname, search } = router.state.location
    expect(pathname + search).toBe('/venues/puerto/shifts?sesion=corte1')
  })

  it('no espera a la red, y si la sesión no cambia se queda en la que tocó, lo dice y se puede reintentar', async () => {
    let falla!: (e: Error) => void
    h.switchVenue.mockImplementationOnce(() => new Promise((_, no) => (falla = no)))
    await desdeCentro()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    expect(await screen.findByText('INICIO DE puerto · activa: puerto')).toBeInTheDocument()
    expect(h.toast).not.toHaveBeenCalled()

    await act(async () => falla(new Error('sin red')))
    expect(screen.getByText('INICIO DE puerto · activa: puerto')).toBeInTheDocument()
    const aviso = h.toast.mock.calls[0][0]
    expect(aviso.description).toBe(
      'Las cifras y los avisos que ves sí son de Puerto, pero el Asistente Avoqado puede contestarte con los de otra sucursal.',
    )
    act(() => aviso.action.props.onClick())
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledTimes(2))
  })

  /** Abre Puerto con internet malo: devuelve cómo hacer que falle su cambio de sesión. */
  const abrirPuertoSinRed = async () => {
    let falla!: (e: Error) => void
    h.switchVenue.mockImplementationOnce(() => new Promise((_, no) => (falla = no)))
    const router = await desdeCentro()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await screen.findByText('INICIO DE puerto · activa: puerto')
    return { router, falla: () => act(async () => falla(new Error('sin red'))) }
  }

  it('falla la primera estando en la segunda: no habla de la que ya no se ve', async () => {
    const { router, falla } = await abrirPuertoSinRed()
    await act(() => router.navigate(-1))
    await userEvent.click(screen.getByRole('button', { name: /Todos mis negocios/ }))
    await userEvent.type(await screen.findByPlaceholderText('Buscar negocio o sucursal…'), 'lago')
    await userEvent.click(screen.getByRole('option', { name: /Lago/ }))
    await screen.findByText('INICIO DE lago · activa: lago')
    await falla()
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledTimes(2))
    expect(h.switchVenue.mock.calls.map(([id]) => id)).toEqual(['id-puerto', 'id-lago'])
    expect(h.toast).not.toHaveBeenCalled()
  })

  it('falla la primera ya de regreso en el panel: tampoco avisa', async () => {
    const { router, falla } = await abrirPuertoSinRed()
    await act(() => router.navigate(-1))
    await falla()
    expect(h.toast).not.toHaveBeenCalled()
  })

  it('falla la primera y ya la volvió a abrir: espera a la segunda antes de decir que no se pudo', async () => {
    const { router, falla } = await abrirPuertoSinRed()
    await act(() => router.navigate(-1))
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await falla()
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledTimes(2))
    expect(h.toast).not.toHaveBeenCalled()
  })

  it('un aviso ya abierto sigue dentro de esa sucursal, se quita al salir y su «Reintentar» ya no cambia nada', async () => {
    const { router, falla } = await abrirPuertoSinRed()
    await falla()
    expect(h.toast).toHaveBeenCalledTimes(1)
    await act(() => router.navigate('/venues/puerto/devices'))
    expect(h.quitar).not.toHaveBeenCalled()
    await act(() => router.navigate('/venues/lago/home'))
    expect(h.quitar).toHaveBeenCalledTimes(1)

    act(() => h.toast.mock.calls[0][0].action.props.onClick())
    await reposa()
    expect(h.switchVenue).toHaveBeenCalledTimes(1)
  })

  it('en «Ver como» sólo navega: esa sesión es de sólo lectura', async () => {
    h.verComo.mockResolvedValue({ isImpersonating: true })
    await desdeCentro()
    await reposa()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    expect(await screen.findByText('INICIO DE puerto · activa: puerto')).toBeInTheDocument()
    await reposa()
    expect(h.switchVenue).not.toHaveBeenCalled()
    expect(h.toast).not.toHaveBeenCalled()
  })

  it('en «Ver como», tocar antes de saber que está en ese modo tampoco intenta el cambio', async () => {
    let contesta!: (estado: object) => void
    h.verComo.mockImplementation(() => new Promise(si => (contesta = si)))
    await desdeCentro()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    expect(await screen.findByText('INICIO DE puerto · activa: puerto')).toBeInTheDocument()
    await reposa()
    await act(async () => contesta({ isImpersonating: true }))
    await reposa()
    expect(h.switchVenue).not.toHaveBeenCalled()
    expect(h.toast).not.toHaveBeenCalled()
  })

  it('en «Ver como», la cuenta regresiva no repinta el panel cada segundo', async () => {
    h.verComo.mockResolvedValue({ isImpersonating: true, expiresAt: Date.now() / 1000 + 600 })
    await desdeCentro()
    await reposa()
    const antes = h.pintadas
    await act(() => new Promise(r => setTimeout(r, 1_200)))
    expect(h.pintadas).toBe(antes)
  })

  it('el modo se lee al abrir una sucursal, no al ver el panel; dos seguidas lo leen una vez', async () => {
    const router = await desdeCentro()
    await reposa()
    expect(h.verComo).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledTimes(1))
    await act(() => router.navigate(-1))
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledTimes(2))
    expect(h.verComo).toHaveBeenCalledTimes(1)
  })

  it('si no se pudo saber el modo, cambia la sesión de todas formas', async () => {
    h.verComo.mockRejectedValue(new Error('500'))
    await desdeCentro()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await waitFor(() => expect(h.switchVenue).toHaveBeenCalledTimes(1))
  })

  it('si esa lectura se queda colgada, a los 5 s cambia la sesión: no detiene a las que siguen', async () => {
    h.verComo.mockImplementation(() => new Promise(() => {}))
    await desdeCentro()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      act(() => screen.getByRole('link', { name: 'abrir Puerto' }).click())
      await act(() => vi.advanceTimersByTimeAsync(4_000))
      expect(h.switchVenue).not.toHaveBeenCalled()
      await act(() => vi.advanceTimersByTimeAsync(1_500))
      expect(h.switchVenue).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['falla', () => Promise.reject(new Error('500'))],
    ['se queda colgada', () => new Promise(() => {})],
  ])('si esa lectura %s, vale lo último que se supo: en «Ver como» no intenta el cambio', async (_, lectura) => {
    h.verComo.mockImplementation(lectura)
    await desdeCentro()
    cliente.setQueryData(impersonationStatusQueryKey, { isImpersonating: true }, { updatedAt: 0 })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    act(() => screen.getByRole('link', { name: 'abrir Puerto' }).click())
    await act(() => vi.advanceTimersByTimeAsync(5_500))
    expect(h.verComo).toHaveBeenCalledTimes(1)
    expect(h.switchVenue).not.toHaveBeenCalled()
    expect(h.toast).not.toHaveBeenCalled()
  })

  it('dos seguidas con la red lenta: la sesión se queda en la última que tocó', async () => {
    const orden: string[] = []
    let termina!: () => void
    h.switchVenue.mockImplementationOnce((id: string) => new Promise(si => (termina = () => (orden.push(id), si({})))))
    h.switchVenue.mockImplementation(async (id: string) => void orden.push(id))
    const router = await desdeCentro()
    await userEvent.click(screen.getByRole('link', { name: 'abrir Puerto' }))
    await act(() => router.navigate('/my-businesses'))
    await userEvent.click(screen.getByRole('button', { name: /Todos mis negocios/ }))
    await userEvent.type(await screen.findByPlaceholderText('Buscar negocio o sucursal…'), 'lago')
    await userEvent.click(screen.getByRole('option', { name: /Lago/ }))
    await reposa()
    await act(async () => termina())
    await waitFor(() => expect(orden).toEqual(['id-puerto', 'id-lago']))
  })

  it('una sucursal que la sesión todavía no conoce no manda a otra: lo dice y vuelve a pedir la sesión', async () => {
    const router = await desdeCentro()
    const antes = h.getAuthStatus.mock.calls.length
    await userEvent.click(screen.getByRole('link', { name: 'abrir la recién creada' }))
    await reposa()
    expect(router.state.location.pathname).toBe('/my-businesses')
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Todavía no podemos abrir esa sucursal' }))
    expect(h.getAuthStatus.mock.calls.length).toBe(antes + 1)
  })
})

describe('/my-businesses para quien lleva varias sin ser su dueño', () => {
  const deGerente = VENUES.slice(0, 2).map(v => ({ ...v, role: 'MANAGER' }))
  const gerente = (campo: object) => sesion({ venues: deGerente, ...duenaDe(), ...campo }, 'MANAGER')
  const pestana = (user: object) => {
    const t = (llave: string) => i18n.t(llave)
    return resolveRouteDocumentTitle('/my-businesses', { sidebarT: t, organizationT: t, commonT: t, menuT: t } as never, user as never)
  }
  const renglonesDelMenu = (nombre: string) =>
    within(screen.getByRole('navigation', { name: nombre }))
      .getAllByRole('link')
      .map(l => l.textContent)

  it('entra a su sucursal; en /my-businesses se queda, y todo dice «Todas mis sucursales»', async () => {
    const deZona = gerente({ zonePanel: { venues: 2 } })
    h.getAuthStatus.mockResolvedValue(deZona)
    const router = pintar(['/'])
    await screen.findByText(/activa: centro/)
    await act(() => router.navigate('/my-businesses'))
    await reposa()
    expect(router.state.location.pathname).toBe('/my-businesses')
    expect(screen.getByText(/PANEL ALL/)).toBeInTheDocument()

    // No es dueño de ningún negocio: en el menú no hay ninguno, y el selector cuenta sus sucursales.
    expect(renglonesDelMenu('Todas mis sucursales')).toEqual(['Inicio'])
    const boton = screen.getByRole('button', { name: /Todas mis sucursales/ })
    expect(boton).toHaveTextContent(/^Todas mis sucursales2 sucursales$/)
    await userEvent.click(boton)
    const lista = within(await screen.findByRole('dialog'))
    expect(lista.getAllByRole('option').map(o => o.textContent)).toEqual(['Todas mis sucursales2 sucursales', 'Centro', 'Lago'])
    expect(lista.getByRole('option', { name: /Todas mis sucursales/ })).toHaveAttribute('aria-current', 'page')
    expect(pestana(deZona.user)).toBe('Todas mis sucursales')
  })

  it('sin el campo regresa a su sucursal, como hoy', async () => {
    h.getAuthStatus.mockResolvedValue(gerente({}))
    const router = pintar(['/my-businesses'])
    await waitFor(() => expect(router.state.location.pathname).toBe('/venues/centro/home'))
  })

  it('si llegó null se queda, no dice «0 negocios · 0 sucursales» y lo vuelve a pedir', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    h.getAuthStatus.mockResolvedValue(gerente({ zonePanel: null }))
    const router = await desdeCentro()
    await reposa()
    expect(router.state.location.pathname).toBe('/my-businesses')
    expect(screen.getByRole('button', { name: /Todas mis sucursales/ })).not.toHaveTextContent('0')

    const antes = h.getAuthStatus.mock.calls.length
    h.getAuthStatus.mockResolvedValue(gerente({ zonePanel: { venues: 2 } }))
    await act(() => vi.advanceTimersByTimeAsync(31_000))
    expect(h.getAuthStatus.mock.calls.length).toBe(antes + 1)
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(h.getAuthStatus.mock.calls.length).toBe(antes + 1)
  })

  it('dueño de un negocio y gerente en otro: «Todas donde trabajo», y en el menú sólo el suyo', async () => {
    const venues = [...VENUES.slice(0, 2), { ...VENUES[2], role: 'MANAGER' }]
    const businessPanel = { entry: { kind: 'ORGANIZATION', organizationId: 'a' }, organizations: [{ id: 'a', name: 'Negocio Norte' }] }
    const deLosDos = sesion({ venues, ...duenaDe('a'), businessPanel, zonePanel: { venues: 3 } })
    h.getAuthStatus.mockResolvedValue(deLosDos)
    pintar(['/my-businesses'])
    expect(await screen.findByText(/PANEL ALL/)).toBeInTheDocument()
    expect(renglonesDelMenu('Todas donde trabajo')).toEqual(['Inicio', 'Negocio Norte'])
    expect(screen.getByRole('button', { name: /Todas donde trabajo/ })).toHaveTextContent('3 sucursales')
    expect(pestana(deLosDos.user)).toBe('Todas donde trabajo')
  })

  it('dueña de dos sucursales de un negocio ajeno: «Todas mis sucursales», sin renglón del negocio', async () => {
    const venues = VENUES.slice(0, 2)
    const socia = sesion({
      venues,
      ...duenaDe(),
      businessPanel: { entry: { kind: 'ALL' }, organizations: [{ id: 'a', name: 'Negocio Norte' }] },
    })
    h.getAuthStatus.mockResolvedValue(socia)
    pintar(['/my-businesses'])
    expect(await screen.findByText(/PANEL ALL/)).toBeInTheDocument()
    expect(renglonesDelMenu('Todas mis sucursales')).toEqual(['Inicio'])
    expect(screen.getByRole('button', { name: /Todas mis sucursales/ })).toHaveTextContent(/^Todas mis sucursales2 sucursales$/)
    expect(pestana(socia.user)).toBe('Todas mis sucursales')
  })
})
