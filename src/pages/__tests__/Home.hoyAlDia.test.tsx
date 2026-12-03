/**
 * hz:38821b26:D2 — el dueño deja el Inicio abierto en «Hoy» de un día a otro. Al día siguiente «Hoy» seguía marcado, pero las cifras
 * eran las del día anterior, hasta recargar la página. Ahora, cuando el periodo elegido iba en curso y termina, el Inicio pasa solo
 * al que va en curso, con su comparación «hasta la misma hora».
 *
 * El Inicio, el hook, las fechas y TanStack son de verdad; sólo se fingen el reloj y el servicio que habla con el servidor.
 */
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

type Rango = { from: Date; to: Date }
const red = vi.hoisted(() => ({ pedidas: [] as Array<{ que: string; desde: string; hasta: string }> }))

// Ciudad de México va 6 horas atrás de UTC: el 2-dic empieza a las 06:00Z.
const DIA_1 = '2026-12-01T06:00:00.000Z'
const DIA_2 = '2026-12-02T06:00:00.000Z'
const DIA_3 = '2026-12-03T06:00:00.000Z'
const FIN = { [DIA_1]: '2026-12-02T05:59:59.999Z', [DIA_2]: '2026-12-03T05:59:59.999Z', [DIA_3]: '2026-12-04T05:59:59.999Z' }

vi.mock('@/services/dashboard.progressive.service', () => {
  // Cada día vendió distinto, para ver en pantalla de qué día son las cifras.
  const vendido = (r: Rango) => ({ '2026-12-02T06:00:00.000Z': 1200, '2026-12-03T06:00:00.000Z': 300 })[r.from.toISOString()] ?? 50
  const anotar = (que: string, r: Rango) => red.pedidas.push({ que, desde: r.from.toISOString(), hasta: r.to.toISOString() })
  return {
    DashboardProgressiveService: class {
      async getBasicMetrics(r: Rango) {
        anotar('tarjetas', r)
        return { summary: { totalAmount: vendido(r), totalTips: 0, avgTipPercentage: 0, totalTransactions: 3 }, payments: [], reviews: [] }
      }
      async getVentasDelInicio(r: Rango) {
        anotar('ventas', r)
        return { ventas: { grossSales: vendido(r), discounts: 0, refunds: 0, netSales: vendido(r) } }
      }
    },
  }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/services/availableBalance.service', () => ({
  getSettlementCalendar: () => Promise.resolve({ data: [] }),
  TransactionCardType: {},
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { name: 'Mi negocio' } }),
}))
vi.mock('@/hooks/use-dashboard-sector', () => ({ useDashboardSector: () => ({ category: 'RETAIL' }) }))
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
// El selector de fechas, reducido a lo que el dueño hace con él en estas pruebas: elegir «Ayer».
vi.mock('@/components/home/HomeDatePicker', () => ({
  HomeDatePicker: ({ onChange }: { onChange: (r: Rango) => void }) => (
    <button onClick={() => onChange({ from: new Date('2026-12-01T06:00:00.000Z'), to: new Date('2026-12-02T05:59:59.999Z') })}>
      elegir ayer
    </button>
  ),
}))
vi.mock('@/components/home/PerformanceChart', () => ({ PerformanceChart: () => <div data-testid="grafica" /> }))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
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
/** El dueño abre el Inicio a esa hora (sólo se finge la fecha: los temporizadores son de verdad). */
function abrirALas(iso: string, pestana = '') {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
  red.pedidas = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/home${pestana}`]}>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
/** Se va de la pestaña y vuelve a esa hora: el reloj del Inicio se pone al día. */
const volverALas = (iso: string) => {
  act(() => focusManager.setFocused(false))
  vi.setSystemTime(new Date(iso))
  act(() => focusManager.setFocused(true))
}
/** Hasta dónde se pidió cada vez el periodo que empieza en `desde`. */
const hasta = (que: string, desde: string) => red.pedidas.filter(p => p.que === que && p.desde === desde).map(p => p.hasta)

afterEach(() => {
  cleanup()
  client?.clear()
  vi.useRealTimers()
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
})

describe('Inicio abierto de un día a otro (hz:38821b26:D2)', () => {
  it('«Hoy» del 2-dic, visto otra vez el 3 a las 9:00: enseña lo vendido el 3 y lo compara con el 2 hasta las 9:00', async () => {
    abrirALas('2026-12-02T18:00:00.000Z') // 12:00 del 2-dic
    await screen.findAllByText('$1,200.00')
    expect(hasta('tarjetas', DIA_2)).toEqual([FIN[DIA_2]])

    volverALas('2026-12-03T15:00:00.000Z') // 9:00 del 3-dic

    await screen.findAllByText('$300.00')
    expect(screen.queryByText('$1,200.00')).toBeNull()
    expect(hasta('tarjetas', DIA_3)).toEqual([FIN[DIA_3]])
    expect(hasta('ventas', DIA_3)).toEqual([FIN[DIA_3]])
    // La comparación pasa al 2-dic, «hasta la misma hora» (9:00), en el mismo paso.
    await waitFor(() => expect(hasta('ventas', DIA_2).at(-1)).toBe('2026-12-02T15:00:00.000Z'))
    expect(hasta('tarjetas', DIA_2).at(-1)).toBe('2026-12-02T15:00:00.000Z')
    // Sin lecturas de más: el día que terminó no se vuelve a pedir completo, ni el 1-dic completo contra el día nuevo.
    expect(hasta('tarjetas', DIA_2).filter(h => h === FIN[DIA_2])).toHaveLength(1)
    expect(hasta('tarjetas', DIA_1)).not.toContain(FIN[DIA_1])
    expect(hasta('ventas', DIA_1)).not.toContain(FIN[DIA_1])
  })

  it('«Ayer» elegido a propósito se queda en ese día al cambiar de día', async () => {
    abrirALas('2026-12-02T18:00:00.000Z')
    await screen.findAllByText('$1,200.00')
    fireEvent.click(screen.getByText('elegir ayer'))
    await screen.findAllByText('$50.00')
    expect(screen.getByText('newHome.datePicker.yesterday')).toBeInTheDocument()

    volverALas('2026-12-03T15:00:00.000Z')

    // Da tiempo a que el reloj haga lo suyo: el día nuevo no se pide y las cifras siguen siendo las del 1-dic.
    await new Promise(r => setTimeout(r, 300))
    expect(hasta('tarjetas', DIA_3)).toEqual([])
    expect(screen.getAllByText('$50.00').length).toBeGreaterThan(0)
    // Ya no es «Ayer»: la leyenda dice la fecha.
    expect(screen.queryByText('newHome.datePicker.yesterday')).toBeNull()
  })

  it('con «Centro de negocios» a la vista el reloj descansa; al volver a «Resumen» al día siguiente, «Hoy» ya es el día nuevo', async () => {
    abrirALas('2026-12-02T18:00:00.000Z', '#business')
    await waitFor(() => expect(hasta('tarjetas', DIA_2)).toEqual([FIN[DIA_2]]))

    volverALas('2026-12-03T15:00:00.000Z')
    await new Promise(r => setTimeout(r, 300))
    expect(hasta('tarjetas', DIA_3)).toEqual([])

    fireEvent.mouseDown(screen.getAllByRole('tab')[0], { button: 0 })

    await screen.findAllByText('$300.00')
    expect(hasta('tarjetas', DIA_3)).toEqual([FIN[DIA_3]])
  })
})
