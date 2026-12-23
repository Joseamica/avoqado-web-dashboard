/**
 * hz:117e7d39:D6 — el Inicio corta el día a las 4:00 a. m. en la zona del negocio. A la 1:30 de la madrugada todavía corre el día de
 * negocio de ayer: «Hoy» son las ventas de la noche que sigue abierta, no 90 minutos del día nuevo. Sus peticiones llevan la marca
 * `diaDeNegocio=1` (el SERVIDOR agrupa igual) y «Liquidación de hoy» sigue con el día del banco (calendario).
 *
 * El Inicio, el hook, las fechas y TanStack son de verdad; sólo se fingen el reloj y el servicio que habla con el servidor.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, configure, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

type Rango = { from: Date; to: Date }
const red = vi.hoisted(() => ({
  marcas: [] as unknown[],
  tarjetas: [] as Array<{ desde: string; hasta: string }>,
  porHora: [] as Array<Record<string, string>>,
  liquidacion: [] as string[],
  horaDelSelector: [] as unknown[],
}))

vi.mock('@/services/dashboard.progressive.service', () => ({
  DashboardProgressiveService: class {
    constructor(_venueId: string, diaDeNegocio?: boolean) {
      red.marcas.push(diaDeNegocio)
    }
    async getBasicMetrics(r: Rango) {
      red.tarjetas.push({ desde: r.from.toISOString(), hasta: r.to.toISOString() })
      return { summary: { totalAmount: 100, totalTips: 0, avgTipPercentage: 0, totalTransactions: 1 }, payments: [], reviews: [] }
    }
    async getVentasDelInicio() {
      return { ventas: { grossSales: 100, discounts: 0, refunds: 0, netSales: 100 } }
    }
    async getVentasPorHoraLaboral(dias: Record<string, string>) {
      red.porHora.push(dias)
      return { checadorApagado: true, actual: { noEmpieza: true, inicio: '2026-12-05T10:00:00.000Z' }, anterior: null }
    }
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/services/availableBalance.service', () => ({
  getSettlementCalendar: (_venue: string, r: { from: string }) => {
    red.liquidacion.push(r.from)
    return Promise.resolve({ data: [] })
  },
  TransactionCardType: {},
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { name: 'Mi negocio' } }),
}))
vi.mock('@/hooks/use-dashboard-sector', () => ({ useDashboardSector: () => ({ category: 'FOOD_SERVICE' }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => true }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: 'OWNER', can: () => true }) }))
vi.mock('@/utils/datetime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/components/KYCStatusBanner', () => ({ KYCStatusBanner: () => null }))
vi.mock('@/components/home/McpAnnouncementBanner', () => ({ McpAnnouncementBanner: () => null }))
vi.mock('@/components/home/McpConnectCard', () => ({ McpConnectCard: () => null }))
vi.mock('@/components/announcements/AnnouncementBanner', () => ({ AnnouncementBanner: () => null }))
vi.mock('@/components/onboarding/HomeSetupChecklist', () => ({ HomeSetupChecklist: () => null }))
vi.mock('@/components/onboarding/PaymentActivationCard', () => ({ PaymentActivationCard: () => null }))
vi.mock('@/components/home/HomeDatePicker', () => ({
  HomeDatePicker: ({ horaDeCorte }: { horaDeCorte?: number }) => {
    red.horaDelSelector.push(horaDeCorte)
    return <div data-testid="filtro-fechas" />
  },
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
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && typeof o === 'object' ? `${k}|${Object.values(o).join('|')}` : k),
    i18n: { language: 'es' },
  }),
  Trans: () => null,
}))

import Home from '../Home'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

let client: QueryClient
function abrirALas(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
  red.marcas = []
  red.tarjetas = []
  red.porHora = []
  red.liquidacion = []
  red.horaDelSelector = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/home']}>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  client?.clear()
  vi.useRealTimers()
})

describe('Inicio con el día de negocio (hz:117e7d39:D6)', () => {
  it('a la 1:30 del 6-dic abre en el día de negocio del 5 (5-dic 4:00 → 6-dic 3:59:59.999) y lo llama «Hoy»', async () => {
    abrirALas('2026-12-06T07:30:00.000Z') // 1:30 del 6-dic en la Ciudad de México
    await waitFor(() => expect(red.tarjetas.length).toBeGreaterThan(0))
    expect(red.tarjetas[0]).toEqual({ desde: '2026-12-05T10:00:00.000Z', hasta: '2026-12-06T09:59:59.999Z' })
    // La comparación por omisión es «Ayer»: el día de negocio del 4.
    await waitFor(() => expect(red.tarjetas).toContainEqual({ desde: '2026-12-04T10:00:00.000Z', hasta: expect.any(String) }))
    expect((await screen.findAllByText('newHome.performance.today')).length).toBeGreaterThan(0)
  })

  it('«Ventas por hora laboral» pide desde = hasta = 2026-12-05 a la 1:30, y 2026-12-06 a las 10:00 (Codex plan r2 #1)', async () => {
    abrirALas('2026-12-06T07:30:00.000Z')
    await waitFor(() => expect(red.porHora.length).toBeGreaterThan(0))
    expect(red.porHora[0]).toMatchObject({
      desde: '2026-12-05',
      hasta: '2026-12-05',
      anteriorDesde: '2026-12-04',
      anteriorHasta: '2026-12-04',
    })
    cleanup()

    abrirALas('2026-12-06T16:00:00.000Z') // 10:00 del 6-dic
    await waitFor(() => expect(red.porHora.length).toBeGreaterThan(0))
    expect(red.porHora[0]).toMatchObject({
      desde: '2026-12-06',
      hasta: '2026-12-06',
      anteriorDesde: '2026-12-05',
      anteriorHasta: '2026-12-05',
    })
  })

  it('sus peticiones llevan la marca (el servicio se arma con ella), el selector corta a las 4:00 y la leyenda lo dice', async () => {
    abrirALas('2026-12-06T07:30:00.000Z')
    await waitFor(() => expect(red.tarjetas.length).toBeGreaterThan(0))
    expect(red.marcas.length).toBeGreaterThan(0)
    expect(red.marcas.every(m => m === true)).toBe(true)
    expect(red.horaDelSelector[red.horaDelSelector.length - 1]).toBe(4)
    expect(screen.getByText('dateRange.leyendaDelCorte')).toBeInTheDocument()
  })

  it('«Liquidación de hoy» NO cambia: sigue con el día del banco (6-dic de calendario, desde la medianoche)', async () => {
    abrirALas('2026-12-06T07:30:00.000Z')
    await waitFor(() => expect(red.liquidacion.length).toBeGreaterThan(0))
    expect(red.liquidacion[0]).toBe('2026-12-06T06:00:00.000Z')
  })
})
