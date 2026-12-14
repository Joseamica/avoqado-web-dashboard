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
    type: 'RESTAURANT' as string,
  }
  const traducciones: Array<[string, unknown]> = []
  return {
    rutas: [] as Array<[RegExp, unknown]>,
    /** Una respuesta que tarda: la consulta queda «en camino» hasta que la prueba la suelta. */
    esperarAntes: null as null | { patron: RegExp; promesa: Promise<unknown> },
    pedidas: [] as string[],
    /** Cada `t(clave, opciones)` que pidió la pantalla: así se ve qué nombre por giro le pasó. */
    traducciones,
    categoria: 'RETAIL' as string,
    /** El rol efectivo que devuelve `useAccess` (cambia con «Ver como»). */
    rol: 'OWNER' as string,
    venue,
    t: (k: string, o?: unknown) => {
      traducciones.push([k, o])
      return typeof o === 'string' ? o : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k)
    },
    cuerpoVacio: { success: true, data: [], items: [], rows: [], total: 0, meta: {} } as unknown,
  }
})

vi.mock('@/api', () => {
  // La clave lleva las fechas: el periodo actual (2026) y el de comparación (2020) piden la MISMA ruta.
  const responder = async (url: string, config?: { params?: Record<string, unknown> }) => {
    const clave = config?.params ? `${url}?${new URLSearchParams(config.params as Record<string, string>)}` : url
    red.pedidas.push(clave)
    if (red.esperarAntes?.patron.test(clave)) return { data: await red.esperarAntes.promesa }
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
vi.mock('@/hooks/use-access', async original => ({
  ...(await original<typeof import('@/hooks/use-access')>()),
  useAccess: () => ({
    role: red.rol,
    isLoading: false,
    can: () => true,
    canAny: () => true,
    canAll: () => true,
    getDataScope: () => 'venue',
  }),
}))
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

const tarjetas = (totalAmount: number, totalTransactions = 3) => ({
  payments: [],
  reviews: [],
  paymentMethodsData: [],
  summary: { totalAmount, totalTransactions, totalTips: 0, avgTipPercentage: 0 },
})
const indicadores = (o: { orders?: object; reservas?: object; sinReservas?: boolean } = {}) => ({
  orderStats: { totalOrders: 4, avgItemsPerOrder: 2.5, uniqueCustomers: 7, avgCovers: 3, ...o.orders },
  reservationStats: o.sinReservas ? null : { total: 8, noShowRate: 25, cancellationRate: 12.5, ...o.reservas },
})
const ventas = (discounts: number) => ({ ventas: { grossSales: 1100, discounts, refunds: 0, netSales: 1100 - discounts } })

let client: QueryClient
// El giro (`venue.type`) de un negocio de cada tablero: de él salen los nombres por giro (`sector-terminology.ts`).
const GIRO: Record<string, string> = {
  FOOD_SERVICE: 'RESTAURANT',
  RETAIL: 'RETAIL_STORE',
  SERVICES: 'SALON',
  ENTERTAINMENT: 'CINEMA',
  OTHER: 'OTHER',
}
function pintar(categoria: string, rutas: Array<[RegExp, unknown]>) {
  red.categoria = categoria
  red.venue.type = GIRO[categoria] ?? 'RESTAURANT'
  red.rutas = rutas
  red.esperarAntes = null
  red.pedidas = []
  red.traducciones.length = 0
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

  it('restaurante: sin comensales dice «—» con su razón, nunca 0, y sin flecha', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores({ orders: { avgCovers: null } })],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalOrders')).toBe('4'))
    await sinConsultasEnCamino()
    expect(valor('cards.avgCovers')).toBe('—')
    expect(within(tarjeta('cards.avgCovers')).queryByText(/vs/)).toBeNull()
    expect(within(tarjeta('cards.avgCovers')).getByText('cards.sinDato.comensales')).toBeInTheDocument()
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

  it('🔴 Codex r1 #9 y hz:117e7d39:D8: contra un periodo anterior en 0 dice «nuevo» (antes, «+100 %» inventado)', async () => {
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
    expect(within(tarjeta('cards.uniqueCustomers')).getByText(/comparison\.new vs/)).toBeInTheDocument()
    expect(within(tarjeta('cards.uniqueCustomers')).queryByText(/%/)).toBeNull()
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

  it('🔴 Codex r2 #1 y hz:117e7d39:D8: descuentos contra un periodo anterior de $0 dicen «nuevo», sin porcentaje', async () => {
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
    expect(within(tarjeta('cards.totalDiscounts')).getByText(/comparison\.new vs/)).toBeInTheDocument()
    expect(within(tarjeta('cards.totalDiscounts')).queryByText(/%/)).toBeNull()
  })

  it('founder «A» (2-dic): el tablero de restaurantes ya no trae «Ventas por hora laboral»; en su lugar, «Ticket promedio»', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(900)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.avgTicket')).toMatch(/\$300\.00/))
    await sinConsultasEnCamino()
    expect(screen.queryByText('cards.splh')).toBeNull()
  })

  it('nombres por giro (venue.type): una tienda lee «Sin ventas», y un restaurante también dice «Ventas» (hz:abdd85a0:D2 fase 3)', async () => {
    pintar('RETAIL', [
      [VENTAS, ventas(50)],
      [VENTAS_ANTES, ventas(25)],
      [IND, indicadores({ orders: { totalOrders: 0, avgItemsPerOrder: null } })],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.avgItemsPerOrderRetail')).toBe('—'))
    await sinConsultasEnCamino()
    expect(red.traducciones).toContainEqual(['cards.sinDato.ordenes', expect.objectContaining({ ordenes: 'ventas' })])
    cleanup()

    pintar('FOOD_SERVICE', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalOrders')).toBe('4'))
    expect(red.traducciones).toContainEqual(['cards.totalOrders', expect.objectContaining({ Ordenes: 'Ventas' })])
  })

  it('🔴 Codex r3 #1: «Ticket promedio» sin cobros dice «—» y por qué; contra un periodo sin cobros, sin flecha', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(0, 0)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.avgTicket')).toBe('—'))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.avgTicket')).getByText('cards.sinDato.cobros')).toBeInTheDocument()
    cleanup()

    pintar('FOOD_SERVICE', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(900)],
      [BASICO_ANTES, tarjetas(0, 0)],
    ])
    await waitFor(() => expect(valor('cards.avgTicket')).toMatch(/\$300\.00/))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.avgTicket')).queryByText(/vs/)).toBeNull()
  })

  it('🔴 Codex r4 #6: si faltaron cobros del QR anterior, «Ticket promedio» dice «—» y no afirma «Sin cobros»', async () => {
    pintar('FOOD_SERVICE', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, { ...tarjetas(900), legacyUnavailable: true }],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.avgTicket')).toBe('—'))
    await sinConsultasEnCamino()
    expect(within(tarjeta('cards.avgTicket')).getByText('cards.sinDato.cobrosIncompletos')).toBeInTheDocument()
    expect(within(tarjeta('cards.avgTicket')).queryByText('cards.sinDato.cobros')).toBeNull()
    expect(within(tarjeta('cards.avgTicket')).queryByText(/vs/)).toBeNull()
  })

  it('🔴 Codex r3 #3: los indicadores se piden con el rol efectivo en la llave (al cambiar con «Ver como», se vuelven a pedir)', async () => {
    red.rol = 'VIEWER'
    pintar('SERVICES', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalReservations')).toBe('8'))
    await sinConsultasEnCamino()
    const llaves = client
      .getQueryCache()
      .findAll({ queryKey: ['home_indicadores'] })
      .map(q => q.queryKey)
    expect(llaves.length).toBeGreaterThan(0)
    expect(llaves.every(k => k[2] === 'VIEWER')).toBe(true)
    red.rol = 'OWNER'
  })

  it('🔴 Codex r3 #4: en entretenimiento la tarjeta de cuentas dice «Compras totales», no «Entradas»', async () => {
    pintar('ENTERTAINMENT', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalOrdersEntertainment')).toBe('4'))
    expect(screen.queryByText('cards.totalOrders')).toBeNull()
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

/**
 * hz:117e7d39:D8 — UNA regla para toda flecha: contra $0, «nuevo»; si el periodo anterior (o el de hoy) no está al día, sin flecha.
 */
describe('Gráficas (Home) · flechas honestas (hz:117e7d39:D8)', () => {
  const heroe = () => screen.getByText('cards.totalSales').parentElement as HTMLElement

  it('«Total ventas» contra un periodo anterior de $0 dice «nuevo», nunca «+100 %»', async () => {
    pintar('RETAIL', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(0, 0)],
    ])
    await waitFor(() => expect(within(heroe()).getByText('comparison.new')).toBeInTheDocument())
    await sinConsultasEnCamino()
    expect(document.body.textContent).not.toMatch(/100%/)
    // Un promedio sin cobros antes no tiene base: ni «nuevo» ni «sin cambio».
    expect(within(tarjeta('cards.avgTicket')).queryByText(/vs/)).toBeNull()
  })

  it('una recarga del periodo anterior que falla quita las flechas viejas (TanStack guarda el dato)', async () => {
    pintar('RETAIL', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(within(heroe()).getByText(/25/)).toBeInTheDocument())
    await sinConsultasEnCamino()
    red.rutas = red.rutas.map(([p, r]) => [p, p === BASICO_ANTES ? new Error('500') : r])
    await client.refetchQueries({ queryKey: ['basic_metrics_compare'] }).catch(() => {})
    await waitFor(() => expect(within(heroe()).queryByText(/25/)).toBeNull())
    expect(within(tarjeta('cards.uniqueCustomers')).queryByText(/vs/)).toBeNull()
  })

  it('una recarga de HOY que falla también quita las flechas, aunque el periodo anterior esté bien (Codex r1 #3)', async () => {
    pintar('RETAIL', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(within(heroe()).getByText(/25/)).toBeInTheDocument())
    await sinConsultasEnCamino()
    red.rutas = red.rutas.map(([p, r]) => [p, p === BASICO ? new Error('500') : r])
    await client.refetchQueries({ queryKey: ['basic_metrics'] }).catch(() => {})
    await waitFor(() => expect(within(heroe()).queryByText(/25/)).toBeNull())
  })

  it('«Promedio propinas %» sin cobros dice «—», y 0.04 % → 0.06 % es +50 %, no «nuevo» (Codex r3 #3)', async () => {
    const conPropina = (pct: number, transacciones = 3) => ({
      ...tarjetas(1000, transacciones),
      summary: { totalAmount: 1000, totalTransactions: transacciones, totalTips: 10, avgTipPercentage: pct },
    })
    pintar('FOOD_SERVICE', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, conPropina(0.06)],
      [BASICO_ANTES, conPropina(0.04)],
    ])
    await waitFor(() => expect(within(tarjeta('cards.avgTipPercentage')).getByText(/50% vs/)).toBeInTheDocument())
    expect(within(tarjeta('cards.avgTipPercentage')).queryByText(/comparison\.new/)).toBeNull()
  })

  it('falla la lectura de hoy de una tarjeta: «—» sin pulso que se quede prendido (Codex r4 #1)', async () => {
    pintar('RETAIL', [
      [IND, new Error('500')],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('—'))
    await sinConsultasEnCamino()
    expect(tarjeta('cards.uniqueCustomers').querySelector('.animate-pulse')).toBeNull()
  })

  it('mientras el periodo anterior todavía no llega, nada avisa «no pudimos» (Codex r5 #1)', async () => {
    let soltarAyer: () => void = () => {}
    const ayerEnCamino = new Promise<void>(res => (soltarAyer = res))
    pintar('RETAIL', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
    ])
    red.esperarAntes = { patron: BASICO_ANTES, promesa: ayerEnCamino.then(() => tarjetas(800)) }
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('7'))
    expect(screen.queryByText('cards.comparacionCaida')).toBeNull()
    soltarAyer()
  })

  it('con cobros del QR anterior sin leer en el periodo anterior, ninguna tarjeta compara (Codex r1 #4)', async () => {
    pintar('RETAIL', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, { ...tarjetas(0, 0), legacyUnavailable: true }],
    ])
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('7'))
    await sinConsultasEnCamino()
    expect(within(heroe()).queryByText('comparison.new')).toBeNull()
    expect(document.body.textContent).not.toMatch(/ vs /)
  })
})

describe('Gráficas (Home) · periodo en curso (hz:117e7d39:D9)', () => {
  afterEach(() => vi.useRealTimers())

  it('🔴 Codex r1 #6: las ventas dicen «a la misma hora»; las reservas, que comparan contra el periodo completo, no', async () => {
    // A la mitad del periodo fingido (1–8 de octubre de 2026): el anterior se lee cortado.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 4)))
    pintar('SERVICES', [
      [IND, indicadores()],
      [IND_ANTES, indicadores({ reservas: { total: 4 } })],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.totalReservations')).toBe('8'))
    await sinConsultasEnCamino()

    expect(screen.getByText('vs comparison.untilSameTime')).toBeInTheDocument()
    await waitFor(() => expect(within(tarjeta('cards.totalReservations')).getByText(/vs comparison\.yesterday$/)).toBeInTheDocument())
    expect(within(tarjeta('cards.noShowRate')).queryByText(/untilSameTime/)).toBeNull()
  })
})

// hz:117e7d39:D6: «Gráficas (Home)» es legacy y comparte el hook del Inicio; NO pasa al día de negocio (Codex plan r2 #6).
describe('Gráficas (Home) · sigue con el día del calendario', () => {
  it('ninguna de sus peticiones lleva la marca diaDeNegocio y no enseña la leyenda del corte', async () => {
    pintar('RETAIL', [
      [IND, indicadores()],
      [IND_ANTES, indicadores()],
      [BASICO, tarjetas(1000)],
      [BASICO_ANTES, tarjetas(800)],
    ])
    await waitFor(() => expect(valor('cards.uniqueCustomers')).toBe('7'))
    await sinConsultasEnCamino()
    expect(red.pedidas.length).toBeGreaterThan(0)
    expect(red.pedidas.filter(p => p.includes('diaDeNegocio'))).toEqual([])
    expect(screen.queryByText('dateRange.leyendaDelCorte')).toBeNull()
  })
})
