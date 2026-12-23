/**
 * «Ventas por hora laboral» (hz:117e7d39:D5; founder «a», 2-dic): una fila más en «Rendimiento» del Inicio, sólo en restaurantes y para
 * quien ve Asistencia. Lo cobrado ÷ las horas del checador en días de negocio (4:00 a. m.), con la cuenta a la vista; «—» con su razón
 * cuando no hay cifra, nunca $0 ni una flecha inventada. El hook es el de verdad (TanStack real); la red es fingida.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  porHora: (() => Promise.resolve({})) as () => Promise<unknown>,
  pedidos: [] as Array<Record<string, string>>,
  categoria: 'FOOD_SERVICE',
  comparaFalla: false,
  hoy: null as null | { from: Date; to: Date },
  hash: '',
  puedeAsistencia: true,
  ANIO_COMPARA: 2020,
  navegar: [] as string[],
}))
vi.mock('@/services/dashboard.progressive.service', () => ({
  DashboardProgressiveService: class {
    getBasicMetrics(rango: { from: Date }) {
      if (m.comparaFalla && rango.from.getUTCFullYear() === m.ANIO_COMPARA) return Promise.reject(new Error('500'))
      return Promise.resolve({
        summary: { totalAmount: 1200, totalTips: 0, avgTipPercentage: 0, totalTransactions: 3 },
        payments: [],
        reviews: [],
      })
    }
    getVentasDelInicio() {
      return Promise.resolve({ ventas: { grossSales: 1200, discounts: 0, refunds: 0, netSales: 1200 } })
    }
    getVentasPorHoraLaboral(dias: Record<string, string>) {
      m.pedidos.push(dias)
      return m.porHora()
    }
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/services/availableBalance.service', () => ({
  getSettlementCalendar: () => Promise.resolve({ data: [] }),
  TransactionCardType: {},
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { name: 'Mi negocio' } }),
}))
vi.mock('@/hooks/use-dashboard-sector', () => ({ useDashboardSector: () => ({ category: m.categoria }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => true }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: 'OWNER', can: (p: string) => p !== 'attendance:read' || m.puedeAsistencia }),
}))
vi.mock('@/utils/datetime', async importOriginal => {
  const rango = (anio: number) => ({ from: new Date(Date.UTC(anio, 9, 1)), to: new Date(Date.UTC(anio, 9, 2)) })
  return {
    ...(await importOriginal<typeof import('@/utils/datetime')>()),
    useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
    getToday: () => m.hoy ?? rango(2026),
    getLast30Days: () => rango(2026),
    getLast7Days: () => rango(2026),
    getYesterday: () => rango(2020),
    getPreviousPeriod: () => rango(2020),
  }
})
vi.mock('@/utils/dashboard-comparison', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/dashboard-comparison')>()),
  buildCompareOptions: () => [],
  detectRangeKind: () => 'day',
}))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/home/McpAnnouncementBanner', () => ({ McpAnnouncementBanner: () => null }))
vi.mock('@/components/home/McpConnectCard', () => ({ McpConnectCard: () => null }))
vi.mock('@/components/announcements/AnnouncementBanner', () => ({ AnnouncementBanner: () => null }))
vi.mock('@/components/onboarding/HomeSetupChecklist', () => ({ HomeSetupChecklist: () => null }))
vi.mock('@/components/onboarding/PaymentActivationCard', () => ({ PaymentActivationCard: () => null }))
vi.mock('@/components/home/HomeDatePicker', () => ({ HomeDatePicker: () => <div data-testid="filtro-fechas" /> }))
vi.mock('@/components/home/PerformanceChart', () => ({ PerformanceChart: () => <div data-testid="grafica" /> }))
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => (ruta: string) => m.navegar.push(ruta),
}))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))
vi.mock('react-i18next', () => ({
  // La llave y sus valores, para ver qué cuenta enseña la fila.
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && typeof o === 'object' ? `${k}|${Object.values(o).join('|')}` : k),
    i18n: { language: 'es' },
  }),
  Trans: () => null,
}))

import Home from '../Home'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

const FILA = 'newHome.performance.details.salesPerLaborHour'
const periodo = (o: Record<string, unknown> = {}) => ({
  inicio: '2026-09-30T10:00:00.000Z',
  fin: '2026-10-01T10:00:00.000Z',
  enCurso: false,
  cobrado: 1200,
  segundos: 14400,
  checadas: 3,
  porRevisar: 0,
  ventasPorHora: 300,
  ...o,
})

let client: QueryClient
function pintar() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/home${m.hash}`]}>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const fila = () => screen.getByText(FILA).closest('[data-testid="fila-ventas-por-hora"]') as HTMLElement

beforeEach(() => {
  onlineManager.setOnline(true)
  m.pedidos = []
  m.navegar = []
  m.categoria = 'FOOD_SERVICE'
  m.puedeAsistencia = true
  m.comparaFalla = false
  m.hash = ''
  m.hoy = null
  m.porHora = () => Promise.resolve({ checadorApagado: false, actual: periodo(), anterior: periodo({ cobrado: 1000, ventasPorHora: 250 }) })
})
afterEach(() => client?.clear())

describe('Inicio › Rendimiento › Ventas por hora laboral (hz:117e7d39:D5)', () => {
  it('restaurante con Asistencia: la cifra, la cuenta debajo y la flecha contra el periodo de comparación', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    expect(fila()).toHaveTextContent('newHome.performance.porHora.cuenta|$1,200.00|4 h')
    expect(fila()).toHaveTextContent('+20%')
    // Pide los días de negocio del periodo y de su comparación, en la zona del negocio.
    expect(m.pedidos[0]).toMatchObject({
      desde: '2026-09-30',
      hasta: '2026-10-01',
      anteriorDesde: '2020-09-30',
      anteriorHasta: '2020-10-01',
    })
  })

  it('otro giro (tienda) o sin permiso de Asistencia: no hay fila y no se pide nada', async () => {
    m.categoria = 'RETAIL'
    pintar()
    await screen.findByText('newHome.performance.details.grossSales')
    expect(screen.queryByText(FILA)).toBeNull()
    client.clear()
    m.categoria = 'FOOD_SERVICE'
    m.puedeAsistencia = false
    pintar()
    await screen.findAllByText('newHome.performance.details.grossSales')
    expect(screen.queryByText(FILA)).toBeNull()
    expect(m.pedidos).toHaveLength(0)
  })

  it('checador apagado: «—» con la razón y la liga a Asistencia, sin flecha', async () => {
    m.porHora = () =>
      Promise.resolve({
        checadorApagado: true,
        actual: periodo({ ventasPorHora: null }),
        anterior: periodo({ ventasPorHora: null }),
      })
    pintar()
    const liga = await screen.findByRole('button', { name: 'newHome.performance.porHora.checadorApagado' })
    expect(fila()).toHaveTextContent('—')
    expect(fila()).not.toHaveTextContent('%')
    fireEvent.click(liga)
    expect(m.navegar).toContain('/venues/x/asistencia')
  })

  it('sin horas en el checador: «—» y lo dice (no $0); con checadas por revisar, lo avisa', async () => {
    m.porHora = () =>
      Promise.resolve({ checadorApagado: false, actual: periodo({ segundos: 0, ventasPorHora: null, porRevisar: 2 }), anterior: periodo() })
    pintar()
    await screen.findByText(FILA)
    await waitFor(() => expect(fila()).toHaveTextContent('newHome.performance.porHora.sinHoras'))
    expect(fila()).toHaveTextContent('—')
    expect(fila()).not.toHaveTextContent('$0.00/h')
    expect(screen.getByRole('button', { name: 'newHome.performance.porHora.porRevisar|2' })).toBeInTheDocument()
  })

  it('con horas y sin cobros: $0.00/h es dato; contra un periodo sin horas, sin flecha', async () => {
    m.porHora = () =>
      Promise.resolve({
        checadorApagado: false,
        actual: periodo({ cobrado: 0, ventasPorHora: 0 }),
        anterior: periodo({ segundos: 0, ventasPorHora: null }),
      })
    pintar()
    await screen.findByText('$0.00/h')
    expect(fila()).not.toHaveTextContent('%')
  })

  it('cobros por leer del QR anterior: «—» con la razón', async () => {
    m.porHora = () =>
      Promise.resolve({ checadorApagado: false, actual: periodo({ legacyUnavailable: true, ventasPorHora: null }), anterior: periodo() })
    pintar()
    await screen.findByText('newHome.performance.porHora.cobrosIncompletos')
    expect(fila()).toHaveTextContent('—')
  })

  it('si falla: «—», «No se pudo leer» y «Reintentar», que vuelve a pedir y pinta la cifra', async () => {
    m.porHora = () => Promise.reject(new Error('500'))
    pintar()
    const reintentar = await screen.findByRole('button', { name: 'newHome.performance.porHora.reintentar' })
    expect(fila()).toHaveTextContent('newHome.performance.porHora.noSePudo')
    expect(fila()).not.toHaveTextContent('%')
    m.porHora = () => Promise.resolve({ checadorApagado: false, actual: periodo(), anterior: null })
    fireEvent.click(reintentar)
    await screen.findByText('$300.00/h')
    await waitFor(() => expect(m.pedidos.length).toBeGreaterThanOrEqual(2))
  })

  it('Codex panel r1 #9: un minuto registrado se ve como «1 min», no «÷ 0 h»', async () => {
    m.porHora = () =>
      Promise.resolve({ checadorApagado: false, actual: periodo({ cobrado: 60, segundos: 60, ventasPorHora: 3600 }), anterior: null })
    pintar()
    await screen.findByText('$3,600.00/h')
    expect(fila()).toHaveTextContent('newHome.performance.porHora.cuenta|$60.00|1 min')
  })

  it('Codex panel r1 #6: si el periodo de comparación del Inicio no se pudo leer, esta fila tampoco compara', async () => {
    m.comparaFalla = true
    pintar()
    await screen.findByText('$300.00/h')
    await screen.findByText('newHome.performance.compareFailed')
    expect(fila()).not.toHaveTextContent('%')
  })

  it('Codex panel r1 #3: sin red a media recarga, no se queda la cifra vieja: «No se pudo leer» y «Reintentar»', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    onlineManager.setOnline(false)
    void client.refetchQueries({ queryKey: ['home_ventas_por_hora'] })
    await screen.findByRole('button', { name: 'newHome.performance.porHora.reintentar' })
    expect(fila()).not.toHaveTextContent('$300.00/h')
    onlineManager.setOnline(true)
  })

  it('Codex panel r1 #5: con «Centro de negocios» a la vista no se pide', async () => {
    m.hash = '#business'
    pintar()
    await waitFor(() => expect(screen.queryByText('newHome.performance.netSales')).toBeNull())
    await new Promise(r => setTimeout(r, 300))
    expect(m.pedidos).toHaveLength(0)
  })

  it('Codex panel r2 #5: menos de un minuto se cuenta en segundos («10 s»), como la cifra', async () => {
    m.porHora = () =>
      Promise.resolve({ checadorApagado: false, actual: periodo({ cobrado: 60, segundos: 10, ventasPorHora: 21600 }), anterior: null })
    pintar()
    await screen.findByText('$21,600.00/h')
    expect(fila()).toHaveTextContent('newHome.performance.porHora.cuenta|$60.00|10 s')
  })

  it('Codex panel r3 #2: menos de un segundo también se cuenta («0.4 s»), nunca un divisor vacío', async () => {
    m.porHora = () =>
      Promise.resolve({ checadorApagado: false, actual: periodo({ cobrado: 60, segundos: 0.4, ventasPorHora: 540000 }), anterior: null })
    pintar()
    await screen.findByText('$540,000.00/h')
    expect(fila()).toHaveTextContent('newHome.performance.porHora.cuenta|$60.00|0.4 s')
  })

  it('Codex panel r2 #6: más de 366 días no se pide y la fila dice el límite (no «Reintentar»)', async () => {
    m.hoy = { from: new Date(Date.UTC(2025, 0, 1, 12)), to: new Date(Date.UTC(2026, 0, 2, 12)) }
    pintar()
    await screen.findByText('newHome.performance.porHora.demasiadosDias')
    expect(screen.queryByRole('button', { name: 'newHome.performance.porHora.reintentar' })).toBeNull()
    expect(m.pedidos).toHaveLength(0)
  })
})
