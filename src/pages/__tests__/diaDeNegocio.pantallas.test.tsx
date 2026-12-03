/**
 * hz:117e7d39:D6 — las pantallas de la fase 1 cortan el día a las 4:00 a. m. en la zona del negocio, piden con la marca
 * `diaDeNegocio=1` (el SERVIDOR agrupa igual) y lo dicen con la leyenda junto a su selector de fechas. Las demás (lo fiscal, Reseñas)
 * quedan como hoy: sin leyenda, sin marca y con el día del calendario.
 *
 * Mismo arnés que cobrosQrIncompletos.pantallas.test.tsx: la pantalla, las fechas y TanStack son de verdad; sólo se finge la red
 * (`@/api`), quién mira y el reloj (la 1:30 del 6-dic en la Ciudad de México: el día de negocio que corre todavía es el 5).
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, configure, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => {
  const venue = {
    id: 'v1',
    name: 'Mi negocio',
    slug: 'mi-negocio',
    organizationId: 'o1',
    role: 'OWNER',
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    modules: [],
    features: [],
  }
  return {
    pedidas: [] as Array<{ url: string; params: Record<string, unknown> }>,
    rutas: [] as Array<[RegExp, unknown]>,
    venue,
    t: (k: string, o?: unknown) => (typeof o === 'string' ? o : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k)),
  }
})

vi.mock('@/api', () => {
  // Sólo importa con qué salió cada lectura: sin una respuesta dada, se queda en camino (una vacía tumbaría la pantalla después).
  const responder = async (url: string, config?: { params?: Record<string, unknown> }) => {
    red.pedidas.push({ url, params: config?.params ?? {} })
    const ruta = red.rutas.find(([patron]) => patron.test(url))
    return ruta ? { data: ruta[1] } : new Promise(() => {})
  }
  const cliente = {
    get: responder,
    post: responder,
    put: responder,
    patch: responder,
    delete: responder,
    interceptors: { request: { use() {} }, response: { use() {} } },
  }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})
vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: { id: 'u1', role: 'OWNER', venues: [red.venue] },
    staffInfo: { id: 'u1', role: 'OWNER' },
    isAuthenticated: true,
    isLoading: false,
    activeVenue: red.venue,
    allVenues: [red.venue],
    checkFeatureAccess: () => true,
    checkModuleAccess: () => true,
    getVenueBySlug: () => red.venue,
  }),
}))
vi.mock('@/hooks/use-current-venue', async original => ({
  ...(await original<typeof import('@/hooks/use-current-venue')>()),
  useCurrentVenue: () => ({
    venueId: 'v1',
    venueSlug: 'mi-negocio',
    venue: red.venue,
    fullBasePath: '/venues/mi-negocio',
    basePath: '/venues/mi-negocio',
    isLoading: false,
  }),
}))
vi.mock('@/hooks/use-access', async original => ({
  ...(await original<typeof import('@/hooks/use-access')>()),
  useAccess: () => ({
    role: 'OWNER',
    can: () => true,
    canAny: () => true,
    canAll: () => true,
    getDataScope: () => 'venue',
    isLoading: false,
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', async original => ({
  ...(await original<typeof import('@/hooks/use-tier-feature-access')>()),
  useTierFeatureAccess: () => ({ hasAccess: true, isLoading: false, isResolved: true, requiredTier: null }),
  useVenueTier: () => ({ hasFeatureAccess: () => true, isLoading: false, isResolved: true }),
}))
vi.mock('@/context/BreadcrumbContext', async original => ({
  ...(await original<typeof import('@/context/BreadcrumbContext')>()),
  useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }),
}))
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ socket: null, isConnected: false }),
  SocketProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
// El selector de verdad tiene su propia prueba (date-range-picker.zona.test.tsx): aquí sólo dice con qué hora del corte se montó.
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ horaDeCorte }: { horaDeCorte?: number }) => <div data-testid="filtro-fechas" data-hora={horaDeCorte ?? 0} />,
}))
vi.mock('@/pages/Reports/components/ExchangesToReviewSection', () => ({ ExchangesToReviewSection: () => null }))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/settlement/SettlementWeekStrip', () => ({ SettlementWeekStrip: () => null }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es', changeLanguage: () => {} } }),
  Trans: () => null,
}))

import Payments from '@/pages/Payment/Payments'
import AppliedDiscounts from '@/pages/Reports/AppliedDiscounts'
import BankAndCash from '@/pages/Reports/BankAndCash'
import BusinessSummary from '@/pages/Reports/BusinessSummary'
import IncomeStatement from '@/pages/Reports/IncomeStatement'
import PaymentMethods from '@/pages/Reports/PaymentMethods'
import PromotionSales from '@/pages/Reports/PromotionSales'
import Refunds from '@/pages/Reports/Refunds'
import SalesByCategory from '@/pages/Reports/SalesByCategory'
import SalesByItem from '@/pages/Reports/SalesByItem'
import Reviews from '@/pages/Review/Reviews'
import TenderTypes from '@/pages/Settings/TenderTypes'
import { GiftCardReports } from '@/pages/GiftCards/components/GiftCardReports'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Element.prototype.scrollIntoView = () => {}
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
} as unknown as typeof IntersectionObserver
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 8_000 })

const LEYENDA = 'dateRange.leyendaDelCorte'
/** El día de negocio empieza a las 4:00 en la Ciudad de México = 10:00Z. */
const A_LAS_4 = /T10:00:00\.000Z$/

let client: QueryClient
function pintar(pantalla: ReactElement, rutas: Array<[RegExp, unknown]> = []) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T07:30:00.000Z')) // 1:30 del 6-dic
  red.pedidas = []
  red.rutas = rutas
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{pantalla}</MemoryRouter>
    </QueryClientProvider>,
  )
}
const pedida = (ruta: RegExp) => red.pedidas.find(p => ruta.test(p.url))

beforeEach(() => onlineManager.setOnline(true))
afterEach(() => {
  cleanup()
  client?.clear()
  vi.useRealTimers()
})

type Caso = {
  nombre: string
  pantalla: () => ReactElement
  /** La petición del reporte. */
  ruta: RegExp
  /** El parámetro con el inicio del periodo (instante). */
  desde?: string
  /** Lleva la marca: las rutas que el SERVIDOR agrupa por día. Pagos filtra por instante: el corte ya viaja en el instante. */
  marca: boolean
  /** Tiene el selector de fechas compartido. */
  selector: boolean
  /** Lo que contesta el servidor, si con la respuesta vacía la pantalla no enseña la parte con fechas. */
  rutas?: Array<[RegExp, unknown]>
}
/** «Lo que te costaron» sólo sale (con su periodo) si hubo cobros con un tipo propio. */
const COMISIONES = {
  from: '2026-11-06',
  to: '2026-12-05',
  rows: [{ tenderTypeId: 't1', tenderLabel: 'Vale', count: 1, gross: 100, commission: 5, net: 95 }],
  totalGross: 100,
  totalCommission: 5,
  totalNet: 95,
}

const FASE_1: Caso[] = [
  {
    nombre: 'Formas de pago',
    pantalla: () => <PaymentMethods />,
    ruta: /reports\/sales-summary/,
    desde: 'startDate',
    marca: true,
    selector: true,
  },
  {
    nombre: 'Ventas por producto',
    pantalla: () => <SalesByItem />,
    ruta: /reports\/sales-by-item/,
    desde: 'startDate',
    marca: true,
    selector: true,
  },
  {
    nombre: 'Ventas por categoría',
    pantalla: () => <SalesByCategory />,
    ruta: /reports\/sales-by-item/,
    desde: 'startDate',
    marca: true,
    selector: true,
  },
  { nombre: 'Reembolsos', pantalla: () => <Refunds />, ruta: /reports\/refunds/, desde: 'startDate', marca: true, selector: true },
  {
    nombre: 'Descuentos aplicados',
    pantalla: () => <AppliedDiscounts />,
    ruta: /discounts\/applied/,
    desde: 'from',
    marca: true,
    selector: true,
  },
  {
    nombre: 'Promociones',
    pantalla: () => <PromotionSales />,
    ruta: /reports\/promotions/,
    desde: 'startDate',
    marca: true,
    selector: true,
  },
  {
    nombre: 'Pagos (365 días)',
    pantalla: () => <Payments />,
    ruta: /venues\/v1\/payments$/,
    desde: 'startDate',
    marca: false,
    selector: true,
  },
  {
    nombre: 'Tipos de pago: lo que te costaron',
    pantalla: () => <TenderTypes />,
    ruta: /tender-types\/commissions/,
    marca: true,
    selector: false,
    rutas: [
      [/tender-types\/commissions/, COMISIONES],
      [/tender-types$/, { tenderTypes: [] }],
    ],
  },
  {
    nombre: 'Tarjetas de regalo: resumen',
    pantalla: () => <GiftCardReports venueId="v1" />,
    ruta: /gift-cards\/summary/,
    marca: true,
    selector: false,
  },
]

describe('pantallas de la fase 1', () => {
  it.each(FASE_1.map(c => [c.nombre, c] as const))('%s: corte a las 4:00, marca y leyenda', async (_nombre, caso) => {
    pintar(caso.pantalla(), caso.rutas)
    await waitFor(() => expect(pedida(caso.ruta)).toBeDefined())
    const p = pedida(caso.ruta)!.params
    if (caso.marca) expect(p.diaDeNegocio).toBe('1')
    else expect(p).not.toHaveProperty('diaDeNegocio')
    if (caso.desde) expect(String(p[caso.desde])).toMatch(A_LAS_4)
    if (caso.selector) expect(screen.getByTestId('filtro-fechas')).toHaveAttribute('data-hora', '4')
    expect((await screen.findAllByText(LEYENDA)).length).toBeGreaterThan(0)
  })

  it('Tarjetas de regalo: a la 1:30 el periodo por omisión termina en el día de negocio del 5 (no el 6) y empieza el 1.º del mes', async () => {
    pintar(<GiftCardReports venueId="v1" />)
    await waitFor(() => expect(pedida(/gift-cards\/summary/)).toBeDefined())
    expect(pedida(/gift-cards\/summary/)!.params).toMatchObject({ from: '2026-12-01', to: '2026-12-05' })
  })
})

const NO_CAMBIAN: Array<[string, () => ReactElement]> = [
  ['Estado de resultados (fiscal)', () => <IncomeStatement />],
  ['Resumen del negocio', () => <BusinessSummary />],
  ['Bancos y efectivo (fiscal)', () => <BankAndCash />],
  ['Reseñas', () => <Reviews />],
]

describe('pantallas que NO cambian', () => {
  it.each(NO_CAMBIAN)('%s: sin leyenda, sin marca y con el día del calendario', async (_nombre, pantalla) => {
    pintar(pantalla())
    await waitFor(() => expect(red.pedidas.length).toBeGreaterThan(0))
    // La pantalla sí se pintó (con su selector de fechas): no pasa por haberse caído.
    const selectores = screen.getAllByTestId('filtro-fechas')
    for (const selector of selectores) expect(selector).toHaveAttribute('data-hora', '0')
    expect(screen.queryByText(LEYENDA)).toBeNull()
    for (const p of red.pedidas) expect(p.params).not.toHaveProperty('diaDeNegocio')
  })
})
