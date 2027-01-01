/**
 * Inicio decía «Ventas netas $0» y «Liquidación de hoy $0» con el servidor caído: al dueño le parecía que no vendió nada.
 * Cada fuente se protege por separado y los filtros siguen a la mano. Un negocio de verdad en cero se ve igual que hoy.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** La red fingida. El hook `useDashboardData` es el de verdad: pide el periodo actual y el de comparación por separado. */
const m = vi.hoisted(() => ({
  actual: (() => Promise.resolve({})) as () => Promise<unknown>,
  compara: (() => Promise.resolve({})) as () => Promise<unknown>,
  ventasActual: (() =>
    Promise.resolve({ ventas: { grossSales: 1000, discounts: 0, refunds: 0, netSales: 1000 } })) as () => Promise<unknown>,
  ventasCompara: (() =>
    Promise.resolve({ ventas: { grossSales: 1000, discounts: 0, refunds: 0, netSales: 1000 } })) as () => Promise<unknown>,
  calendario: (() => Promise.resolve({ data: [] })) as () => Promise<unknown>,
  puedeLiquidacion: true,
  ANIO_COMPARA: 2020,
  navegaciones: 0,
  navegar: () => {
    m.navegaciones++
  },
}))
vi.mock('@/services/dashboard.progressive.service', () => ({
  DashboardProgressiveService: class {
    getBasicMetrics(rango: { from: Date }) {
      return rango.from.getUTCFullYear() === m.ANIO_COMPARA ? m.compara() : m.actual()
    }
    // El desglose de ventas del Inicio va en su propia petición (Asana 1221065540549451, dirección B).
    getVentasDelInicio(rango: { from: Date }) {
      return rango.from.getUTCFullYear() === m.ANIO_COMPARA ? m.ventasCompara() : m.ventasActual()
    }
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('@/services/availableBalance.service', () => ({
  getSettlementCalendar: () => m.calendario(),
  TransactionCardType: {},
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { name: 'Mi negocio' } }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({ hasFeatureAccess: () => true }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: 'OWNER', can: (p: string) => p !== 'settlements:read' || m.puedeLiquidacion }),
}))
vi.mock('@/utils/datetime', async importOriginal => {
  const rango = (anio: number) => ({ from: new Date(Date.UTC(anio, 9, 1)), to: new Date(Date.UTC(anio, 9, 2)) })
  return {
    ...(await importOriginal<typeof import('@/utils/datetime')>()),
    useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }),
    getToday: () => rango(2026),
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
vi.mock('@/components/home/PerformanceChart', () => ({
  PerformanceChart: ({ ocultarComparacion }: { ocultarComparacion?: boolean }) => (
    <div data-testid="grafica" data-sin-comparacion={String(!!ocultarComparacion)} />
  ),
}))
vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => m.navegar,
}))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
  Trans: () => null,
}))

import Home from '../Home'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

let client: QueryClient
function pintar() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const ventasNetas = () => screen.queryByText('newHome.performance.netSales')
const liquidacion = () => screen.getByText('newHome.side.todaySettlement').closest('[role="button"]') as HTMLElement

const ventas = { summary: { totalAmount: 1000, totalTips: 0, avgTipPercentage: 0, totalTransactions: 3 }, payments: [], reviews: [] }

beforeEach(() => {
  onlineManager.setOnline(true)
  m.actual = () => Promise.resolve({ payments: [], reviews: [] })
  m.compara = () => Promise.resolve({ payments: [], reviews: [] })
  m.calendario = () => Promise.resolve({ data: [] })
  m.ventasActual = () => Promise.resolve({ ventas: { grossSales: 1000, discounts: 0, refunds: 0, netSales: 1000 } })
  m.ventasCompara = () => Promise.resolve({ ventas: { grossSales: 1000, discounts: 0, refunds: 0, netSales: 1000 } })
  m.puedeLiquidacion = true
})
afterEach(() => {
  client?.clear()
  onlineManager.setOnline(true)
})

describe('Inicio si falla la carga', () => {
  it('ventas caídas: avisa en vez de «$0», y los filtros siguen a la mano', async () => {
    m.actual = () => Promise.reject(new Error('500'))
    pintar()
    await screen.findByText('loadFailure.empty')
    expect(ventasNetas()).toBeNull()
    expect(screen.queryByText('newHome.performance.details.grossSales')).toBeNull()
    expect(screen.getByTestId('filtro-fechas')).toBeInTheDocument()
  })

  it('sin internet: lo mismo, y vuelve solo al regresar la red', async () => {
    onlineManager.setOnline(false)
    pintar()
    await screen.findAllByText('loadFailure.empty')
    expect(ventasNetas()).toBeNull()
    onlineManager.setOnline(true)
    await waitFor(() => expect(ventasNetas()).toBeInTheDocument())
  })

  it('mientras carga no dice $0', async () => {
    m.actual = () => new Promise(() => {})
    m.calendario = () => new Promise(() => {})
    pintar()
    expect(ventasNetas()).toBeNull()
    expect(liquidacion().textContent).not.toMatch(/\$0/)
  })

  it('un negocio de verdad en cero se ve igual que hoy: «$0» y sin aviso', async () => {
    pintar()
    await waitFor(() => expect(ventasNetas()).toBeInTheDocument())
    await waitFor(() => expect(liquidacion().textContent).toMatch(/\$0/))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('liquidación caída: no dice $0 y las ventas que sí llegaron siguen', async () => {
    m.calendario = () => Promise.reject(new Error('500'))
    m.actual = () => Promise.resolve(ventas)
    pintar()
    await waitFor(() => expect(ventasNetas()).toBeInTheDocument())
    await waitFor(() => expect(liquidacion().textContent).toMatch(/loadFailure\.empty/))
    expect(liquidacion().textContent).not.toMatch(/\$0/)
    await waitFor(() => expect(document.body.textContent).toMatch(/1,000/))
  })

  it('«Reintentar» de la liquidación reintenta sin irse a otra pantalla', async () => {
    let llamadas = 0
    m.navegaciones = 0
    m.calendario = () => {
      llamadas++
      return Promise.reject(new Error('500'))
    }
    pintar()
    await waitFor(() => expect(liquidacion().textContent).toMatch(/loadFailure\.empty/))
    const antes = llamadas
    fireEvent.click(within(liquidacion()).getByRole('button', { name: 'retry' }))
    await waitFor(() => expect(llamadas).toBeGreaterThan(antes))
    expect(m.navegaciones).toBe(0)
  })

  it('recarga de la liquidación caída: el importe sigue y avisa', async () => {
    m.calendario = () => Promise.resolve({ data: [] })
    pintar()
    await waitFor(() => expect(liquidacion().textContent).toMatch(/\$0/))
    m.calendario = () => Promise.reject(new Error('500'))
    await client.refetchQueries({ queryKey: ['settlement-calendar'] })
    await waitFor(() => expect(liquidacion().textContent).toMatch(/loadFailure\.partial/))
    expect(liquidacion().textContent).toMatch(/\$0/)
  })

  it('sin permiso de liquidaciones no se inventa una tarjeta en $0', async () => {
    m.puedeLiquidacion = false
    pintar()
    await waitFor(() => expect(ventasNetas()).toBeInTheDocument())
    expect(screen.queryByText('newHome.side.todaySettlement')).toBeNull()
  })

  it('comparación caída: las ventas siguen, avisa que no compara y no inventa un +100 %', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.reject(new Error('500'))
    pintar()
    await screen.findByText('newHome.performance.compareFailed')
    expect(ventasNetas()).toBeInTheDocument()
    expect(screen.getByTestId('grafica')).toHaveAttribute('data-sin-comparacion', 'true')
    await waitFor(() => expect(document.body.textContent).toMatch(/1,000/))
    expect(document.body.textContent).not.toMatch(/100\s?%/)
  })
})

/**
 * Asana 1221065540549451 (1-dic): «Ventas netas» y «Ventas brutas» salían con el mismo número (lo cobrado), los descuentos siempre
 * en $0 y la mano de obra en 0.00 %. Ahora los cuatro números son los del Resumen de ventas y llegan en su PROPIA petición
 * (dirección B del founder): lo demás de la tarjeta nunca los espera, y si fallan sólo ellos dicen «—» con «Reintentar».
 */
describe('Inicio · ventas netas, brutas, descuentos y devoluciones', () => {
  const valorDe = (etiqueta: string) => screen.getByText(etiqueta).nextElementSibling?.textContent ?? ''
  const filaDe = (etiqueta: string) => screen.getByText(etiqueta).closest('div')?.parentElement as HTMLElement
  const desglose = { ventas: { grossSales: 1100, discounts: 50, refunds: 50, netSales: 1000 } }

  it('brutas − devoluciones − descuentos = netas, cada una en su renglón; sin «mano de obra»', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.ventasActual = () => Promise.resolve(desglose)
    m.ventasCompara = () => Promise.resolve({ ventas: { grossSales: 900, discounts: 0, refunds: 0, netSales: 800 } })
    pintar()
    await waitFor(() => expect(valorDe('newHome.performance.netSales')).toMatch(/1,000/))
    expect(valorDe('newHome.performance.details.grossSales')).toMatch(/1,100/)
    expect(valorDe('newHome.performance.details.discounts')).toMatch(/50/)
    expect(valorDe('newHome.performance.details.refunds')).toMatch(/50/)
    expect(screen.queryByText('newHome.performance.details.laborShare')).toBeNull()
    expect(screen.queryByText('newHome.performance.ventasFailed')).toBeNull()
    // La flecha de «Ventas netas» compara netas contra netas: 1,000 contra 800.
    await waitFor(() => expect(document.body.textContent).toMatch(/\+25%/))
  })

  it('mientras llega el desglose, lo demás de la tarjeta ya se ve y las ventas dicen «cargando», no $0', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.ventasActual = () => new Promise(() => {})
    pintar()
    await waitFor(() => expect(valorDe('newHome.performance.details.transactions')).toBe('3'))
    expect(screen.getAllByLabelText('newHome.performance.ventasLoading').length).toBe(4)
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText(/\$/)).toBeNull()
    expect(screen.queryByText('newHome.performance.ventasFailed')).toBeNull()
  })

  it('el desglose falla (o el server es viejo): «—» sólo ahí, sin insignia, y «Reintentar» lo vuelve a pedir', async () => {
    let intentos = 0
    m.actual = () => Promise.resolve(ventas)
    m.ventasActual = () => (++intentos === 1 ? Promise.reject(new Error('404')) : Promise.resolve(desglose))
    pintar()
    await screen.findByText('newHome.performance.ventasFailed')
    expect(valorDe('newHome.performance.netSales')).toBe('—')
    expect(valorDe('newHome.performance.details.grossSales')).toBe('—')
    expect(valorDe('newHome.performance.details.transactions')).toBe('3')
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText('newHome.performance.ndLabel')).toBeNull()
    expect(document.body.textContent).not.toMatch(/-100%/)
    const aviso = screen.getByText('newHome.performance.ventasFailed').closest('[role="alert"]') as HTMLElement
    fireEvent.click(within(aviso).getByRole('button', { name: 'common:retry' }))
    await waitFor(() => expect(valorDe('newHome.performance.netSales')).toMatch(/1,000/))
    expect(screen.queryByText('newHome.performance.ventasFailed')).toBeNull()
  })

  it('desglose vacío (al Resumen le faltaron cobros del QR anterior): «—» y el aviso, nunca un número a medias', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.ventasActual = () => Promise.resolve({ ventas: null })
    m.ventasCompara = () => Promise.resolve(desglose)
    pintar()
    await screen.findByText('newHome.performance.ventasFailed')
    expect(valorDe('newHome.performance.netSales')).toBe('—')
    expect(valorDe('newHome.performance.details.refunds')).toBe('—')
    expect(document.body.textContent).not.toMatch(/-100%/)
  })

  // Codex r4 #1: TanStack conserva el dato anterior cuando una recarga falla; no se enseña como vigente.
  it('una recarga del desglose que falla no deja el número viejo como bueno: «—» y el aviso', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.ventasActual = () => Promise.resolve(desglose)
    pintar()
    await waitFor(() => expect(valorDe('newHome.performance.netSales')).toMatch(/1,000/))
    m.ventasActual = () => Promise.reject(new Error('500'))
    await client.refetchQueries({ queryKey: ['home_ventas'] })
    await screen.findByText('newHome.performance.ventasFailed')
    expect(valorDe('newHome.performance.netSales')).toBe('—')
  })

  // Codex r4 #2: si sólo falla el periodo anterior del desglose, sale el aviso de comparación y su «Reintentar» lo vuelve a pedir.
  it('falla sólo la comparación del desglose: su propio aviso con «Reintentar», sin flecha inventada', async () => {
    let intentos = 0
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ventas)
    m.ventasActual = () => Promise.resolve(desglose)
    m.ventasCompara = () =>
      ++intentos === 1
        ? Promise.reject(new Error('500'))
        : Promise.resolve({ ventas: { grossSales: 900, discounts: 0, refunds: 0, netSales: 800 } })
    pintar()
    await screen.findByText('newHome.performance.compareVentasFailed')
    // La comparación de las tarjetas sí llegó: no se dice «sólo ves el periodo actual».
    expect(screen.queryByText('newHome.performance.compareFailed')).toBeNull()
    expect(valorDe('newHome.performance.netSales')).toMatch(/1,000/)
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText(/%/)).toBeNull()
    const aviso = screen.getByText('newHome.performance.compareVentasFailed').closest('[role="alert"]') as HTMLElement
    fireEvent.click(within(aviso).getByRole('button', { name: 'common:retry' }))
    await waitFor(() => expect(document.body.textContent).toMatch(/\+25%/))
  })

  // Codex r5 #1: mientras el periodo anterior ni siquiera arranca (espera a sus tarjetas) no hay «N/D»; y si su desglose viene
  // vacío (QR anterior a medias), tiene su aviso con «Reintentar» como si hubiera fallado.
  it('periodo anterior en espera: sin «N/D»; y si su desglose viene vacío, aviso con «Reintentar»', async () => {
    let comparaLista: (v: unknown) => void = () => {}
    let intentos = 0
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => new Promise(r => (comparaLista = r))
    m.ventasActual = () => Promise.resolve(desglose)
    let reintentoListo: (v: unknown) => void = () => {}
    m.ventasCompara = () => (++intentos === 1 ? Promise.resolve({ ventas: null }) : new Promise(r => (reintentoListo = r)))
    pintar()
    await waitFor(() => expect(valorDe('newHome.performance.netSales')).toMatch(/1,000/))
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText('newHome.performance.ndLabel')).toBeNull()
    comparaLista(ventas)
    await screen.findByText('newHome.performance.compareVentasFailed')
    const aviso = screen.getByText('newHome.performance.compareVentasFailed').closest('[role="alert"]') as HTMLElement
    fireEvent.click(within(aviso).getByRole('button', { name: 'common:retry' }))
    // Codex r6 #1: mientras se reintenta, ni «N/D» ni el aviso viejo.
    await waitFor(() => expect(screen.queryByText('newHome.performance.compareVentasFailed')).toBeNull())
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText('newHome.performance.ndLabel')).toBeNull()
    reintentoListo({ ventas: { grossSales: 900, discounts: 0, refunds: 0, netSales: 800 } })
    await waitFor(() => expect(document.body.textContent).toMatch(/\+25%/))
  })
})

/** hz:117e7d39:D8 — en el Inicio, las flechas siguen la MISMA regla que «Gráficas (Home)». */
describe('Inicio · flechas honestas (hz:117e7d39:D8)', () => {
  const filaDe = (etiqueta: string) => screen.getByText(etiqueta).closest('div')?.parentElement as HTMLElement
  const ayer = { summary: { totalAmount: 800, totalTips: 0, avgTipPercentage: 0, totalTransactions: 2 }, payments: [], reviews: [] }

  it('ayer sin ventas: «Transacciones» dice «nuevo» (nunca «+100 %») y «Venta promedio», sin promedio antes, «N/D»', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () =>
      Promise.resolve({ summary: { totalAmount: 0, totalTips: 0, avgTipPercentage: 0, totalTransactions: 0 }, payments: [], reviews: [] })
    pintar()
    await waitFor(() => expect(within(filaDe('newHome.performance.details.transactions')).getByText('comparison.new')).toBeInTheDocument())
    expect(within(filaDe('newHome.performance.details.avgSale')).getByText('newHome.performance.ndLabel')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/100%/)
  })

  it('una recarga del periodo anterior que falla quita flechas y serie anterior, y avisa', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ayer)
    pintar()
    await waitFor(() => expect(within(filaDe('newHome.performance.details.transactions')).getByText('+50%')).toBeInTheDocument())
    m.compara = () => Promise.reject(new Error('500'))
    await client.refetchQueries({ queryKey: ['basic_metrics_compare'] }).catch(() => {})
    await screen.findByText('newHome.performance.compareFailed')
    expect(within(filaDe('newHome.performance.details.transactions')).queryByText(/%/)).toBeNull()
    // Codex r2 #2: el aviso dice «sólo el periodo actual»: tampoco comparan las filas del desglose de ventas.
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText(/%|comparison\.new/)).toBeNull()
    expect(screen.getByTestId('grafica')).toHaveAttribute('data-sin-comparacion', 'true')
  })

  it('dos ceros iguales dicen «Sin cambios», igual que las tarjetas de «Gráficas (Home)» (Codex r3 #5)', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ayer)
    m.ventasActual = () => Promise.resolve({ ventas: { grossSales: 0, discounts: 0, refunds: 0, netSales: 0 } })
    m.ventasCompara = () => Promise.resolve({ ventas: { grossSales: 0, discounts: 0, refunds: 0, netSales: 0 } })
    pintar()
    await waitFor(() => expect(within(filaDe('newHome.performance.details.grossSales')).getByText('noChange')).toBeInTheDocument())
  })

  it('sin red a media recarga del desglose de ayer: sus flechas esperan y sale su aviso con «Reintentar» (Codex r6 #2)', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ayer)
    m.ventasActual = () => Promise.resolve({ ventas: { grossSales: 1000, discounts: 0, refunds: 0, netSales: 1000 } })
    m.ventasCompara = () => Promise.resolve({ ventas: { grossSales: 800, discounts: 0, refunds: 0, netSales: 800 } })
    pintar()
    await waitFor(() => expect(within(filaDe('newHome.performance.details.grossSales')).getByText('+25%')).toBeInTheDocument())
    onlineManager.setOnline(false)
    void client.refetchQueries({ queryKey: ['home_ventas_compare'] })
    await screen.findByText('newHome.performance.compareVentasFailed')
    expect(within(filaDe('newHome.performance.details.grossSales')).queryByText(/%/)).toBeNull()
  })

  it('hoy todavía sin cobros: «Venta promedio» dice «—» sin insignia, no culpa al periodo anterior (Codex r2 #4)', async () => {
    m.actual = () =>
      Promise.resolve({ summary: { totalAmount: 0, totalTips: 0, avgTipPercentage: 0, totalTransactions: 0 }, payments: [], reviews: [] })
    m.compara = () => Promise.resolve(ayer)
    pintar()
    await waitFor(() => expect(within(filaDe('newHome.performance.details.avgSale')).getByText('—')).toBeInTheDocument())
    expect(within(filaDe('newHome.performance.details.avgSale')).queryByText('newHome.performance.ndLabel')).toBeNull()
    expect(within(filaDe('newHome.performance.details.transactions')).getByText('-100%')).toBeInTheDocument()
  })

  describe('🔴 «Venta media» se prende con las ventas, no con los cobros: un encargo se paga en abonos (hz:57ef22f9)', () => {
    const con = (totalTransactions: number, totalAmount: number, salesCount: number, salesAmount: number) => () =>
      Promise.resolve({ ...ayer, summary: { ...ayer.summary, totalTransactions, totalAmount, salesCount, salesAmount } })
    const ventaMedia = () => within(filaDe('newHome.performance.details.avgSale'))

    it('un día con sólo abonos dice «—», sin insignia', async () => {
      m.actual = con(1, 5000, 0, 0)
      m.compara = con(2, 800, 2, 800)
      pintar()
      await waitFor(() => expect(within(filaDe('newHome.performance.details.transactions')).getByText('-50%')).toBeInTheDocument())
      expect(ventaMedia().getByText('—')).toBeInTheDocument()
      expect(ventaMedia().queryByText(/%|comparison\.new|ndLabel/)).toBeNull()
    })

    it('un día con una venta que se cerró sin cobrar dice su promedio y lo compara', async () => {
      m.actual = con(0, 0, 1, 500)
      m.compara = con(2, 800, 2, 800)
      pintar()
      await waitFor(() => expect(ventaMedia().getByText('+25%')).toBeInTheDocument())
      expect(ventaMedia().getByText('$500.00')).toBeInTheDocument()
    })

    it('si antes sólo entraron abonos, no hay con qué comparar: «N/D»', async () => {
      m.actual = con(2, 800, 2, 800)
      m.compara = con(1, 5000, 0, 0)
      pintar()
      await waitFor(() => expect(ventaMedia().getByText('newHome.performance.ndLabel')).toBeInTheDocument())
      expect(ventaMedia().getByText('$400.00')).toBeInTheDocument()
    })
  })

  it('una recarga de HOY que falla también quita las flechas (Codex r1 #3)', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ayer)
    pintar()
    await waitFor(() => expect(within(filaDe('newHome.performance.details.transactions')).getByText('+50%')).toBeInTheDocument())
    m.actual = () => Promise.reject(new Error('500'))
    await client.refetchQueries({ queryKey: ['basic_metrics'] }).catch(() => {})
    await waitFor(() => expect(within(filaDe('newHome.performance.details.transactions')).queryByText(/%/)).toBeNull())
  })

  it('con cobros del QR anterior sin leer, no compara (Codex r1 #4)', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve({ ...ayer, legacyUnavailable: true })
    pintar()
    await waitFor(() => expect(document.body.textContent).toMatch(/1,000/))
    expect(within(filaDe('newHome.performance.details.transactions')).queryByText(/%|comparison\.new/)).toBeNull()
    expect(screen.getByTestId('grafica')).toHaveAttribute('data-sin-comparacion', 'true')
  })
})

describe('Inicio · periodo en curso (hz:117e7d39:D9)', () => {
  const ayer = { summary: { totalAmount: 800, totalTips: 0, avgTipPercentage: 0, totalTransactions: 2 }, payments: [], reviews: [] }
  afterEach(() => vi.useRealTimers())

  it('con el periodo a la mitad, la leyenda del periodo anterior dice hasta qué hora se leyó', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ayer)
    // «Hoy» de esta prueba va del 1 al 2 de octubre de 2026 (UTC): a las 12:00 del día 1 va a la mitad.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.UTC(2026, 9, 1, 12)))
    pintar()
    expect(await screen.findByText('newHome.performance.compareUntil')).toBeInTheDocument()
  })

  it('con el periodo ya terminado, la leyenda es la fecha del periodo anterior, sin «hasta»', async () => {
    m.actual = () => Promise.resolve(ventas)
    m.compara = () => Promise.resolve(ayer)
    pintar()
    await waitFor(() => expect(screen.getByTestId('grafica')).toHaveAttribute('data-sin-comparacion', 'false'))
    expect(screen.queryByText('newHome.performance.compareUntil')).toBeNull()
  })
})
