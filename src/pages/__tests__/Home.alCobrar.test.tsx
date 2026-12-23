/**
 * El Inicio se pone al día solo al cobrar (hz:117e7d39:D2). El SERVIDOR avisa cada cobro con `payment_completed`; el Inicio escuchaba
 * `updateDashboard`, que nadie manda, y el dueño no veía el cobro hasta recargar. Una ráfaga de cobros es UNA relectura del periodo
 * actual; el anterior no cambia. El hook es el de verdad (TanStack real); la red y el socket son fingidos.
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
  lecturas: { actual: 0, compara: 0, ventas: 0 },
  demoraActual: 0,
  socket: { connected: true, handlers: {} as Record<string, () => void> },
  rangos: [] as string[],
  colgarRango: null as null | string,
  alCobrar: null as null | ((e: { venueId: string }) => void),
}))
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({
    socket: {
      get connected() {
        return m.socket.connected
      },
      on: (e: string, fn: () => void) => (m.socket.handlers[e] = fn),
      off: (e: string) => delete m.socket.handlers[e],
    },
  }),
}))
vi.mock('@/hooks/use-payment-socket-events', () => ({
  usePaymentSocketEvents: (_venueId: string, c: { onPaymentCompleted?: (e: { venueId: string }) => void }) => {
    m.alCobrar = c.onPaymentCompleted ?? null
  },
}))
vi.mock('@/services/dashboard.progressive.service', () => ({
  DashboardProgressiveService: class {
    getBasicMetrics(rango: { from: Date }) {
      if (rango.from.getUTCFullYear() === m.ANIO_COMPARA) m.lecturas.compara++
      else {
        m.lecturas.actual++
        m.rangos.push(rango.from.toISOString())
        if (m.colgarRango && rango.from.toISOString().startsWith(m.colgarRango)) return new Promise(() => {})
      }
      if (m.comparaFalla && rango.from.getUTCFullYear() === m.ANIO_COMPARA) return Promise.reject(new Error('500'))
      if (m.demoraActual && rango.from.getUTCFullYear() !== m.ANIO_COMPARA) {
        const n = m.lecturas.actual
        return new Promise(r =>
          setTimeout(
            () =>
              r({
                summary: { totalAmount: 1200, totalTips: 0, avgTipPercentage: 0, totalTransactions: 100 + n },
                payments: [],
                reviews: [],
              }),
            m.demoraActual,
          ),
        )
      }
      return Promise.resolve({
        summary: { totalAmount: 1200, totalTips: 0, avgTipPercentage: 0, totalTransactions: 3 },
        payments: [],
        reviews: [],
      })
    }
    getVentasDelInicio(rango: { from: Date }) {
      if (rango.from.getUTCFullYear() !== m.ANIO_COMPARA) m.lecturas.ventas++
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
  // Una sola opción, la del año de comparación: al cambiar de fecha el Inicio aplica la primera (desde D9) y sin ninguna tronaba.
  buildCompareOptions: () => [
    {
      id: 'day',
      labelKey: 'day',
      sublabel: '',
      range: { from: new Date(Date.UTC(2020, 9, 1)), to: new Date(Date.UTC(2020, 9, 2)) },
      compareType: 'day',
    },
  ],
  detectRangeKind: () => 'day',
}))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/home/McpAnnouncementBanner', () => ({ McpAnnouncementBanner: () => null }))
vi.mock('@/components/home/McpConnectCard', () => ({ McpConnectCard: () => null }))
vi.mock('@/components/announcements/AnnouncementBanner', () => ({ AnnouncementBanner: () => null }))
vi.mock('@/components/onboarding/HomeSetupChecklist', () => ({ HomeSetupChecklist: () => null }))
vi.mock('@/components/onboarding/PaymentActivationCard', () => ({ PaymentActivationCard: () => null }))
vi.mock('@/components/home/HomeDatePicker', () => ({
  // Un botón que elige otro periodo (5 de octubre), para cambiar el filtro a media lectura.
  HomeDatePicker: ({ onChange }: { onChange: (r: { from: Date; to: Date }) => void }) => (
    <>
      <button
        data-testid="filtro-fechas"
        onClick={() => onChange({ from: new Date(Date.UTC(2026, 9, 5)), to: new Date(Date.UTC(2026, 9, 6)) })}
      />
      {/* Y otro que regresa al periodo de inicio (1 de octubre). */}
      <button
        data-testid="filtro-volver"
        onClick={() => onChange({ from: new Date(Date.UTC(2026, 9, 1)), to: new Date(Date.UTC(2026, 9, 2)) })}
      />
    </>
  ),
}))
vi.mock('@/components/home/PerformanceChart', () => ({ PerformanceChart: () => <div data-testid="grafica" /> }))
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
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/home${m.hash}`]}>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  onlineManager.setOnline(true)
  m.pedidos = []
  m.categoria = 'FOOD_SERVICE'
  m.puedeAsistencia = true
  m.comparaFalla = false
  m.hash = ''
  m.hoy = null
  m.lecturas = { actual: 0, compara: 0, ventas: 0 }
  m.alCobrar = null
  m.demoraActual = 0
  m.socket.handlers = {}
  m.socket.connected = true
  m.rangos = []
  m.colgarRango = null
  m.porHora = () => Promise.resolve({ checadorApagado: false, actual: periodo(), anterior: periodo({ cobrado: 1000, ventasPorHora: 250 }) })
})
afterEach(() => client?.clear())

const cobro = (venueId = 'v1') => m.alCobrar?.({ venueId })
const pausa = (ms: number) => new Promise(r => setTimeout(r, ms))

describe('Inicio › se pone al día solo al cobrar (hz:117e7d39:D2)', () => {
  it('tres cobros seguidos: UNA relectura de las cifras de hoy (tarjetas, desglose y ventas por hora), no del periodo anterior', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    await waitFor(() => expect(m.lecturas.ventas).toBe(1))
    const antes = { ...m.lecturas, porHora: m.pedidos.length }
    cobro()
    cobro()
    await pausa(300)
    cobro()
    await waitFor(() => expect(m.lecturas.actual).toBe(antes.actual + 1), { timeout: 5000 })
    await waitFor(() => expect(m.lecturas.ventas).toBe(antes.ventas + 1))
    await waitFor(() => expect(m.pedidos.length).toBe(antes.porHora + 1))
    await pausa(1500)
    expect(m.lecturas).toEqual({ actual: antes.actual + 1, compara: antes.compara, ventas: antes.ventas + 1 })
    expect(m.pedidos.length).toBe(antes.porHora + 1)
  })

  it('un cobro de OTRO negocio no relee nada', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    await waitFor(() => expect(m.lecturas.ventas).toBe(1))
    const antes = { ...m.lecturas }
    cobro('otro')
    await pausa(1800)
    expect(m.lecturas).toEqual(antes)
  })

  it('con «Centro de negocios» a la vista no relee (nadie ve los números)', async () => {
    m.hash = '#business'
    pintar()
    await waitFor(() => expect(m.lecturas.actual).toBeGreaterThan(0))
    await pausa(300)
    const antes = { ...m.lecturas }
    cobro()
    await pausa(1800)
    expect(m.lecturas).toEqual(antes)
  })

  it('Codex D2 r1 #1: un cobro durante la PRIMERA carga (lenta): al terminar esa lectura sale otra que ya lo trae', async () => {
    m.demoraActual = 2500
    pintar()
    await waitFor(() => expect(m.lecturas.actual).toBe(1))
    cobro() // la primera lectura sigue en camino
    await waitFor(() => expect(m.lecturas.actual).toBe(2), { timeout: 8000 })
  })

  it('Codex D2 r2 #3: con cobros seguidos y la red lenta, una lectura a la vez y al terminar otra: la cifra avanza, no se cancela', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    m.demoraActual = 2500
    const inicial = m.lecturas.actual
    cobro()
    await pausa(1300)
    cobro()
    await pausa(1300)
    cobro()
    // La primera relectura salió al segundo y tarda 2.5 s: a los ~4 s ya se ve su cifra aunque sigan llegando cobros.
    await screen.findByText(String(101 + inicial), undefined, { timeout: 3000 })
    // Y sale UNA más: el segundo cobro llegó después de que salió la primera. El tercero llegó antes de que saliera la segunda,
    // que ya lo trae: no sale otra (Codex D2 r4 #3).
    await waitFor(() => expect(m.lecturas.actual).toBe(inicial + 2), { timeout: 9000 })
    await pausa(3500)
    expect(m.lecturas.actual).toBe(inicial + 2)
  })

  it('Codex D2 r2 #4: al reconectarse el socket, una lectura para ponerse al día (un cobro pudo llegar mientras no estaba)', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    await waitFor(() => expect(m.socket.handlers.connect).toBeDefined())
    const antes = m.lecturas.actual
    m.socket.handlers.connect()
    await waitFor(() => expect(m.lecturas.actual).toBe(antes + 1), { timeout: 5000 })
  })
  it('Codex D2 r3 #1: si el dueño pasa a «Centro de negocios» mientras se espera la lectura en camino, la fila oculta ya no se pide', async () => {
    let soltar = () => {}
    m.porHora = () =>
      new Promise(r => {
        soltar = () => r({ checadorApagado: false, actual: periodo(), anterior: periodo({ cobrado: 1000, ventasPorHora: 250 }) })
      })
    pintar()
    await waitFor(() => expect(m.pedidos.length).toBe(1)) // la fila sigue cargando
    cobro()
    await pausa(1300) // la relectura ya está esperando la que iba en camino
    fireEvent.mouseDown(screen.getByText('newHome.tabs.configuration'), { button: 0 })
    await pausa(200)
    soltar()
    await pausa(1500)
    expect(m.pedidos.length).toBe(1)
  })

  it('Codex D2 r3 #1: si cambia el periodo mientras se espera la lectura en camino, el periodo nuevo se pide UNA vez', async () => {
    m.demoraActual = 2500
    pintar()
    await waitFor(() => expect(m.lecturas.actual).toBe(1)) // la primera carga sigue en camino
    cobro()
    await pausa(1300)
    m.demoraActual = 0
    fireEvent.click(screen.getByTestId('filtro-fechas'))
    await pausa(3000) // termina la primera carga
    expect(m.rangos.filter(r => r.startsWith('2026-10-05')).length).toBe(1)
  })

  it('Codex D2 r3 #2: una fila lenta no frena las tarjetas del siguiente cobro', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    await waitFor(() => expect(m.lecturas.ventas).toBe(1))
    m.porHora = () => new Promise(() => {}) // «Ventas por hora laboral» ya no contesta
    const inicial = m.lecturas.actual
    cobro()
    await waitFor(() => expect(m.lecturas.actual).toBe(inicial + 1), { timeout: 4000 })
    cobro()
    await waitFor(() => expect(m.lecturas.actual).toBe(inicial + 2), { timeout: 3000 })
  })

  it('Codex D2 r3 #3: el Inicio se abrió con el socket caído; al conectarse relee lo que ya había llegado', async () => {
    m.socket.connected = false
    pintar()
    await screen.findByText('$300.00/h')
    await waitFor(() => expect(m.socket.handlers.connect).toBeDefined())
    const antes = m.lecturas.actual
    m.socket.connected = true
    m.socket.handlers.connect()
    await waitFor(() => expect(m.lecturas.actual).toBe(antes + 1), { timeout: 4000 })
  })

  it('al abrir el panel: si el socket se conecta mientras la primera carga va en camino, no se lee dos veces', async () => {
    m.socket.connected = false
    m.demoraActual = 2500
    pintar()
    await waitFor(() => expect(m.socket.handlers.connect).toBeDefined())
    await waitFor(() => expect(m.lecturas.actual).toBe(1))
    m.socket.connected = true
    m.socket.handlers.connect()
    await pausa(4000)
    expect(m.lecturas.actual).toBe(1)
  })
  it('Codex D2 r4 #2: una lectura lenta de OTRO periodo no frena la del periodo que se ve ahora', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    m.colgarRango = '2026-10-01' // la relectura del 1 de octubre ya no contesta
    cobro()
    await waitFor(() => expect(m.rangos.filter(r => r.startsWith('2026-10-01')).length).toBe(2), { timeout: 4000 })
    fireEvent.click(screen.getByTestId('filtro-fechas')) // el dueño pasa al 5 de octubre
    await waitFor(() => expect(m.rangos.filter(r => r.startsWith('2026-10-05')).length).toBe(1))
    await pausa(300)
    cobro()
    await waitFor(() => expect(m.rangos.filter(r => r.startsWith('2026-10-05')).length).toBe(2), { timeout: 3000 })
  })

  it('Codex D2 r4 #2: el aviso llegó y el dueño cambió de periodo antes del segundo: el periodo nuevo se pide UNA vez', async () => {
    pintar()
    await screen.findByText('$300.00/h')
    cobro()
    await pausa(300)
    fireEvent.click(screen.getByTestId('filtro-fechas'))
    await pausa(2500)
    expect(m.rangos.filter(r => r.startsWith('2026-10-05')).length).toBe(1)
  })

  it('Codex D2 r4 #4: un aviso que llegó en «Centro de negocios» no pide nada al volver a «Vista general»', async () => {
    m.hash = '#business'
    pintar()
    await waitFor(() => expect(m.lecturas.actual).toBeGreaterThan(0))
    await pausa(300)
    const antes = m.lecturas.actual
    cobro()
    await pausa(300)
    fireEvent.mouseDown(screen.getByText('newHome.tabs.overview'), { button: 0 })
    await pausa(1800)
    expect(m.lecturas.actual).toBe(antes)
  })

  it('Codex D2 r5 #1: el dueño deja un periodo con su lectura en camino, llega un cobro y regresa: sale una lectura nueva', async () => {
    m.demoraActual = 2000
    pintar()
    await waitFor(() => expect(m.rangos.filter(r => r.startsWith('2026-10-01')).length).toBe(1)) // la del 1 de octubre va en camino
    fireEvent.click(screen.getByTestId('filtro-fechas')) // el dueño pasa al 5 de octubre
    cobro() // entra un cobro (del 1 de octubre, sincronizado tarde)
    await pausa(200)
    fireEvent.click(screen.getByTestId('filtro-volver')) // y regresa al 1 de octubre antes de que llegue la lectura vieja
    // La lectura vieja salió ANTES del cobro: reusarla dejaría la cifra sin él hasta recargar.
    await waitFor(() => expect(m.rangos.filter(r => r.startsWith('2026-10-01')).length).toBeGreaterThanOrEqual(2), { timeout: 6000 })
  })

  it('Codex D2 r4 #4: si el dueño sale del Inicio mientras se espera, ya no se pide nada', async () => {
    m.demoraActual = 2500
    const { unmount } = pintar()
    await waitFor(() => expect(m.lecturas.actual).toBe(1))
    cobro()
    await pausa(1300) // la relectura ya espera la primera carga
    unmount()
    await pausa(3000)
    expect(m.lecturas.actual).toBe(1)
  })
})
