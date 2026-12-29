// hz:0e9fdf20:D25: quien atiende la agenda (cajera, recepcionista) no ve en el menú páginas que no puede abrir. Se finge sólo lo que está
// fuera del menú; `AppSidebar` y sus listas son los de verdad.
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppSidebar } from '../app-sidebar'

type Item = {
  title: string
  url: string
  subSidebar?: string
  permission?: string
  premiumLocked?: boolean
  gatedFeature?: string
  keywords?: string[]
}

const m = vi.hoisted(() => ({
  captured: null as null | { items: Item[]; subSidebarSections: Record<string, Item[]> },
  denied: [] as string[],
  role: 'MANAGER',
  whiteLabel: false,
  planCompleto: true,
}))

vi.mock('react-i18next', async () => {
  const [rh, sidebar] = (await Promise.all([import('@/locales/es/rh.json'), import('@/locales/es/sidebar.json')])).map(
    x => x.default as unknown,
  )
  const bundles: Record<string, unknown> = { rh, sidebar }
  const buscar = (b: unknown, k: string) => k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown> | undefined)?.[p], b)
  const t = (k: string, o?: Record<string, unknown>) => {
    const [ns, ruta] = k.includes(':') ? k.split(':') : ['common', k]
    const v = buscar(bundles[ns], ruta)
    return typeof v === 'string' ? v : String(o?.defaultValue ?? k)
  }
  const resultado = { t, i18n: { language: 'es' } }
  return { useTranslation: () => resultado }
})
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}), useQuery: () => ({}) }))
vi.mock('@/api', () => ({ default: {} }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    allVenues: [],
    checkModuleAccess: () => false,
    staffInfo: { role: 'OWNER' },
    activeVenue: { id: 'v1', slug: 'demo', status: 'ACTIVE', kycStatus: 'VERIFIED', settings: { enableShifts: true } },
  }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !m.denied.includes(p), canFeature: () => true, role: m.role }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => m.planCompleto }) }))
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
  NavMain: (props: { items: Item[]; subSidebarSections: Record<string, Item[]> }) => {
    m.captured = props
    return null
  },
}))
vi.mock('@/components/Sidebar/nav-user', () => ({ NavUser: () => null }))
vi.mock('@/components/Sidebar/venues-switcher', () => ({ VenuesSwitcher: () => null }))
vi.mock('@/components/Sidebar/AcceptPaymentTrigger', () => ({ AcceptPaymentTrigger: () => null }))

const usuario = { role: 'OWNER', firstName: 'Ana', lastName: 'Prueba', email: 'ana@example.com', photoUrl: '', venues: [] }
const reservas = () => {
  render(<AppSidebar user={usuario as never} />)
  return (m.captured!.subSidebarSections.reservations ?? []).map(i => i.url)
}
const AGENDA = ['reservations', 'reservations/calendar', 'reservations/waitlist', 'reservations/passes']

beforeEach(() => {
  m.captured = null
  m.denied = []
  m.role = 'MANAGER'
})

describe('Menú «Reservaciones»', () => {
  it('🔴 sin «Configurar reservaciones» quedan la agenda y la lista de espera, sin «Reservas en línea» ni «Ajustes»', () => {
    m.denied = ['reservations:configure']
    m.role = 'CASHIER'
    expect(reservas()).toEqual(AGENDA)
  })

  it.each(['MANAGER', 'ADMIN', 'OWNER'])('🔴 sin la casilla, %s conserva los dos grupos: adentro hay cosas con su propio permiso', role => {
    m.denied = ['reservations:configure']
    m.role = role
    expect(reservas()).toEqual([...AGENDA, '#reservations-online', '#reservations-settings'])
  })

  it('con la casilla salen también los dos grupos', () => {
    expect(reservas()).toEqual([...AGENDA, '#reservations-online', '#reservations-settings'])
  })
})
