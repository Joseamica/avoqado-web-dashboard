// Encargos: la entrada de «Ventas» sale sólo si el SERVIDOR la ofrece y está prendida o le quedan encargos vivos. `AppSidebar`, sus listas y
// TanStack Query son los de verdad; se finge la sesión, los permisos, el plan, la marca blanca, la API y lo que pinta.
import { act, render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { workOrderKeys } from '@/hooks/use-work-orders'
import { AppSidebar } from '../app-sidebar'

type Item = { title: string; url: string; permission?: string; keywords?: string[] }

const AJUSTES = '/api/v1/dashboard/venues/v1/work-orders/settings'
const m = vi.hoisted(() => ({
  captured: null as null | { subSidebarSections: Record<string, Item[]> },
  denied: '' as string,
  whiteLabel: false,
  ajustes: (): Promise<unknown> => Promise.resolve({ data: { available: false } }),
  pedidas: [] as string[],
  deFondo: [] as (boolean | undefined)[],
}))

vi.mock('react-i18next', async () => {
  const sidebar = (await import('@/locales/es/sidebar.json')).default as unknown
  const buscar = (k: string) => k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown> | undefined)?.[p], sidebar)
  const t = (k: string, o?: Record<string, unknown>) => {
    const v = k.startsWith('sidebar:') ? buscar(k.slice(8)) : undefined
    return typeof v === 'string' ? v : String(o?.defaultValue ?? k)
  }
  const resultado = { t, i18n: { language: 'es' } }
  return { useTranslation: () => resultado }
})
vi.mock('@/api', () => ({
  default: {
    get: (url: string, config?: { deFondo?: boolean }) => {
      m.pedidas.push(url)
      if (url.endsWith('/work-orders/settings')) m.deFondo.push(config?.deFondo)
      return url.endsWith('/work-orders/settings') ? m.ajustes() : Promise.resolve({ data: { total: 0 } })
    },
  },
}))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    allVenues: [],
    checkModuleAccess: () => false,
    staffInfo: { role: 'OWNER' },
    activeVenue: { id: 'v1', slug: 'demo', status: 'ACTIVE', kycStatus: 'VERIFIED', settings: { enableShifts: true } },
  }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => p !== m.denied, canFeature: () => true, isLoading: false }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => true }) }))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({
  useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: m.whiteLabel, navigation: [], isFeatureEnabled: () => true }),
  getFeatureRoute: (c: string) => c,
}))
vi.mock('@/hooks/use-terminology', () => ({ useTerminology: () => ({ term: (k: string) => k }) }))
vi.mock('@/components/ui/sidebar', () => ({
  Sidebar: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  SidebarContent: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  SidebarFooter: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  SidebarHeader: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  SidebarRail: () => null,
  useSidebar: () => ({ state: 'expanded', isMobile: false }),
}))
vi.mock('@/components/Sidebar/nav-main', () => ({
  NavMain: (props: { subSidebarSections: Record<string, Item[]> }) => {
    m.captured = props
    return null
  },
}))
vi.mock('@/components/Sidebar/nav-user', () => ({ NavUser: () => null }))
vi.mock('@/components/Sidebar/venues-switcher', () => ({ VenuesSwitcher: () => null }))
vi.mock('@/components/Sidebar/AcceptPaymentTrigger', () => ({ AcceptPaymentTrigger: () => null }))

const usuario = { role: 'OWNER', firstName: 'Ana', lastName: 'Prueba', email: 'ana@example.com', photoUrl: '', venues: [] }
const ventas = () => m.captured!.subSidebarSections.sales ?? []
const encargos = () => ventas().find(i => i.url === 'work-orders')

/** Pinta el menú y espera a que la lectura de los ajustes acabe, bien o mal. */
async function pintar() {
  const cliente = new QueryClient()
  render(
    <QueryClientProvider client={cliente}>
      <AppSidebar user={usuario as never} />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(cliente.getQueryState(workOrderKeys.settings('v1'))?.status).toMatch(/success|error/))
  return cliente
}
const contesta = (data: unknown) => {
  m.ajustes = () => Promise.resolve({ data })
}

beforeEach(() => {
  m.captured = null
  m.denied = ''
  m.whiteLabel = false
  m.pedidas.length = 0
  m.deFondo.length = 0
  contesta({ available: false })
})

describe('Menú «Ventas» — Encargos', () => {
  it.each([
    ['escondida', { available: false }],
    ['una respuesta vacía', {}],
    ['una respuesta rara', '<html></html>'],
    ['sin cuerpo', null],
    ['prendida pero sin decir que se ofrece', { enabled: true, hasLive: true }],
  ])('%s: no sale', async (_caso, data) => {
    contesta(data)
    await pintar()
    expect(encargos()).toBeUndefined()
    expect(ventas().map(i => i.url)).toContain('orders')
  })

  it('con el SERVIDOR caído no sale, y no lo vuelve a intentar', async () => {
    m.ajustes = () => Promise.reject({ response: { status: 500 } })
    await pintar()
    expect(encargos()).toBeUndefined()
    expect(m.pedidas.filter(url => url === AJUSTES)).toHaveLength(1)
  })

  // `retry: false` no basta: `api.ts` repite cualquier GET que se corta y prende «Servidor no disponible» (`api.de-fondo.test.ts`).
  it('se lee de fondo: un corte ahí ni se repite ni avisa', async () => {
    await pintar()
    expect(m.deFondo).toEqual([true])
  })

  it('apagada y sin encargos vivos no sale', async () => {
    contesta({ available: true, enabled: false, hasLive: false })
    await pintar()
    expect(encargos()).toBeUndefined()
  })

  it.each([
    ['prendida', { enabled: true, hasLive: false }],
    ['apagada con un encargo vivo', { enabled: false, hasLive: true }],
  ])('%s sale, con su texto y su permiso', async (_caso, estado) => {
    contesta({ available: true, ...estado })
    await pintar()
    await waitFor(() => expect(encargos()).toMatchObject({ title: 'Encargos', permission: 'work-orders:read' }))
    expect(encargos()!.keywords).toContain('cotización')
  })

  it('al guardar los ajustes cambia sin recargar la página', async () => {
    contesta({ available: true, enabled: false, hasLive: false })
    const cliente = await pintar()
    act(() => void cliente.setQueryData(workOrderKeys.settings('v1'), { available: true, enabled: true, hasLive: false }))
    await waitFor(() => expect(encargos()).toBeDefined())
  })

  it('sin work-orders:read ni siquiera pregunta', async () => {
    m.denied = 'work-orders:read'
    contesta({ available: true, enabled: true, hasLive: true })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppSidebar user={usuario as never} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(m.pedidas.length).toBeGreaterThan(0)) // la de la máquina de efectivo sí salió
    expect(m.pedidas).not.toContain(AJUSTES)
    expect(encargos()).toBeUndefined()
  })

  it('en una sucursal de marca blanca no sale, como las demás funciones nuevas', async () => {
    m.whiteLabel = true
    contesta({ available: true, enabled: true, hasLive: true })
    await pintar()
    expect(encargos()).toBeUndefined()
  })
})
