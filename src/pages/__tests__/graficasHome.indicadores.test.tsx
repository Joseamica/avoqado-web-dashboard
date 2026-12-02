/**
 * «Gráficas (Home)»: las tarjetas de arriba que salían siempre en 0 (tablero hz:117e7d39:D1).
 *
 * Órdenes, artículos, clientes, comensales, horas y reservas llegan de `metrics/indicadores`; los descuentos, del desglose del
 * Resumen (`basic-metrics/ventas`). Mientras su lectura carga, la tarjeta espera; si falla o el periodo no tiene el dato, dice
 * «—» (nunca 0) y no hay flecha. La pantalla, las tarjetas y TanStack son de verdad: sólo se finge la red y el giro del negocio.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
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
    rutas: [] as Array<[RegExp, unknown]>,
    pedidas: [] as string[],
    categoria: 'RETAIL' as string,
    venue,
    t: (k: string, o?: unknown) => (typeof o === 'string' ? o : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k)),
    cuerpoVacio: { success: true, data: [], items: [], rows: [], total: 0, meta: {} } as unknown,
  }
})

vi.mock('@/api', () => {
  // La clave lleva las fechas: el periodo actual (2026) y el de comparación (2020) piden la MISMA ruta.
  const responder = async (url: string, config?: { params?: Record<string, unknown> }) => {
    const clave = config?.params ? `${url}?${new URLSearchParams(config.params as Record<string, string>)}` : url
    red.pedidas.push(clave)
    const ruta = red.rutas.find(([patron]) => patron.test(clave))
    if (ruta?.[1] instanceof Error) throw ruta[1]
    return { data: ruta ? ruta[1] : red.cuerpoVacio }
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
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ socket: null, isConnected: false }),
  SocketProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/home/sections/DashboardHeader', () => ({ DashboardHeader: () => <div data-testid="filtro-fechas" /> }))
// El tablero del giro, de verdad, pero sin las gráficas de abajo (no son de este arreglo).
vi.mock('@/hooks/use-dashboard-pack', async () => {
  const { getResolvedDashboard } = await import('@/config/dashboard-engine')
  return {
    useDashboardPack: () => ({ category: red.categoria, resolvedDashboard: { ...getResolvedDashboard(red.categoria as never), rows: [] } }),
  }
})
vi.mock('@/utils/datetime', async original => {
  const rango = (anio: number) => ({ from: new Date(Date.UTC(anio, 9, 1)), to: new Date(Date.UTC(anio, 9, 8)) })
  return {
    ...(await original<typeof import('@/utils/datetime')>()),
    getToday: () => rango(2026),
    getLast7Days: () => rango(2026),
    getLast30Days: () => rango(2026),
    getYesterday: () => rango(2020),
    getPreviousPeriod: () => rango(2020),
  }
})
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es', changeLanguage: () => {} } }),
  Trans: () => null,
}))

import HomeDashboardCharts from '@/pages/Reports/HomeDashboardCharts'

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

const BASICO = /basic-metrics\?fromDate=2026/
const BASICO_ANTES = /basic-metrics\?fromDate=2020/
const IND = /metrics\/indicadores\?fromDate=2026/
const IND_ANTES = /metrics\/indicadores\?fromDate=2020/
const VENTAS = /basic-metrics\/ventas\?fromDate=2026/
const VENTAS_ANTES = /basic-metrics\/ventas\?fromDate=2020/

const tarjetas = (totalAmount: number) => ({
  payments: [],
  reviews: [],
  paymentMethodsData: [],
  summary: { totalAmount, totalTransactions: 3, totalTips: 0, avgTipPercentage: 0 },
})
const indicadores = (
  o: { orders?: object; horas?: number | null; reservas?: object; sinPermiso?: boolean; sinReservas?: boolean } = {},
) => ({
  orderStats: { totalOrders: 4, avgItemsPerOrder: 2.5, uniqueCustomers: 7, avgCovers: 3, ...o.orders },
  laborStats: o.sinPermiso ? null : { totalLaborHours: o.horas === undefined ? 10 : o.horas, timeEntries: o.horas === null ? 0 : 2 },
  reservationStats: o.sinReservas ? null : { total: 8, noShowRate: 25, cancellationRate: 12.5, ...o.reservas },
})
const ventas = (discounts: number) => ({ ventas: { grossSales: 1100, discounts, refunds: 0, netSales: 1100 - discounts } })

let client: QueryClient
function pintar(categoria: string, rutas: Array<[RegExp, unknown]>) {
  red.categoria = categoria
  red.rutas = rutas
  red.pedidas = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <HomeDashboardCharts />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const sinConsultasEnCamino = () => waitFor(() => expect(client.isFetching()).toBe(0))
/** La tarjeta (Card) de un título: CardTitle → CardHeader → Card. */
const tarjeta = (titulo: string) => screen.getByText(titulo).parentElement!.parentElement as HTMLElement
const valor = (titulo: string) => tarjeta(titulo).querySelector('.text-2xl')?.textContent

beforeEach(() => onlineManager.setOnline(true))
afterEach(() => {
  cleanup()
  client?.clear()
})

describe('Gráficas (Home) · tarjetas con su propia lectura (hz:117e7d39:D1)', () => {
  it('tienda: artículos por venta, clientes únicos y descuentos salen del servidor, con su flecha contra el periodo anterior', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(25)],
      [IND, indicadores()],
      [IND_ANTES, indicadores({ orders: { uniqueCustomers: 5, avgItemsPerOrder: 2.5 } })],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('7'))
    await sinConsultasEnCamino()
    expect(valor('cards.avgItemsPerOrderRetail')).toBe('2.5')
    expect(valor('cards.totalDiscounts')).toMatch(/\$50\.00/)
    expect(within(tarjeta('cards.uniqueCustomers')).getByText(/40% vs/)).toBeInTheDocument()
    expect(within(tarjeta('cards.totalDiscounts')).getByText(/100% vs/)).toBeInTheDocument()
  })

  it('restaurante: sin checadas ni comensales dicen «—» con su razón, nunca 0, y sin flecha', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores({ horas: null, orders: { avgCovers: null } })],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalOrders')).toBe('4'))
    await sinConsultasEnCamino()
    expect(valor('cards.splh')).toBe('—')
    expect(within(tarjeta('cards.splh')).getByText('cards.sinDato.checadas')).toBeInTheDocument()
    expect(within(tarjeta('cards.splh')).queryByText(/vs/)).toBeNull()
    expect(valor('cards.avgCovers')).toBe('—')
    expect(within(tarjeta('cards.avgCovers')).getByText('cards.sinDato.comensales')).toBeInTheDocument()
  })

  it('restaurante con checadas: ventas por hora = lo cobrado sin propina ÷ horas', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores({ horas: 8 })],
      [IND_ANTES, indicadores({ horas: 8 })],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.splh')).toMatch(/\$125\.00/))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.splh')).getByText(/25% vs/)).toBeInTheDocument()
  })

  it('servicios: reservaciones y sus porcentajes; con 0 reservas el % dice «—» y el total dice 0', async () => {
    pintar('SERVICES', [
      [IND, indicadores({ reservas: { total: 0, noShowRate: null, cancellationRate: null } })],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalReservations')).toBe('0'))
    await sinConsultasEnCamino()
    expect(valor('cards.noShowRate')).toBe('—')
    expect(within(tarjeta('cards.noShowRate')).getByText('cards.sinDato.reservas')).toBeInTheDocument()
    expect(valor('cards.cancellationRate')).toBe('—')
  })

  it('🔴 si la lectura falla: sus tarjetas dicen «—» sin flecha, un aviso lo explica y «Reintentar» las trae', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(25)],
      [IND, new Error('se cayó')],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    const aviso = await screen.findByText('cards.lecturaCaida')
    await sinConsultasEnCamino()
    expect(valor('cards.uniqueCustomers')).toBe('—')
    expect(within(tarjeta('cards.uniqueCustomers')).queryByText(/vs/)).toBeNull()
    // La que sí llegó sigue con su dato: el descuento no depende de esta lectura.
    expect(valor('cards.totalDiscounts')).toMatch(/\$50\.00/)

    red.rutas = red.rutas.map(([p, r]) => [p, p === IND ? indicadores() : r])
    fireEvent.click(aviso.closest('[role="alert"]')!.querySelector('button')!)
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('7'))
    expect(screen.queryByText('cards.lecturaCaida')).toBeNull()
  })

  it('🔴 si sólo falla el periodo anterior: el dato se ve, pero sin flecha y con su aviso', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(25)],
      [IND, indicadores()],
      [IND_ANTES, new Error('se cayó')],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await screen.findByText('cards.comparacionCaida')
    await sinConsultasEnCamino()
    expect(valor('cards.uniqueCustomers')).toBe('7')
    expect(within(tarjeta('cards.uniqueCustomers')).queryByText(/vs/)).toBeNull()
    // Las de basic-metrics sí se comparan.
    expect(within(tarjeta('cards.totalSales')).queryByText(/25%/)).toBeInTheDocument()
  })

  it('🔴 Codex r1 #1: sin permiso de Asistencia, «Ventas por hora» dice «—» y por qué, no «sin horas»', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores({ sinPermiso: true })],
      [IND_ANTES, indicadores({ sinPermiso: true })],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalOrders')).toBe('4'))
    await sinConsultasEnCamino()
    expect(valor('cards.splh')).toBe('—')
    expect(within(tarjeta('cards.splh')).getByText('cards.sinPermiso.horas')).toBeInTheDocument()
    expect(within(tarjeta('cards.splh')).queryByText('cards.sinDato.checadas')).toBeNull()
  })

  it('🔴 Codex r1 #3: si cae el periodo anterior de las tarjetas base, nada se queda cargando y hay un aviso', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(25)],
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, new Error('se cayó')],
    ])
    await screen.findByText('newHome.performance.compareFailed')
    await sinConsultasEnCamino()
    expect(valor('cards.uniqueCustomers')).toBe('7')
    expect(tarjeta('cards.uniqueCustomers').querySelector('.animate-pulse')).toBeNull()
    expect(within(tarjeta('cards.uniqueCustomers')).queryByText(/vs/)).toBeNull()
    expect(screen.queryByText('cards.comparacionCaida')).toBeNull()
  })

  it('🔴 Codex r1 #9: contra un periodo anterior en 0 no hay flecha (antes, «+100 %» inventado)', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(25)],
      [IND, indicadores()],
      [IND_ANTES, indicadores({ orders: { uniqueCustomers: 0 } })],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('7'))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.uniqueCustomers')).queryByText(/vs/)).toBeNull()
    // Otra tarjeta con base distinta de 0 sí se compara.
    expect(within(tarjeta('cards.totalDiscounts')).getByText(/100% vs/)).toBeInTheDocument()
  })

  it('🔴 Codex r2 #3: sin permiso de Reservaciones, sus tarjetas dicen «—» y por qué', async () => {
    pintar('SERVICES', [
      [IND, indicadores({ sinReservas: true })],
      [IND_ANTES, indicadores({ sinReservas: true })],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalReservations')).toBe('—'))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.totalReservations')).getByText('cards.sinPermiso.reservas')).toBeInTheDocument()
    expect(valor('cards.noShowRate')).toBe('—')
    expect(within(tarjeta('cards.noShowRate')).getByText('cards.sinPermiso.reservas')).toBeInTheDocument()
  })

  it('🔴 Codex r2 #1: descuentos contra un periodo anterior de $0 no tienen flecha', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(0)],
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalDiscounts')).toMatch(/\$50\.00/))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.totalDiscounts')).queryByText(/vs/)).toBeNull()
  })

  it('regresión: un tablero sin esas tarjetas no pide ni los indicadores ni el desglose', async () => {
    pintar('OTHER', [
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await screen.findByText('cards.totalTransactions')
    await sinConsultasEnCamino()
    expect(red.pedidas.some(u => /indicadores|basic-metrics\/ventas/.test(u))).toBe(false)
  })
})
