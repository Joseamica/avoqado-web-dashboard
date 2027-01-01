import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SalesSummaryResponse } from '@/services/reports/salesSummary.service'

// Funciones normales, no vi.fn: `mockReset: true` vaciaría un vi.fn() del factory antes de cada prueba.
const h = vi.hoisted(() => ({
  response: null as unknown,
  access: true,
  /** Marca blanca: su interruptor de «Saldo disponible» para este puesto. */
  saldo: true,
  exporte: null as Record<string, unknown> | null,
  merchants: [] as unknown[],
  statementProps: null as Record<string, unknown> | null,
  timezone: 'America/Mexico_City',
  settlement: [] as unknown[],
  /** Lo que pidió la pantalla en cada lectura (fechas, filtro). */
  pedidos: [] as Array<Record<string, unknown>>,
  /** Quién puede abrir Pedidos (`orders:read`), a donde llevan las «Cancelaciones». */
  puedeVerPedidos: true,
  /** Con qué se montó el renglón «Cancelaciones» (null = no se montó). */
  cancelaciones: null as Record<string, unknown> | null,
  /** La hora del corte que recibió el selector de fechas (hz:117e7d39:D6). */
  horaDelSelector: undefined as number | undefined,
}))
// Planes libres (Codex D1 código r1 #1 y r2 #1): el texto nombra el plan que trae la función; aquí, el de hoy.
vi.mock('@/hooks/usePlanQueTrae', () => ({ usePlanQueTrae: () => () => ({ plan: 'Pro', planes: 'Pro y Premium' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // «llave(a=1,b=2)»: se lee qué llave se usó y con qué valores.
    t: (k: string, o?: unknown) =>
      o && typeof o === 'object' ? `${k}(${Object.entries(o).map(([a, b]) => `${a}=${String(b)}`).join(',')})` : k,
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => p === 'orders:read' && h.puedeVerPedidos }) }))
// El renglón tiene su propia prueba: aquí sólo se mira DÓNDE y CON QUÉ se monta.
vi.mock('./components/CancelacionesDelPeriodo', () => ({
  CancelacionesDelPeriodo: (props: Record<string, unknown>) => {
    h.cancelaciones = props
    return <div data-testid="cancelaciones" />
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: h.timezone } }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: (_f: string, _t?: string, interruptor?: string) => ({
    hasAccess: h.access && (interruptor !== 'AVOQADO_BALANCE' || h.saldo),
    isLoading: false,
    isResolved: true,
  }),
  planTierQueryKey: (v: string | undefined) => ['venueFeatures', v, 'planTier'],
}))
vi.mock('@/services/reports/salesSummary.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/reports/salesSummary.service')>()),
  fetchSalesSummary: (f: Record<string, unknown>) => {
    h.pedidos.push(f)
    // Carril F2: una respuesta puede depender de lo pedido (con o sin `compareTo`).
    const r = typeof h.response === 'function' ? (h.response as (f: Record<string, unknown>) => unknown)(f) : h.response
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r)
  },
}))
vi.mock('@/services/paymentProvider.service', () => ({
  getVenueMerchantAccountsByVenueId: () => Promise.resolve(h.merchants),
  getVenueSettlementInfo: () => Promise.resolve(h.settlement),
}))
vi.mock('@/pages/Reports/components/SalesSummaryExportDialog', () => ({
  SalesSummaryExportDialog: (props: Record<string, unknown>) => {
    h.exporte = props
    return null
  },
}))
// La tabla tiene su propia prueba: aquí sólo se mira si se le avisa que hay algo ya recibido.
vi.mock('./components/PeriodBreakdownTable', () => ({
  PeriodBreakdownTable: ({ hayYaRecibido }: { hayYaRecibido?: boolean }) => <div data-testid="por-periodo">{String(hayYaRecibido)}</div>,
}))
vi.mock('./statement/StatementSection', () => ({
  StatementSection: (props: Record<string, unknown>) => {
    h.statementProps = props
    return <div data-testid="estado-de-cuenta" />
  },
}))
vi.mock('@/components/settlement/SettlementWeekStrip', () => ({ SettlementWeekStrip: () => <div data-testid="semana-de-depositos" /> }))
// El FeatureGate real pinta sus hijos borrosos y con `aria-hidden`: aquí se marca dónde quedan, para ver qué se lee y qué no.
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ children }: { children: ReactNode }) => <div data-testid="feature-gate">{children}</div>,
}))
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ horaDeCorte }: { horaDeCorte?: number }) => {
    h.horaDelSelector = horaDeCorte
    return null
  },
}))
// El menú de Radix necesita eventos de puntero que jsdom no da: aquí cada opción es un botón a la vista.
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div data-testid="menu-comparar">{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}))
// El tooltip se pinta en línea para poder leer qué texto le tocó a cada renglón.
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <span data-testid="tooltip">{children}</span>,
}))

import SalesSummary from './SalesSummary'

const SUMMARY: SalesSummaryResponse['summary'] = {
  grossSales: 10000, items: 10000, serviceCosts: 0, discounts: 0, netSales: 10000, deferredSales: 0, taxes: 1379.31, refunds: 0,
  tips: 800, platformFees: 300, staffCommissions: 0, commissions: 300, totalCollected: 10500, netProfit: 9700, transactionCount: 20,
  // Carril B (21-nov): lo que manda el servidor con base de caja. El caso del servidor viejo los quita.
  unpaidSales: 0, unpaidOrders: 0, tenderCommissions: 0, refundCount: 0,
}
const CON_TARJETAS = { ...SUMMARY, giftCardLoads: 2000, giftCardLoadsCount: 2, paidWithGiftCardBalance: 330 }
const BUCKETS: NonNullable<SalesSummaryResponse['byPaymentMethodDetailed']> = [
  { bucket: 'CASH', amount: 12500, count: 18, percentage: 100, tips: 800, refunds: 0, platformFees: 0 },
]
const respuesta = (over: Partial<SalesSummaryResponse> = {}): SalesSummaryResponse => ({
  dateRange: { startDate: '2026-10-01T06:00:00.000Z', endDate: '2026-10-08T05:59:59.999Z' },
  reportType: 'summary',
  summary: CON_TARJETAS,
  byPaymentMethodDetailed: BUCKETS,
  filtered: false,
  ...over,
})

/** La respuesta del server real (D7 §4) cuando el único cobro del rango fue con saldo: sin buckets, pero con lo pagado con saldo. */
const SOLO_SALDO = () =>
  respuesta({
    summary: {
      ...SUMMARY, grossSales: 69, items: 69, netSales: 69, taxes: 9.52, tips: 0, platformFees: 0, commissions: 0,
      totalCollected: 69, netProfit: 69, transactionCount: 1, giftCardLoads: 0, giftCardLoadsCount: 0, paidWithGiftCardBalance: 69,
    },
    byPaymentMethod: [],
    byPaymentMethodDetailed: [],
    giftCardBalanceBreakdown: { amount: 69, count: 1, tips: 0, refunds: 0 },
  })

const pintar = (client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SalesSummary />
      </MemoryRouter>
    </QueryClientProvider>,
  )
/** La tarjeta de arriba: «Total de Ventas» y su barra (ahí no entra «Métodos de pago», que es dinero). */
const tarjetaDelTotal = async () => (await screen.findByText('salesSummary.totalSales')).closest('.space-y-5') as HTMLElement
/** El «N%» de la leyenda junto a un método (el tooltip, que aquí se pinta en línea, dice «$X (N.N%)» y no cuenta). */
const porcentajeEnLeyenda = (contenedor: HTMLElement, metodo: string) =>
  within(contenedor)
    .getAllByText(metodo)
    // Desde el carril F la leyenda trae también el importe entre el nombre y el «N%».
    .flatMap(el => [...(el.parentElement?.children ?? [])].map(hermano => hermano.textContent ?? ''))
    .find(texto => /^\d+%$/.test(texto))
/** `a` aparece antes que `b` en la página. */
const antes = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

beforeEach(() => {
  h.access = true
  h.saldo = true
  h.merchants = []
  h.response = respuesta()
  h.pedidos = []
  h.puedeVerPedidos = true
  h.cancelaciones = null
  h.timezone = 'America/Mexico_City'
  h.settlement = []
})

describe('SalesSummary · cifras de tarjetas de regalo (D5 r1)', () => {
  it('🔴 I1 · «Tarjetas de regalo cargadas» va DEBAJO de «Total cobrado» y «Ganancia neta» (fuera de su cascada), con su conteo', async () => {
    pintar()
    const cargadas = await screen.findByText('salesSummary.rows.giftCardLoads')
    expect(antes(screen.getByText('salesSummary.rows.totalCollected'), cargadas)).toBe(true)
    expect(antes(screen.getByText('salesSummary.rows.netProfit'), cargadas)).toBe(true)
    expect(antes(cargadas, screen.getByText('salesSummary.rows.tips'))).toBe(false)
    // M6: el conteo de tarjetas cargadas que manda el server.
    expect(screen.getByText('2 salesSummary.giftCardsCountLabel(count=2)')).toBeInTheDocument()
  })

  it('🔴 I1 · con cifras de tarjetas ≠ 0, el tooltip de «Total cobrado» dice qué incluye y qué no', async () => {
    pintar()
    expect(await screen.findByText('salesSummary.tooltips.totalCollectedWithGiftCards')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.tooltips.totalCollected')).not.toBeInTheDocument()
  })

  it('control · sin tarjetas, el tooltip de «Total cobrado» de siempre y ningún renglón de tarjetas', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, giftCardLoads: 0, giftCardLoadsCount: 0, paidWithGiftCardBalance: 0 } })
    pintar()
    expect(await screen.findByText('salesSummary.tooltips.totalCollected')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.tooltips.totalCollectedWithGiftCards')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.rows.giftCardLoads')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.rows.paidWithGiftCardBalance')).not.toBeInTheDocument()
  })

  it('«Pagado con saldo» va justo después de «Neto cobrado», al ras: trae propina, no es una parte de «Ventas netas» (Codex r2 #3)', async () => {
    pintar()
    const pagado = await screen.findByText('salesSummary.rows.paidWithGiftCardBalance')
    expect(antes(screen.getByText('salesSummary.rows.totalCollected'), pagado)).toBe(true)
    expect(pagado.closest('.justify-between')).toHaveClass('px-4')
    expect(antes(pagado, screen.getByText('salesSummary.rows.netProfit'))).toBe(true)
  })

  it('🔴 M3 · sin «Neto cobrado» en las métricas, «Pagado con saldo» no queda colgado bajo otro renglón', async () => {
    // `localStorage` es un vi.fn() de setup.ts (mockReset lo vacía en cada prueba): las preferencias guardadas se fingen aquí.
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales', 'netSales', 'taxes', 'tips'] }))
    pintar()
    await screen.findByText('salesSummary.rows.taxes')
    expect(screen.queryByText('salesSummary.rows.paidWithGiftCardBalance')).not.toBeInTheDocument()
  })

  it('🔴 Codex r1 #2 del carril F · con «Neto cobrado» y sin «Ventas netas», «Pagado con saldo» sigue saliendo (sin sangría)', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales', 'tips', 'totalCollected'] }))
    pintar()
    const pagado = await screen.findByText('salesSummary.rows.paidWithGiftCardBalance')
    expect(pagado.closest('.justify-between')).toHaveClass('px-4')
  })

  it('🔴 M1 · con estado de cuenta (Pro), la línea de lo pagado con saldo sale justo después de él', async () => {
    h.response = respuesta({ giftCardBalanceBreakdown: { amount: 330, count: 3, tips: 30, refunds: 0 } })
    pintar()
    const estado = await screen.findByTestId('estado-de-cuenta')
    const linea = screen.getByText(/^salesSummary\.giftBalanceLine\(/)
    expect(antes(estado, linea)).toBe(true)
    expect(linea.textContent).toContain('count=3')
    expect(linea.textContent).toContain('$330.00')
  })

  it('🔴 M2 · si algo regresó al saldo, la línea lo dice (bruto y lo devuelto, sin restar en el panel)', async () => {
    h.response = respuesta({ giftCardBalanceBreakdown: { amount: 330, count: 3, tips: 30, refunds: 50 } })
    pintar()
    const linea = await screen.findByText(/^salesSummary\.giftBalanceLineWithRefunds\(/)
    expect(linea.textContent).toContain('$330.00')
    expect(linea.textContent).toContain('refunds=$50.00')
  })

  it('sin Reportes avanzados (Free), la línea sale en «Métodos de pago»', async () => {
    h.access = false
    h.response = respuesta({ giftCardBalanceBreakdown: { amount: 330, count: 3, tips: 30, refunds: 0 } })
    pintar()
    expect(await screen.findByText(/^salesSummary\.giftBalanceLine\(/)).toBeInTheDocument()
    expect(screen.queryByTestId('estado-de-cuenta')).not.toBeInTheDocument()
  })

  it('🔴 el renglón de cargas lleva su conteo sólo si es > 0: nunca «0 tarjetas» junto a un monto (lote ⭐ 5b)', async () => {
    // Sólo cancelaciones de cargas de otro periodo: neto negativo y 0 tarjetas cargadas en el rango.
    h.response = respuesta({ summary: { ...CON_TARJETAS, giftCardLoads: -500, giftCardLoadsCount: 0 } })
    pintar()
    await screen.findByText('salesSummary.rows.giftCardLoads')
    expect(screen.queryByText(/salesSummary\.giftCardsCountLabel/)).not.toBeInTheDocument()
  })

  it('🔴 sin renglón de cargas en pantalla (cargas = 0), el tooltip de «Total cobrado» no dice «(va en su renglón)» (lote ⭐ 5c)', async () => {
    h.response = respuesta({ summary: { ...CON_TARJETAS, giftCardLoads: 0, giftCardLoadsCount: 0 } })
    pintar()
    expect(await screen.findByText('salesSummary.tooltips.totalCollectedWithGiftCardsNoLoadsRow')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.tooltips.totalCollectedWithGiftCards')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.rows.giftCardLoads')).not.toBeInTheDocument()
  })

  it('🔴 (dinero) el único cobro del rango fue con saldo: sin buckets, la línea del saldo sale igual y «Métodos de pago» no enseña 0 % (lote ⭐ 5d)', async () => {
    h.response = SOLO_SALDO()
    pintar()
    const linea = await screen.findByText(/^salesSummary\.giftBalanceLine\(/)
    expect(linea.textContent).toContain('$69.00')
    expect(linea.textContent).toContain('count=1')
    expect(screen.getByText('salesSummary.paymentMethodsEmpty')).toBeInTheDocument()
    // Nada de «Tarjeta / Efectivo / Otro» en $0.00 y 0 %.
    expect(screen.queryByText('0 trans.')).not.toBeInTheDocument()
  })

  it('🔴 sin nada que repartir (los métodos suman 0, el rango de sólo saldo), la barra de arriba no pinta segmentos de 0 % (lote ⭐ r1)', async () => {
    h.response = SOLO_SALDO()
    pintar()
    await screen.findByText(/^salesSummary\.giftBalanceLine\(/)
    // Ni la barra ni su leyenda «Tarjeta 0 % · Efectivo 0 % · Otro 0 %».
    expect(screen.queryByText('salesSummary.paymentTypes.card')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.paymentTypes.cash')).not.toBeInTheDocument()
  })

  it('🔴 full-testing v2 #1 · la barra de arriba reparte lo VENDIDO: sin el efectivo de las cargas y con el saldo de tarjeta', async () => {
    h.response = respuesta({
      summary: { ...SUMMARY, totalCollected: 150, giftCardLoads: 950, giftCardLoadsCount: 3, paidWithGiftCardBalance: 150 },
      // dinero: $950 de cargas en efectivo · ventas: los $150 se pagaron con saldo.
      byPaymentMethod: [{ method: 'CASH', amount: 950, count: 3, percentage: 100 }],
      salesByPaymentMethod: [{ method: 'GIFT_CARD', amount: 150, count: 1, percentage: 100 }],
    })
    pintar()
    const total = await tarjetaDelTotal()
    // Antes: «Efectivo 100%» (los $950 de cargas bajo un total de $150). Ahora el saldo es el 100 % y el efectivo, 0 %.
    expect(porcentajeEnLeyenda(total, 'salesSummary.paymentTypes.giftCardBalance')).toBe('100%')
    expect(porcentajeEnLeyenda(total, 'salesSummary.paymentTypes.cash')).toBe('0%')
  })

  it('🔴 full-testing v2 #1 (Codex r1 #1) · con un método en negativo (una devolución del día) no se pinta un reparto imposible', async () => {
    h.response = respuesta({
      byPaymentMethod: [{ method: 'CASH', amount: -200, count: 1, percentage: 0 }],
      salesByPaymentMethod: [
        { method: 'CASH', amount: -200, count: 1, percentage: -200 },
        { method: 'GIFT_CARD', amount: 300, count: 1, percentage: 300 },
      ],
    })
    pintar()
    const total = await tarjetaDelTotal()
    expect(within(total).queryByText('salesSummary.paymentTypes.giftCardBalance')).not.toBeInTheDocument()
    expect(within(total).queryByText('salesSummary.paymentTypes.cash')).not.toBeInTheDocument()
  })

  it('control · con cobros reales la barra de arriba sí reparte por método', async () => {
    h.response = respuesta({ byPaymentMethod: [{ method: 'CASH', amount: 12500, count: 18, percentage: 100 }] })
    pintar()
    // La leyenda y el tooltip (que aquí se pinta en línea) dicen el método.
    expect((await screen.findAllByText('salesSummary.paymentTypes.cash')).length).toBeGreaterThan(0)
  })
})

/** El monto que pinta el renglón de `etiqueta` (la llave i18n), en la misma fila. */
const montoDe = (etiqueta: string) =>
  (screen.getByText(etiqueta).closest('.justify-between') as HTMLElement).querySelector('[data-monto]')?.textContent

describe('SalesSummary · cabecera (carril B, 21-nov: D6, D2, D1, D9.1)', () => {
  it('🔴 D6 · «Sin cobrar» lee unpaidSales (no deferredSales) con cuántas cuentas, y sale solo si hay cuentas abiertas', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, deferredSales: 747.5, unpaidSales: 695, unpaidOrders: 3 } })
    pintar()
    const fila = await screen.findByText('salesSummary.rows.deferredSales')
    expect(montoDe('salesSummary.rows.deferredSales')).toBe('$695.00')
    expect(within(fila.closest('.justify-between') as HTMLElement).getByText('3 salesSummary.unpaidOrdersLabel(count=3)')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.deferredSales')).toBeInTheDocument()
  })

  it('D6 · sin cuentas abiertas y sin elegirla en Métricas, «Sin cobrar» no sale', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, unpaidSales: 0, unpaidOrders: 0 } })
    pintar()
    await screen.findByText('salesSummary.rows.netSales')
    expect(screen.queryByText('salesSummary.rows.deferredSales')).not.toBeInTheDocument()
  })

  it('D6 · con un servidor viejo (sin unpaidSales) y elegida en Métricas, «Sin cobrar» cae a deferredSales', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({ selectedMetrics: ['grossSales', 'netSales', 'deferredSales', 'netProfit'] }),
    )
    const { unpaidSales, unpaidOrders, tenderCommissions, refundCount, ...viejo } = SUMMARY
    h.response = respuesta({ summary: { ...viejo, deferredSales: 80 } })
    pintar()
    await screen.findByText('salesSummary.rows.deferredSales')
    expect(montoDe('salesSummary.rows.deferredSales')).toBe('$80.00')
    // Codex r2 #9: sus cifras traen propina y cuentas abiertas en el bruto: las ayudas no afirman la regla nueva.
    expect(screen.getByText('salesSummary.tooltips.deferredSalesOld')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.grossSalesOld')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.tooltips.deferredSales')).not.toBeInTheDocument()
    // Codex r3 #9: tampoco dice que «Neto cobrado» y «Ganancia neta» restan comisiones de terceros.
    expect(screen.getByText('salesSummary.tooltips.netProfitOld')).toBeInTheDocument()
  })

  it('🔴 D1 · «Comisiones de terceros» va bajo «Comisiones de plataforma», en negativo, sólo si no es 0', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, tenderCommissions: 27 } })
    pintar()
    const terceros = await screen.findByText('salesSummary.rows.tenderCommissions')
    expect(antes(screen.getByText('salesSummary.rows.platformFees'), terceros)).toBe(true)
    expect(antes(terceros, screen.getByText('salesSummary.rows.totalCollected'))).toBe(true)
    expect(montoDe('salesSummary.rows.tenderCommissions')).toBe('-$27.00')
    expect(screen.getByText('salesSummary.tooltips.tenderCommissions')).toBeInTheDocument()
  })

  it('D1 · en 0 (o con un servidor viejo) no hay renglón de terceros', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, tenderCommissions: 0 } })
    pintar()
    await screen.findByText('salesSummary.rows.platformFees')
    expect(screen.queryByText('salesSummary.rows.tenderCommissions')).not.toBeInTheDocument()
  })

  it('🔴 D9.1 · con un comercio elegido el servidor manda la vista de movimientos: sin renglones de orden y con el aviso', async () => {
    h.response = respuesta({
      filtered: true,
      summary: {
        ...SUMMARY, grossSales: null, items: null, serviceCosts: null, discounts: null, netSales: null, deferredSales: null,
        taxes: null, unpaidSales: null, unpaidOrders: null, totalCollected: 97, netProfit: 97, transactionCount: 1,
      },
    })
    pintar()
    await screen.findByText('salesSummary.rows.totalCollected')
    for (const k of ['grossSales', 'discounts', 'netSales', 'taxes', 'totalSales', 'deferredSales'])
      expect(screen.queryByText(`salesSummary.rows.${k}`)).not.toBeInTheDocument()
    expect(screen.getByText('salesSummary.controls.filterBy.hiddenMetricsMessage')).toBeInTheDocument()
    // Codex r4 #4: las ayudas dicen que «Neto cobrado» y «Ganancia neta» salen de los pagos del filtro, no de las ventas netas.
    expect(screen.getByText('salesSummary.tooltips.totalCollectedMovements')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.netProfitMovements')).toBeInTheDocument()
    // Un cero en un renglón negativo es «$0.00», nunca «−$0.00» (visto en la pasada del navegador).
    expect(montoDe('salesSummary.rows.refunds')).toBe('$0.00')
  })
})

describe('Reporte de Ventas si falla la carga', () => {
  it('avisa con Reintentar en vez de quedarse cargando para siempre', async () => {
    h.response = new Error('500')
    h.access = true
    pintar()
    await screen.findByRole('alert')
    expect(screen.getByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Cargando resumen')).toBeNull()
  })

  it('🔴 D3 · un cajero sin `reports:read` (403) ve «sin permiso» de inmediato, sin los 3 reintentos (~7 s de esqueleto)', async () => {
    h.response = Object.assign(new Error('403'), { response: { status: 403 } })
    // Con los reintentos POR DEFECTO de la app (`new QueryClient()` en dashboard-main.tsx), no con `retry: false`.
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SalesSummary />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('loadFailure.forbidden', {}, { timeout: 800 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
  })
})

describe('SalesSummary · estado del periodo (carril C)', () => {
  it('le pasa al estado de cuenta los destinos de cada cobro que manda el SERVIDOR', async () => {
    const destinos = {
      drawer: { collected: 100, refunds: 0, refundCount: 0, platformFee: 0, netToReceive: 100, transactionCount: 1 },
      terminal: { collected: 0, refunds: 0, refundCount: 0, platformFee: 0, netToReceive: 0, transactionCount: 0 },
      online: { collected: 200, refunds: 0, refundCount: 0, platformFee: 6, netToReceive: 194, transactionCount: 1 },
      other: { collected: 0, refunds: 0, refundCount: 0, platformFee: 0, netToReceive: 0, transactionCount: 0 },
      tenderCommissions: 0,
    }
    h.response = respuesta({ statementDestinations: destinos })
    pintar()
    await screen.findByTestId('estado-de-cuenta')
    expect(h.statementProps?.destinations).toEqual(destinos)
  })

  // hz:8b989ab1:D3: el administrador veía cuánto cae al banco cada día aunque la marca guardara «Saldo disponible» para el dueño.
  it('🔴 marca blanca sin «Saldo disponible» para el puesto: ni estado del periodo ni semana de depósitos; sí las formas de pago', async () => {
    h.saldo = false
    pintar()
    expect(await screen.findByText('salesSummary.sections.paymentMethods')).toBeInTheDocument()
    expect(screen.queryByTestId('estado-de-cuenta')).toBeNull()
    expect(screen.queryByTestId('semana-de-depositos')).toBeNull()
    expect(h.pedidos.map(p => p.includeSettlementProjection)).toEqual([false])
    expect(h.exporte).toMatchObject({ conDepositos: false })
  })

  it('con «Saldo disponible» (y en un negocio normal) sale todo como siempre', async () => {
    pintar()
    expect(await screen.findByTestId('estado-de-cuenta')).toBeInTheDocument()
    expect(screen.getByTestId('semana-de-depositos')).toBeInTheDocument()
    expect(h.pedidos.map(p => p.includeSettlementProjection)).toEqual([true])
    expect(h.exporte).toMatchObject({ conDepositos: true })
  })
})

// D3 (Resumen de ventas): tres controles que no hacían nada. «Terminales» sólo tenía «Todas»; «Agrupar las métricas por» se elegía,
// se «Aplicaba» y los números no cambiaban (la petición manda `groupBy: 'paymentMethod'` fijo); y el botón de gráfica por métrica
// no tenía ninguna gráfica que lo use. Una pantalla no puede ofrecer lo que no hace.
describe('Resumen de ventas · sólo controles que hacen algo (D3)', () => {
  const abrirPanelDeControles = async () => {
    await tarjetaDelTotal()
    // La píldora «Métricas» abre el panel lateral, que pinta TODOS sus subpaneles (los inactivos fuera de pantalla).
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.metrics\.label/ }))
    return screen.findByRole('dialog')
  }

  it('🔴 la fila de píldoras ya no trae «Terminales» ni «Agrupar las métricas por»; las demás siguen', async () => {
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByText('salesSummary.controls.terminal.label')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.controls.groupBy.label')).not.toBeInTheDocument()
    for (const llave of ['reportType', 'viewType', 'filterBy', 'metrics']) {
      expect(screen.getByText(`salesSummary.controls.${llave}.label`)).toBeInTheDocument()
    }
  })

  it('🔴 el panel de controles no trae renglones ni subpaneles de «Terminales» ni de «Agrupar…»', async () => {
    pintar()
    const panel = await abrirPanelDeControles()
    expect(within(panel).queryByText('salesSummary.controls.terminal.label')).not.toBeInTheDocument()
    expect(within(panel).queryByText('salesSummary.controls.groupBy.label')).not.toBeInTheDocument()
    expect(within(panel).queryByText('salesSummary.controls.terminal.longDescription')).not.toBeInTheDocument()
    expect(within(panel).queryByText('salesSummary.controls.groupBy.longDescription')).not.toBeInTheDocument()
    // Los renglones que sí hacen algo siguen en su lugar.
    expect(within(panel).getByText('salesSummary.controls.reportType.description')).toBeInTheDocument()
    expect(within(panel).getByText('salesSummary.controls.filterBy.description')).toBeInTheDocument()
  })

  it('🔴 «Métricas» ya no ofrece la gráfica por métrica ni explica un icono que no existe', async () => {
    pintar()
    const panel = await abrirPanelDeControles()
    expect(within(panel).queryByText('salesSummary.controls.metrics.chartHint')).not.toBeInTheDocument()
    // Cada métrica es una fila con su casilla y ningún botón (antes, las cuatro «graficables» traían el del icono de barras).
    for (const metrica of ['grossSales', 'netSales', 'totalCollected', 'netProfit']) {
      const fila = within(panel).getByText(`salesSummary.controls.metrics.options.${metrica}`).closest('.cursor-pointer') as HTMLElement
      expect(within(fila).queryByRole('button')).toBeNull()
    }
  })

  it('🔴 una preferencia vieja con terminal, groupBy y chartMetric no rompe la pantalla y se vuelve a guardar sin esas llaves', async () => {
    // `localStorage` es un vi.fn() de setup.ts (mockReset lo vacía en cada prueba): lo guardado antes se finge aquí.
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        selectedMetrics: ['grossSales', 'netSales', 'totalCollected'],
        chartMetric: 'netSales',
        viewType: 'pie',
        reportType: 'summary',
        groupBy: 'channel',
        terminal: 'all',
        paymentMethodFilter: null,
        cardTypeFilter: null,
      }),
    )
    pintar()
    await tarjetaDelTotal()
    // Lo que sí cuenta de lo viejo se respeta: tres métricas y la vista «circular».
    expect(screen.getByText('salesSummary.controls.viewType.options.pie')).toBeInTheDocument()
    const guardados = vi.mocked(localStorage.setItem).mock.calls
    const guardado = guardados[guardados.length - 1]
    expect(guardado?.[0]).toBe('avoqado:salesSummary:preferences')
    const prefs = JSON.parse(guardado?.[1] as string)
    expect(prefs.selectedMetrics).toEqual(['grossSales', 'netSales', 'totalCollected'])
    expect(prefs).not.toHaveProperty('groupBy')
    expect(prefs).not.toHaveProperty('chartMetric')
    expect(prefs).not.toHaveProperty('terminal')
  })

  it('🔴 Codex r0 · una selección guardada con métricas repetidas se limpia: la píldora cuenta una, no dos (si no, «Aplicar» dejaría cero)', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales', 'grossSales'] }))
    pintar()
    await tarjetaDelTotal()
    expect(screen.getByRole('button', { name: /salesSummary\.controls\.metrics\.label\s*1$/ })).toBeInTheDocument()
  })

  it('🔴 Codex r1 #1 · cada opción de los subpaneles tiene su propio id: «Todos» de Filtrar por no mueve el borrador de Comercio', async () => {
    h.merchants = [
      { id: 'm1', displayName: 'Comercio Uno', provider: { name: 'Blumon' } },
      { id: 'm2', displayName: 'Comercio Dos', provider: { name: 'AngelPay' } },
    ]
    pintar()
    const panel = await abrirPanelDeControles()
    // Los subpaneles viven todos en el DOM; si dos opciones comparten id, el `htmlFor` de una activa el radio de OTRA.
    const ids = within(panel).getAllByRole('radio', { hidden: true }).map(r => r.id)
    expect(ids.length).toBeGreaterThan(10)
    expect(new Set(ids).size).toBe(ids.length)
    // El caso de Codex: en Filtrar por, elegir Efectivo y volver a «Todos» regresa su borrador a «sin filtro» (Aplicar apagado).
    const filtrarPor = within(panel).getByText('salesSummary.controls.filterBy.longDescription').closest('.absolute') as HTMLElement
    fireEvent.click(within(filtrarPor).getByText('salesSummary.controls.filterBy.paymentMethod.options.cash'))
    expect(within(filtrarPor).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true })).toBeEnabled()
    fireEvent.click(within(filtrarPor).getByText('salesSummary.controls.filterBy.paymentMethod.options.all'))
    expect(within(filtrarPor).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true })).toBeDisabled()
  })

  it('🔴 Codex r14 #2 · si la afiliación elegida sale de la lista, el filtro se quita solo (el SERVIDOR ya la rechaza con 400)', async () => {
    h.merchants = [
      { id: 'm1', displayName: 'Comercio Uno', provider: { name: 'Blumon' } },
      { id: 'm2', displayName: 'Comercio Dos', provider: { name: 'AngelPay' } },
    ]
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
    pintar(qc)
    const panel = await abrirPanelDeControles()
    const comercio = panel.querySelector('[data-panel="merchant"]') as HTMLElement
    fireEvent.click(within(comercio).getByText('Comercio Uno'))
    fireEvent.click(within(comercio).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true }))
    await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]).toMatchObject({ merchantAccountId: 'm1' }))
    // Soporte retira «Comercio Uno»: la lista se actualiza y la lectura que usa la pantalla ya no lleva el filtro (la de sin filtro
    // puede venir de la caché, por eso se mira la consulta activa y no la última petición).
    h.merchants = [{ id: 'm2', displayName: 'Comercio Dos', provider: { name: 'AngelPay' } }]
    await act(() => qc.invalidateQueries({ queryKey: ['venueMerchantAccounts'] }))
    await waitFor(() => {
      const activas = qc.getQueryCache().findAll({ type: 'active' }).map(q => JSON.stringify(q.queryKey))
      expect(activas.some(k => k.includes('"merchantAccountId":"m1"'))).toBe(false)
    })
  })

  describe('Codex r15 #2 · el borrador y lo aplicado se limpian cada uno por su cuenta cuando sale una afiliación de la lista', () => {
    const alfa = { id: 'm1', displayName: 'Comercio Uno', provider: { name: 'Blumon' } }
    const beta = { id: 'm2', displayName: 'Comercio Dos', provider: { name: 'AngelPay' } }
    const gama = { id: 'm3', displayName: 'Comercio Tres', provider: { name: 'Blumon' } }
    const preparar = async () => {
      h.merchants = [alfa, beta, gama]
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
      pintar(qc)
      const comercio = (await abrirPanelDeControles()).querySelector('[data-panel="merchant"]') as HTMLElement
      const aplicar = () => within(comercio).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true })
      const retirar = async (quedan: unknown[]) => {
        h.merchants = quedan
        await act(() => qc.invalidateQueries({ queryKey: ['venueMerchantAccounts'] }))
      }
      return { qc, comercio, aplicar, retirar }
    }

    it('🔴 retiran el aplicado (Alfa): Beta, elegido en el borrador, se queda y se puede aplicar', async () => {
      const { qc, comercio, aplicar, retirar } = await preparar()
      fireEvent.click(within(comercio).getByText('Comercio Uno'))
      fireEvent.click(aplicar())
      await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]).toMatchObject({ merchantAccountId: 'm1' }))
      // «Aplicar» cierra el panel: se vuelve a abrir y en el borrador se elige Beta, sin aplicar.
      const otraVez = (await abrirPanelDeControles()).querySelector('[data-panel="merchant"]') as HTMLElement
      const aplicarOtraVez = () => within(otraVez).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true })
      fireEvent.click(within(otraVez).getByText('Comercio Dos'))
      expect(aplicarOtraVez()).toBeEnabled()
      await retirar([beta, gama])
      // Lo aplicado ya es «Todos» (la consulta activa no lleva Alfa) y el borrador sigue en Beta: hay un cambio por aplicar.
      await waitFor(() => {
        const activas = qc.getQueryCache().findAll({ type: 'active' }).map(q => JSON.stringify(q.queryKey))
        expect(activas.some(k => k.includes('"merchantAccountId":"m1"'))).toBe(false)
      })
      expect(aplicarOtraVez()).toBeEnabled()
    })

    it('🔴 retiran el que sólo estaba en el borrador: el borrador vuelve a «Todos» y no queda nada por aplicar', async () => {
      const { comercio, aplicar, retirar } = await preparar()
      fireEvent.click(within(comercio).getByText('Comercio Dos'))
      expect(aplicar()).toBeEnabled()
      await retirar([alfa, gama])
      await waitFor(() => expect(aplicar()).toBeDisabled())
    })
  })

  it('🔴 Codex r1 #2 · una preferencia con `selectedMetrics` que no es lista descarta TODO lo guardado (no deja un filtro corrupto vivo)', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({ selectedMetrics: 'grossSales', paymentMethodFilter: 'CARD', cardTypeFilter: 42 }),
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    pintar()
    await tarjetaDelTotal()
    expect(screen.getByText('salesSummary.controls.viewType.options.gauge')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.controls.filterBy.active')).not.toBeInTheDocument()
  })

  it('control · una preferencia corrupta no tumba la pantalla (arranca con lo de siempre)', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue('{no es json')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    pintar()
    await tarjetaDelTotal()
    expect(screen.getByText('salesSummary.controls.viewType.options.gauge')).toBeInTheDocument()
  })

  it('el aviso del plan Gratis se queda sin controles (Pro) y con sus tres promesas', async () => {
    h.access = false
    pintar()
    for (const promesa of ['history', 'periods', 'breakdowns', 'export']) {
      expect(await screen.findByText(new RegExp(`salesSummary\\.basic\\.upsell\\.${promesa}$`))).toBeInTheDocument()
    }
    expect(screen.queryByText('salesSummary.controls.reportType.label')).not.toBeInTheDocument()
  })
})

describe('SalesSummary · canales y lo cobrado por adelantado (carril G: D4, D5)', () => {
  it('🔴 D5 · «Paquetes vendidos en línea» y «Depósitos de reservas» van debajo de «Ganancia neta», con su conteo y su ayuda', async () => {
    h.response = respuesta({
      summary: { ...CON_TARJETAS, packagesSoldOnline: 2000, packagesSoldOnlineCount: 2, reservationDeposits: 220, reservationDepositsCount: 3, reservationDepositsRefunded: 230 },
    })
    pintar()
    const paquetes = await screen.findByText('salesSummary.rows.packagesSoldOnline')
    const depositos = screen.getByText('salesSummary.rows.reservationDeposits')
    expect(antes(screen.getByText('salesSummary.rows.netProfit'), paquetes)).toBe(true)
    expect(antes(screen.getByText('salesSummary.rows.netProfit'), depositos)).toBe(true)
    expect(screen.getByText('2 salesSummary.packagesCountLabel(count=2)')).toBeInTheDocument()
    expect(screen.getByText(/^3 salesSummary\.depositsCountLabelWithRefunds\(count=3,refunded=/)).toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.packagesSoldOnline')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.reservationDeposits')).toBeInTheDocument()
  })

  it('🔴 D5 · un depósito cobrado y devuelto en el mismo periodo ($0 neto) no desaparece: dice su conteo y lo devuelto', async () => {
    h.response = respuesta({
      summary: { ...CON_TARJETAS, packagesSoldOnline: 0, packagesSoldOnlineCount: 0, reservationDeposits: 0, reservationDepositsCount: 1, reservationDepositsRefunded: 300 },
    })
    pintar()
    expect(await screen.findByText('salesSummary.rows.reservationDeposits')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.rows.packagesSoldOnline')).not.toBeInTheDocument()
    expect(screen.getByText(/^1 salesSummary\.depositsCountLabelWithRefunds\(count=1,refunded=/)).toBeInTheDocument()
  })

  it('🔴 Codex r2 #5 · los paquetes en otra moneda se dicen aparte y no se suman a los pesos', async () => {
    h.response = respuesta({
      summary: { ...CON_TARJETAS, packagesSoldOnline: 0, packagesSoldOnlineCount: 0, packagesSoldOnlineOtherCurrencies: [{ currency: 'USD', amount: 100, count: 1 }] },
    })
    pintar()
    expect(await screen.findByText('salesSummary.rows.packagesSoldOnline')).toBeInTheDocument()
    // Con su código (Codex r3 #5): «USD 100.00», nunca un «$100.00» que se lee como pesos.
    expect(screen.getByTestId('paquetes-otra-moneda')).toHaveTextContent('salesSummary.packagesOtherCurrency(amount=USD 100.00,count=1)')
  })

  it('🔴 Codex r3 #2 · un filtro de pago guardado que la petición no llevó (plan Gratis) no esconde los anticipos ni las tablas', async () => {
    h.access = false
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ paymentMethodFilter: 'CASH' }))
    const fila = { grossSales: 100, discounts: 0, refunds: 0, netSales: 100, tips: 0, platformFees: 0, tenderCommissions: 0, totalCollected: 100, orderCount: 1, transactionCount: 1, refundCount: 0 }
    h.response = respuesta({
      summary: { ...CON_TARJETAS, packagesSoldOnline: 1200, packagesSoldOnlineCount: 1 },
      filtered: false,
      byChannel: [{ key: 'COUNTER', ...fila }],
      byOrderType: [{ key: 'DINE_IN', ...fila }],
    })
    pintar()
    expect(await screen.findByText('salesSummary.rows.packagesSoldOnline')).toBeInTheDocument()
    expect(screen.getByTestId('ventas-por-canal')).toBeInTheDocument()
    expect(screen.queryByTestId('ventas-por-canal-filtro')).toBeNull()
  })

  it('control · sin paquetes ni depósitos (o con un servidor viejo) no hay renglones', async () => {
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByText('salesSummary.rows.packagesSoldOnline')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.rows.reservationDeposits')).not.toBeInTheDocument()
  })

  it('D4 · la sección «Ventas por canal» sale con lo que manda el servidor', async () => {
    const fila = { grossSales: 100, discounts: 0, refunds: 0, netSales: 100, tips: 0, platformFees: 0, tenderCommissions: 0, totalCollected: 100, orderCount: 1, transactionCount: 1, refundCount: 0 }
    h.response = respuesta({ byChannel: [{ key: 'RAPPI', ...fila }], byOrderType: [{ key: 'DELIVERY', ...fila }] })
    pintar()
    expect(await screen.findByTestId('ventas-por-canal')).toBeInTheDocument()
    expect(screen.getAllByText('salesSummary.channels.names.RAPPI').length).toBeGreaterThan(0)
  })

  it('🔴 D4 · plan Gratis (decisión del founder del 22-nov): ve sus tablas de hoy, sin candado', async () => {
    h.access = false
    const fila = { grossSales: 100, discounts: 0, refunds: 0, netSales: 100, tips: 0, platformFees: 0, tenderCommissions: 0, totalCollected: 100, orderCount: 1, transactionCount: 1, refundCount: 0 }
    h.response = respuesta({ byChannel: [{ key: 'COUNTER', ...fila }], byOrderType: [{ key: 'DINE_IN', ...fila }] })
    pintar()
    expect(await screen.findByTestId('ventas-por-canal')).toBeInTheDocument()
    expect(screen.queryByTestId('ventas-por-canal-candado')).toBeNull()
  })

  it('🔴 D4 · plan Gratis con un servidor que no trae las tablas: no hay candado ni texto de «plan Pro»', async () => {
    h.access = false
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByTestId('ventas-por-canal-candado')).toBeNull()
    expect(screen.queryByText('salesSummary.channels.lockedByPlan')).toBeNull()
  })
})

describe('SalesSummary · lo que se recibe antes de la venta (hz:57ef22f9)', () => {
  const ABONOS = 'salesSummary.rows.workOrderPayments'
  const YA = 'salesSummary.rows.alreadyReceived'

  it('🔴 «Abonos de encargos» va en «Aparte», con su conteo y su ayuda', async () => {
    h.puedeVerPedidos = false // sin «Cancelaciones», el título «Aparte» depende sólo de este renglón
    h.response = respuesta({ summary: { ...SUMMARY, workOrderPayments: 320, workOrderPaymentsCount: 2, workOrderPaymentsRefunded: 0 } })
    pintar()
    const abonos = await screen.findByText(ABONOS)
    expect(antes(screen.getByText('salesSummary.apart'), abonos)).toBe(true)
    expect(montoDe(ABONOS)).toBe('$320.00')
    expect(screen.getByText('2 salesSummary.depositsCountLabel(count=2)')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.workOrderPayments')).toBeInTheDocument()
    // Entró dinero, pero ninguna venta: no hay nada que restar.
    expect(screen.queryByText(YA)).not.toBeInTheDocument()
  })

  it('🔴 un abono cobrado y reembolsado en el mismo periodo ($0 neto) no desaparece: dice cuántos y cuánto se reembolsó', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, workOrderPayments: 0, workOrderPaymentsCount: 1, workOrderPaymentsRefunded: 300 } })
    pintar()
    expect(await screen.findByText(ABONOS)).toBeInTheDocument()
    expect(montoDe(ABONOS)).toBe('$0.00')
    expect(screen.getByText('1 salesSummary.depositsCountLabelWithRefunds(count=1,refunded=$300.00)')).toBeInTheDocument()
  })

  it('🔴 «Ya lo habías recibido» suma abonos y lo pagado al reservar, y se resta entre las comisiones de terceros y «Neto cobrado»', async () => {
    h.response = respuesta({
      summary: { ...SUMMARY, tenderCommissions: 27, workOrderPaymentsApplied: 300, reservationPrepaymentsApplied: 150.5 },
    })
    pintar()
    const ya = await screen.findByText(YA)
    expect(montoDe(YA)).toBe('-$450.50')
    expect(antes(screen.getByText('salesSummary.rows.tenderCommissions'), ya)).toBe(true)
    expect(antes(ya, screen.getByText('salesSummary.rows.totalCollected'))).toBe(true)
    expect(ya.closest('.justify-between')?.querySelector('.bg-red-500')).not.toBeNull()
    expect(screen.getByText('salesSummary.tooltips.alreadyReceived')).toBeInTheDocument()
    expect(screen.queryByText(ABONOS)).not.toBeInTheDocument()
  })

  it.each([
    ['sólo el anticipo de una cita', { reservationPrepaymentsApplied: 150 }],
    ['sólo el abono de un encargo', { workOrderPaymentsApplied: 150 }],
  ])('🔴 con %s también sale (el otro campo puede no venir)', async (_, campos) => {
    h.response = respuesta({ summary: { ...SUMMARY, ...campos } })
    pintar()
    await screen.findByText(YA)
    expect(montoDe(YA)).toBe('-$150.00')
  })

  it('🔴 una venta sin ningún cobro en el periodo (perdonada con abono de otro mes) no dice «No hubo ventas»', async () => {
    h.response = respuesta({
      summary: { ...SUMMARY, grossSales: 300, items: 300, netSales: 300, taxes: 41.38, tips: 0, platformFees: 0, commissions: 0,
        totalCollected: 0, netProfit: 300, transactionCount: 0, workOrderPaymentsApplied: 300 },
      byPaymentMethodDetailed: [],
    })
    pintar()
    await screen.findByText(YA)
    expect(montoDe('salesSummary.rows.netSales')).toBe('$300.00')
    expect(montoDe(YA)).toBe('-$300.00')
    expect(montoDe('salesSummary.rows.totalCollected')).toBe('$0.00')
    expect(screen.queryByText('salesSummary.empty')).not.toBeInTheDocument()
  })

  it.each([
    ['un SERVIDOR anterior que no manda los campos', {}],
    ['todo en cero', { workOrderPayments: 0, workOrderPaymentsCount: 0, workOrderPaymentsRefunded: 0, workOrderPaymentsApplied: 0, reservationPrepaymentsApplied: 0 }],
  ])('control · con %s, la pantalla de hoy: ni renglones nuevos, ni «Aparte», ni NaN', async (_, campos) => {
    h.puedeVerPedidos = false
    h.response = respuesta({ summary: { ...SUMMARY, ...campos } })
    const { container } = pintar()
    await screen.findByText('salesSummary.rows.totalCollected')
    for (const k of [ABONOS, YA, 'salesSummary.apart']) expect(screen.queryByText(k)).not.toBeInTheDocument()
    expect(container.textContent).not.toContain('NaN')
  })

  // Con algo ya recibido, «Ganancia neta» no es «Neto cobrado sin propinas»: sale de las ventas netas.
  const FRASE = 'salesSummary.tooltips.totalCollectedWithReceived'
  const A_CREDITO = [{ cardType: 'DEBIT', settlementDays: 1 }, { cardType: 'AMEX', settlementDays: 3 }]
  it.each([
    ['sin tarjetas de regalo', SUMMARY, [], `salesSummary.tooltips.totalCollected. ${FRASE}`],
    ['con tarjetas de regalo', CON_TARJETAS, [], `salesSummary.tooltips.totalCollectedWithGiftCards. ${FRASE}`],
    ['con tiempos de depósito', SUMMARY, A_CREDITO, `salesSummary.tooltips.totalCollected. ${FRASE}. salesSummary.tooltips.totalCollectedSettlement(debitDays=1,amexDays=3)`],
  ])('🔴 con el renglón, el texto de «Ganancia neta» y la ayuda de «Neto cobrado» lo dicen · %s', async (_, summary, settlement, ayuda) => {
    h.settlement = settlement
    h.response = respuesta({ summary: { ...summary, workOrderPaymentsApplied: 300 } })
    pintar()
    expect(await screen.findByText(ayuda)).toBeInTheDocument()
    expect(screen.getByText('salesSummary.netProfitCaptionWithReceived')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.netProfitCaption')).not.toBeInTheDocument()
  })

  it.each([
    ['sin tarjetas de regalo', SUMMARY, [], 'salesSummary.tooltips.totalCollected'],
    ['con tarjetas de regalo', CON_TARJETAS, [], 'salesSummary.tooltips.totalCollectedWithGiftCards'],
    ['con tiempos de depósito', SUMMARY, A_CREDITO, 'salesSummary.tooltips.totalCollected. salesSummary.tooltips.totalCollectedSettlement(debitDays=1,amexDays=3)'],
  ])('control · sin el renglón, los dos textos de hoy, completos · %s', async (_, summary, settlement, ayuda) => {
    h.settlement = settlement
    h.response = respuesta({ summary: { ...summary, workOrderPaymentsApplied: 0, reservationPrepaymentsApplied: 0 } })
    const { container } = pintar()
    expect(await screen.findByText(ayuda)).toBeInTheDocument()
    expect(screen.getByText('salesSummary.netProfitCaption')).toBeInTheDocument()
    expect(container.textContent).not.toContain('WithReceived')
  })

  it('🔴 sin «Neto cobrado» en Métricas, el renglón no sale: «Ganancia neta» no lo resta; sus textos se quedan', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales', 'netSales', 'netProfit'] }))
    h.response = respuesta({ summary: { ...SUMMARY, workOrderPaymentsApplied: 300 } })
    pintar()
    expect(await screen.findByText('salesSummary.netProfitCaptionWithReceived')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.rows.totalCollected')).not.toBeInTheDocument()
    expect(screen.queryByText(YA)).not.toBeInTheDocument()
  })

  it.each([
    ['🔴 con algo ya recibido, las dos lo saben', 300, true],
    ['control · sin nada, ninguna', 0, false],
  ])('«Por periodo» y «Ventas por canal» también restan lo ya recibido: %s', async (_, aplicado, avisan) => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ reportType: 'days' }))
    const metrics = { ...SUMMARY, workOrderPaymentsApplied: aplicado }
    const canal = { ...SUMMARY, tenderCommissions: 0, orderCount: 1, refundCount: 0 }
    h.response = respuesta({
      summary: metrics,
      byPeriod: [{ period: '2026-10-01', periodLabel: '1 oct', metrics }],
      byChannel: [{ key: 'COUNTER', ...canal }],
      byOrderType: [{ key: 'DINE_IN', ...canal }],
    })
    pintar()
    expect(await screen.findByTestId('por-periodo')).toHaveTextContent(String(avisan))
    expect(!!screen.queryByText('salesSummary.alreadyReceivedNote')).toBe(avisan)
  })

  it('en la vista de movimientos (filtro de pago o comercio) «Ya lo habías recibido» no sale: ahí la cuenta parte de los cobros', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, workOrderPaymentsApplied: 300 }, filtered: true })
    pintar()
    await screen.findByText('salesSummary.rows.totalCollected')
    expect(screen.queryByText(YA)).not.toBeInTheDocument()
    expect(screen.getByText('salesSummary.tooltips.totalCollectedMovements')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.netProfitCaption')).toBeInTheDocument()
  })
})

describe('SalesSummary · carril F, pantalla (hz:fefa11b6:D7, D14, D15, D16)', () => {
  const CEROS = { ...SUMMARY, discounts: 0, refunds: 0, platformFees: 0, staffCommissions: 0, commissions: 0, tenderCommissions: 0 }

  it('🔴 D7.1 · «Ventas netas» sale una vez: ya no hay «Total de las ventas» con el mismo número', async () => {
    pintar()
    await screen.findByText('salesSummary.rows.netSales')
    expect(screen.queryByText('salesSummary.rows.totalSales')).not.toBeInTheDocument()
  })

  it('🔴 D7.2 · el orden es la cuenta: impuestos dentro de «Ventas netas», empleados entre «Neto cobrado» y «Ganancia neta», «Sin cobrar» aparte', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, unpaidSales: 695, unpaidOrders: 3, staffCommissions: 50 } })
    pintar()
    const fila = (k: string) => screen.getByText(`salesSummary.rows.${k}`)
    await screen.findByText('salesSummary.rows.netSales')
    expect(antes(fila('netSales'), fila('taxes'))).toBe(true)
    expect(antes(fila('taxes'), fila('tips'))).toBe(true)
    expect(antes(fila('totalCollected'), fila('staffCommissions'))).toBe(true)
    expect(antes(fila('staffCommissions'), fila('netProfit'))).toBe(true)
    expect(antes(fila('netProfit'), fila('deferredSales'))).toBe(true)
    expect(screen.getByText('salesSummary.apart')).toBeInTheDocument()
    // Leyenda de los puntos (D16.15).
    for (const k of ['positive', 'negative', 'neutral']) expect(screen.getByText(`salesSummary.legend.${k}`)).toBeInTheDocument()
  })

  it('🔴 D16.1 · lo que resta y vale cero se pinta «$0.00», nunca «−$0.00»', async () => {
    h.response = respuesta({ summary: CEROS })
    pintar()
    await screen.findByText('salesSummary.rows.discounts')
    for (const k of ['refunds', 'discounts', 'platformFees', 'staffCommissions'])
      expect(montoDe(`salesSummary.rows.${k}`)).toBe('$0.00')
  })

  it('🔴 nota de D14 · una comisión de plataforma revertida (negativa) suma: «$3.00», no «−$3.00»', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, platformFees: -3 } })
    pintar()
    await screen.findByText('salesSummary.rows.platformFees')
    expect(montoDe('salesSummary.rows.platformFees')).toBe('$3.00')
  })

  it('🔴 D7.5 · un periodo sin ventas lo dice con palabras', async () => {
    h.response = respuesta({
      summary: { ...CEROS, grossSales: 0, items: 0, netSales: 0, taxes: 0, tips: 0, totalCollected: 0, netProfit: 0, transactionCount: 0,
        giftCardLoads: 0, giftCardLoadsCount: 0, paidWithGiftCardBalance: 0 },
      byPaymentMethodDetailed: [],
    })
    pintar()
    expect(await screen.findByText('salesSummary.empty')).toBeInTheDocument()
  })

  it('una cortesía de toda la cuenta ($200 − $200, sin cobros) sí es una venta: no dice «No hubo ventas» (hz:57ef22f9)', async () => {
    h.response = respuesta({
      summary: { ...CEROS, grossSales: 200, items: 200, discounts: 200, netSales: 0, taxes: 0, tips: 0, totalCollected: 0, netProfit: 0, transactionCount: 0 },
      byPaymentMethodDetailed: [],
    })
    pintar()
    await tarjetaDelTotal()
    expect(montoDe('salesSummary.rows.netSales')).toBe('$0.00')
    expect(screen.queryByText('salesSummary.empty')).not.toBeInTheDocument()
  })

  it('control · con ventas no sale el aviso de periodo vacío', async () => {
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByText('salesSummary.empty')).not.toBeInTheDocument()
  })

  it('🔴 D7.7 / D15.3 / D16.6 · un filtro de pago guardado en el navegador ya no se restaura ni se vuelve a guardar', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales'], paymentMethodFilter: 'QR_LEGACY', cardTypeFilter: null }))
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByText(/salesSummary\.controls\.filterBy\.active/)).not.toBeInTheDocument()
    expect(h.pedidos.every(p => p.paymentMethod === undefined)).toBe(true)
    const guardados = vi.mocked(localStorage.setItem).mock.calls
    expect(JSON.parse(guardados[guardados.length - 1]?.[1] as string)).not.toHaveProperty('paymentMethodFilter')
  })

  it('🔴 nota de D16 (e) · una vista o un tipo de reporte guardados que no existen caen a lo de siempre', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ viewType: 'radar', reportType: 'quincenas' }))
    pintar()
    await tarjetaDelTotal()
    expect(screen.getByText('salesSummary.controls.viewType.options.gauge')).toBeInTheDocument()
    expect(h.pedidos[0]?.reportType).toBe('summary')
  })

  it('🔴 D15.2 · plan Gratis: los beneficios de Pro se leen, fuera del borroso del candado', async () => {
    h.access = false
    pintar()
    const beneficio = await screen.findByText(/salesSummary\.basic\.upsell\.history$/)
    expect(beneficio.closest('[data-testid="feature-gate"]')).toBeNull()
    expect(screen.getByTestId('feature-gate')).toBeInTheDocument()
  })

  it('🔴 D15 · plan Gratis: ve las métricas de siempre, no las que se guardaron en el navegador con otro negocio, y no las borra', async () => {
    h.access = false
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales', 'netSales'] }))
    pintar()
    expect(await screen.findByText('salesSummary.rows.tips')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.rows.platformFees')).toBeInTheDocument()
    const guardados = vi.mocked(localStorage.setItem).mock.calls
    expect(JSON.parse(guardados[guardados.length - 1]?.[1] as string).selectedMetrics).toEqual(['grossSales', 'netSales'])
  })

  it('🔴 D15.1 · plan Gratis: pasado el corte del día de negocio (4:00), «Hoy» pide el día nuevo sin recargar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-11-23T05:59:00.000Z')) // 23:59 del 22-nov en la Ciudad de México
      h.access = false
      pintar()
      await tarjetaDelTotal()
      // hz:117e7d39:D6: el día de negocio del 22 va de las 4:00 (10:00Z) a las 3:59:59.999 del 23.
      expect(h.pedidos[h.pedidos.length - 1]?.startDate).toBe('2026-11-22T10:00:00.000Z')
      vi.setSystemTime(new Date('2026-11-23T06:01:00.000Z')) // 00:01 del 23-nov: todavía corre el día de negocio del 22
      fireEvent.focus(window)
      await new Promise(r => setTimeout(r, 50))
      expect(h.pedidos[h.pedidos.length - 1]?.startDate).toBe('2026-11-22T10:00:00.000Z')
      vi.setSystemTime(new Date('2026-11-23T10:01:00.000Z')) // 4:01 del 23-nov
      fireEvent.focus(window)
      await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]?.startDate).toBe('2026-11-23T10:00:00.000Z'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 D15 (ajeno del carril E) · un negocio con la zona guardada como «GMT-6» abre en el día de la Ciudad de México, sin tronar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-11-23T18:00:00.000Z'))
      h.access = false
      h.timezone = 'GMT-6'
      pintar()
      await tarjetaDelTotal()
      expect(h.pedidos[h.pedidos.length - 1]?.startDate).toBe('2026-11-23T10:00:00.000Z') // el día de negocio del 23 (4:00)
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 D16.7 / nota (c) · el botón ⋮ tiene nombre y abre los controles con lo que está aplicado', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['grossSales', 'tips'] }))
    pintar()
    await tarjetaDelTotal()
    fireEvent.click(screen.getByRole('button', { name: 'salesSummary.controls.title' }))
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByText('2 salesSummary.controls.metrics.selected')).toBeInTheDocument()
  })

  it('🔴 D16.5 · tocar la casilla de una métrica la cambia (antes sólo servía tocar el texto)', async () => {
    pintar()
    await tarjetaDelTotal()
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.metrics\.label/ }))
    const panel = await screen.findByRole('dialog')
    const casilla = within(panel).getByRole('checkbox', { name: 'salesSummary.controls.metrics.options.items', hidden: true })
    expect(casilla).toHaveAttribute('data-state', 'unchecked')
    fireEvent.click(casilla)
    expect(casilla).toHaveAttribute('data-state', 'checked')
  })

  it('🔴 D16.8 · los subpaneles que no se ven quedan fuera del tabulador (inert)', async () => {
    pintar()
    await tarjetaDelTotal()
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.metrics\.label/ }))
    const panel = await screen.findByRole('dialog')
    const subpanel = (texto: string) => within(panel).getByText(texto).closest('.absolute') as HTMLElement
    expect(subpanel('salesSummary.controls.metrics.longDescription')).not.toHaveAttribute('inert')
    expect(subpanel('salesSummary.controls.filterBy.longDescription')).toHaveAttribute('inert')
    expect(subpanel('salesSummary.controls.reportType.longDescription')).toHaveAttribute('inert')
  })

  it('🔴 nota de D16 (d) · con sólo «Artículos» elegido, su renglón sale (no depende de «Ventas brutas»)', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['items'] }))
    pintar()
    expect(await screen.findByText('salesSummary.rows.items')).toBeInTheDocument()
  })

  it('🔴 D7.9 / D16.7 · las secciones y las ayudas se abren con teclado: son botones', async () => {
    pintar()
    await tarjetaDelTotal()
    const seccion = screen.getByRole('button', { name: /salesSummary\.sections\.summary/ })
    expect(seccion).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'salesSummary.rows.tips' })).toBeInTheDocument()
  })

  it('🔴 D16.3 · con el estado de cuenta en pantalla, la ayuda de «Neto cobrado» dice por qué no da lo mismo que «Te queda»', async () => {
    pintar()
    expect(await screen.findByText('salesSummary.tooltips.totalCollectedVsStatement')).toBeInTheDocument()
  })

  it('🔴 Codex r1 #3 · medio centavo se pinta «$0.00» (una comisión de 4 decimales o un residuo de ventas netas)', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, platformFees: 0.004, netSales: -0.004 } })
    pintar()
    await screen.findByText('salesSummary.rows.platformFees')
    expect(montoDe('salesSummary.rows.platformFees')).toBe('$0.00')
    expect(montoDe('salesSummary.rows.netSales')).toBe('$0.00')
  })

  it('🔴 Codex r1 #4 · una comisión revertida lleva el punto de «suma», y «Ganancia neta» dice que también salen las propinas', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, platformFees: -3 } })
    pintar()
    const fila = (await screen.findByText('salesSummary.rows.platformFees')).closest('.justify-between') as HTMLElement
    expect(fila.querySelector('.bg-green-500')).not.toBeNull()
    expect(screen.getByText('salesSummary.netProfitCaption')).toBeInTheDocument()
  })

  it('🔴 Codex r2 #4 · la línea de «Ganancia neta» también sale en la vista de movimientos (allí también salen las propinas)', async () => {
    h.response = respuesta({
      filtered: true,
      summary: { ...SUMMARY, grossSales: null, items: null, serviceCosts: null, discounts: null, netSales: null, deferredSales: null, taxes: null },
    })
    pintar()
    expect(await screen.findByText('salesSummary.netProfitCaption')).toBeInTheDocument()
  })

  it('🔴 Codex r1 #5 · «Métodos de pago» cuenta movimientos (cobros y devoluciones), no «cobros»', async () => {
    h.access = false
    pintar()
    expect(await screen.findByText('18 salesSummary.movementsLabel')).toBeInTheDocument()
  })

  it('🔴 Codex r3 C · «Impuestos incluidos» va al ras (no como parte de «Ventas netas», que puede quedar por debajo)', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, netSales: 0, taxes: 16 } })
    pintar()
    const fila = (await screen.findByText('salesSummary.rows.taxes')).closest('.justify-between') as HTMLElement
    expect(fila).toHaveClass('px-4')
  })

  it('🔴 Codex r3 E · la leyenda de la barra dice el importe de cada método (el tooltip sólo abre con el mouse)', async () => {
    h.response = respuesta({ salesByPaymentMethod: [{ method: 'CASH', amount: 600, count: 3, percentage: 60 }, { method: 'CREDIT_CARD', amount: 400, count: 2, percentage: 40 }] })
    pintar()
    const tarjeta = await tarjetaDelTotal()
    expect(within(tarjeta).getAllByText('$600.00').length).toBeGreaterThan(0)
  })

  it('🔴 full-testing FAIL 1 · lo de la barra lleva su título (no es el desglose de «Neto cobrado») y su ayuda', async () => {
    h.response = respuesta({ salesByPaymentMethod: [{ method: 'CASH', amount: 600, count: 3, percentage: 60 }, { method: 'CREDIT_CARD', amount: 400, count: 2, percentage: 40 }] })
    pintar()
    const tarjeta = await tarjetaDelTotal()
    // Re-revisión del carril F: con su propio total, para que no se lea como el desglose de «Neto cobrado».
    const titulo = within(tarjeta).getByRole('button', { name: 'salesSummary.paymentSplit.titleWithTotal(amount=$1,000.00)' })
    expect(within(tarjeta).getByText('salesSummary.paymentSplit.tooltip')).toBeInTheDocument()
    // El título va antes de la leyenda con los importes.
    expect(antes(titulo, within(tarjeta).getAllByText('$600.00')[0])).toBe(true)
  })

  it('🔴 W6 · el botón «‹» de cada subpanel de Controles tiene nombre', async () => {
    pintar()
    await tarjetaDelTotal()
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.metrics\.label/ }))
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getAllByRole('button', { name: 'salesSummary.controls.back', hidden: true })).toHaveLength(5)
  })

  it('🔴 nota del full-testing · «Liquidación» no se repite cuando débito y crédito tardan distinto', async () => {
    h.access = false
    h.settlement = [
      { cardType: 'DEBIT', settlementDays: 1 },
      { cardType: 'CREDIT', settlementDays: 2 },
    ]
    h.response = respuesta({ byPaymentMethodDetailed: [{ bucket: 'CARD', amount: 300, count: 3, percentage: 100, tips: 0, refunds: 0, platformFees: 9 }] })
    pintar()
    const etiqueta = await screen.findByText(/salesSummary\.settlement\.label: .*debit/i)
    expect(etiqueta.textContent?.match(/salesSummary\.settlement\.label/g)).toHaveLength(1)
  })

  it('🔴 Codex r2 #1 · el número grande tampoco pinta «−$0.00» con medio centavo', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, totalCollected: -0.004 } })
    pintar()
    const tarjeta = await tarjetaDelTotal()
    expect(within(tarjeta).getByText('$0.00')).toBeInTheDocument()
  })

  it('🔴 Codex r2 #6 · el detalle por tipo de tarjeta de «Métodos de pago» se abre con teclado (un botón con su estado)', async () => {
    h.access = false
    h.response = respuesta({
      byPaymentMethodDetailed: [
        { bucket: 'CARD', amount: 300, count: 3, percentage: 100, tips: 0, refunds: 0, platformFees: 9,
          subBuckets: [{ type: 'CREDIT', amount: 200, count: 2, percentage: 66.7, platformFees: 6 }, { type: 'DEBIT', amount: 100, count: 1, percentage: 33.3, platformFees: 3 }] },
      ],
    })
    pintar()
    const boton = await screen.findByRole('button', { name: 'salesSummary.paymentTypes.card' })
    expect(boton).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(boton)
    expect(boton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('salesSummary.controls.filterBy.cardType.options.credit')).toBeInTheDocument()
  })

  it('🔴 Codex r1 #8 · con el QR anterior sin leer (cifras incompletas), no dice «No hubo ventas»', async () => {
    h.response = respuesta({
      summary: { ...CEROS, grossSales: 0, items: 0, netSales: 0, taxes: 0, tips: 0, totalCollected: 0, netProfit: 0, transactionCount: 0 },
      byPaymentMethodDetailed: [],
      legacyUnavailable: true,
    })
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByText('salesSummary.empty')).not.toBeInTheDocument()
  })

  it('🔴 Codex r1 #7 · al entrar a un subpanel el foco pasa a él, y al cerrar regresa a la píldora que lo abrió', async () => {
    pintar()
    await tarjetaDelTotal()
    const pildora = screen.getByRole('button', { name: /salesSummary\.controls\.filterBy\.label/ })
    pildora.focus()
    fireEvent.click(pildora)
    const panel = await screen.findByRole('dialog')
    const principal = within(panel).getByText('salesSummary.controls.title').closest('.absolute') as HTMLElement
    fireEvent.click(within(principal).getByText('salesSummary.controls.metrics.label'))
    const metricas = within(panel).getByText('salesSummary.controls.metrics.longDescription').closest('.absolute') as HTMLElement
    await waitFor(() => expect(metricas.contains(document.activeElement)).toBe(true))
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.activeElement).toBe(pildora)
  })

  it('🔴 D16.2 · con un filtro de pago, «Cobrado» abre la cuenta y cierra con «Neto cobrado»; las propinas son informativas', async () => {
    h.response = respuesta({
      filtered: true,
      summary: {
        ...SUMMARY, grossSales: null, items: null, serviceCosts: null, discounts: null, netSales: null, deferredSales: null, taxes: null,
        chargedAmount: 160, refunds: 33, tips: 7, platformFees: 0, tenderCommissions: 0, totalCollected: 127,
      },
    })
    pintar()
    const cobrado = await screen.findByText('salesSummary.rows.chargedAmount')
    expect(montoDe('salesSummary.rows.chargedAmount')).toBe('$160.00')
    expect(antes(cobrado, screen.getByText('salesSummary.rows.refunds'))).toBe(true)
    expect(antes(cobrado, screen.getByText('salesSummary.rows.totalCollected'))).toBe(true)
    const propinas = screen.getByText('salesSummary.rows.tips').closest('.justify-between') as HTMLElement
    expect(propinas.querySelector('.bg-blue-500')).not.toBeNull()
    expect(screen.getByText('salesSummary.tooltips.tipsMovements')).toBeInTheDocument()
  })

  it('🔴 D16.2 (Codex r5 #4) · con «Cobrado», lo que resta sale aunque no esté en «Métricas» (si no, la cuenta no cierra)', async () => {
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['totalCollected'] }))
    h.response = respuesta({
      filtered: true,
      summary: {
        ...SUMMARY, grossSales: null, items: null, serviceCosts: null, discounts: null, netSales: null, deferredSales: null, taxes: null,
        chargedAmount: 100, refunds: 20, tips: 0, platformFees: 3, tenderCommissions: 0, totalCollected: 77,
      },
    })
    pintar()
    await screen.findByText('salesSummary.rows.chargedAmount')
    expect(montoDe('salesSummary.rows.refunds')).toBe('-$20.00')
    expect(montoDe('salesSummary.rows.platformFees')).toBe('-$3.00')
  })

  it('control · un SERVIDOR sin `chargedAmount` no pinta «Cobrado» y las propinas siguen sumando', async () => {
    h.response = respuesta({
      filtered: true,
      summary: { ...SUMMARY, grossSales: null, items: null, serviceCosts: null, discounts: null, netSales: null, deferredSales: null, taxes: null },
    })
    pintar()
    await screen.findByText('salesSummary.rows.tips')
    expect(screen.queryByText('salesSummary.rows.chargedAmount')).not.toBeInTheDocument()
    const propinas = screen.getByText('salesSummary.rows.tips').closest('.justify-between') as HTMLElement
    expect(propinas.querySelector('.bg-green-500')).not.toBeNull()
  })

  it('🔴 D16.2 · con un filtro de pago, «Métodos de pago» ya no repite «Quita el filtro…» en una tarjeta vacía', async () => {
    h.response = respuesta({
      filtered: true,
      summary: { ...SUMMARY, grossSales: null, items: null, serviceCosts: null, discounts: null, netSales: null, deferredSales: null, taxes: null },
    })
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ selectedMetrics: ['tips', 'totalCollected'] }))
    pintar()
    await tarjetaDelTotal()
    // Sin filtro aplicado en esta prueba (ya no se restaura): se aplica desde el panel.
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.filterBy\.label/ }))
    const panel = await screen.findByRole('dialog')
    const filtrarPor = within(panel).getByText('salesSummary.controls.filterBy.longDescription').closest('.absolute') as HTMLElement
    fireEvent.click(within(filtrarPor).getByText('salesSummary.controls.filterBy.paymentMethod.options.cash'))
    fireEvent.click(within(filtrarPor).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true }))
    await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]?.paymentMethod).toBe('CASH'))
    expect(await screen.findAllByText('salesSummary.controls.filterBy.filteredMessage')).toHaveLength(1)
    expect(screen.queryByText('salesSummary.sections.paymentMethods')).not.toBeInTheDocument()
  })
})

describe('SalesSummary · comparar con otro periodo (carril F2, hz:fefa11b6:D7)', () => {
  // Un reloj fijo: las fechas de 2026 se escriben sin año sólo mientras «hoy» es de 2026.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-23T20:00:00.000Z'))
  })
  afterEach(() => vi.useRealTimers())
  // hz:117e7d39:D6: con la marca, el SERVIDOR contesta días de negocio (de las 4:00 = 10:00Z a las 3:59:59.999 del día siguiente).
  const SEMANA = { startDate: '2026-11-16T10:00:00.000Z', endDate: '2026-11-23T09:59:59.999Z' }
  const ANTERIOR = { startDate: '2026-11-09T10:00:00.000Z', endDate: '2026-11-16T09:59:59.999Z' }
  const conComparacion = (comparison: Record<string, unknown>, summary: Partial<SalesSummaryResponse['summary']> = {}) => (f: Record<string, unknown>) =>
    respuesta({
      summary: { ...CON_TARJETAS, ...summary },
      ...(f.compareTo ? { comparison: { compareTo: f.compareTo, ...comparison } as SalesSummaryResponse['comparison'] } : {}),
    })
  const ok = (summary: Partial<SalesSummaryResponse['summary']>, changes: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    status: 'ok',
    asOf: '2026-11-23T20:00:00.000Z',
    baseRange: SEMANA,
    dateRange: ANTERIOR,
    untilSameTime: false,
    matchedWeekday: false,
    summary: { ...SUMMARY, ...summary },
    changes,
    ...extra,
  })
  const elegir = async (opcion: string) => {
    fireEvent.click(await screen.findByRole('button', { name: `salesSummary.compare.options.${opcion}` }))
  }

  it('por default no compara (Nada) y la petición no lleva compareTo', async () => {
    pintar()
    await tarjetaDelTotal()
    expect(h.pedidos.every(p => p.compareTo === undefined)).toBe(true)
    expect(screen.getAllByText('salesSummary.compare.options.none').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('sales-summary-compare-windows')).not.toBeInTheDocument()
  })

  it('🔴 «Periodo anterior»: una sola petición con compareTo; fechas exactas de cada lado y el «antes» de cada renglón con su cambio', async () => {
    h.response = conComparacion(
      ok(
        { grossSales: 8000, refunds: 100, taxes: 1000, totalCollected: 10000 },
        {
          grossSales: { difference: 2000, percent: 25, isNew: false },
          refunds: { difference: 200, percent: 200, isNew: false },
          taxes: { difference: 379.31, percent: 37.9, isNew: false },
          totalCollected: { difference: 500, percent: 5, isNew: false },
        },
      ),
      { grossSales: 10000, refunds: 300 },
    )
    pintar()
    await tarjetaDelTotal()
    const antesDeElegir = h.pedidos.length
    await elegir('previous_period')
    await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]?.compareTo).toBe('previous_period'))
    // Las fechas de cada lado van junto al número grande, fuera del Resumen que se pliega.
    const grande = await screen.findByTestId('sales-summary-compare-headline')
    const ventanas = within(grande).getByTestId('sales-summary-compare-windows')
    expect(ventanas.textContent).toContain('salesSummary.compare.thisPeriod: lun 16 nov – dom 22 nov')
    expect(ventanas.textContent).toContain('salesSummary.compare.compared: lun 9 nov – dom 15 nov')
    // El número grande dice siempre cuánto fue el otro periodo, y su cambio (verde: más neto cobrado).
    expect(grande.textContent).toContain('salesSummary.compare.headline(amount=$10,000.00)')
    expect(within(grande).getByText(/\$500\.00 · 5 %/).closest('[data-tono]')?.getAttribute('data-tono')).toBe('mejora')
    // Más ventas = verde; más devoluciones = rojo (y el «antes» de lo que resta, en negativo como su renglón); impuestos = gris.
    const comparados = screen.getAllByTestId('comparado')
    const deVentas = comparados.find(c => c.textContent?.includes('$8,000.00'))!
    expect(deVentas.querySelector('[data-tono]')?.getAttribute('data-tono')).toBe('mejora')
    const deDevoluciones = comparados.find(c => c.textContent?.includes('-$100.00'))!
    expect(deDevoluciones.querySelector('[data-tono]')?.getAttribute('data-tono')).toBe('empeora')
    const deImpuestos = comparados.find(c => c.textContent?.includes('$1,000.00') && c.textContent?.includes('37.9 %'))!
    expect(deImpuestos.querySelector('[data-tono]')?.getAttribute('data-tono')).toBe('neutro')
    // Elegir la opción hace UNA sola petición, que ya trae la comparación (no una aparte para el otro periodo).
    expect(h.pedidos.slice(antesDeElegir)).toHaveLength(1)
    expect(h.pedidos.filter(p => p.compareTo)).toHaveLength(1)
  })

  it('🔴 antes en $0: «nuevo», sin un % infinito; los dos iguales: «sin cambio»', async () => {
    h.response = conComparacion(
      ok({ grossSales: 0, totalCollected: 10500 }, {
        grossSales: { difference: 10000, percent: null, isNew: true },
        totalCollected: { difference: 0, percent: 0, isNew: false },
      }),
    )
    pintar()
    await tarjetaDelTotal()
    await elegir('previous_year')
    expect(await screen.findByText(/\$10,000\.00 · salesSummary\.compare\.new/)).toBeInTheDocument()
    expect(within(screen.getByTestId('sales-summary-compare-headline')).getByText('salesSummary.compare.noChange')).toBeInTheDocument()
  })

  it('🔴 sin Pro (el plan bajó): el reporte sale y se dice por qué no se compara', async () => {
    h.response = conComparacion({ status: 'plan', message: 'Comparar con otro periodo requiere el plan Pro.' })
    pintar()
    await tarjetaDelTotal()
    await elegir('previous_period')
    expect(await screen.findByText('Comparar con otro periodo requiere el plan Pro.')).toBeInTheDocument()
    expect(screen.queryByTestId('sales-summary-compare-windows')).not.toBeInTheDocument()
    expect(screen.queryAllByTestId('comparado')).toHaveLength(0)
  })

  it('🔴 un SERVIDOR viejo que ignora compareTo: no pinta ningún «antes» y dice que no se pudo comparar', async () => {
    h.response = respuesta()
    pintar()
    await tarjetaDelTotal()
    await elegir('previous_period')
    expect(await screen.findByText('salesSummary.compare.unavailable')).toBeInTheDocument()
    expect(screen.queryAllByTestId('comparado')).toHaveLength(0)
  })

  it('🔴 el negocio del QR anterior: se ve lo de antes, sin cambio calculado, y la línea que lo explica', async () => {
    h.response = conComparacion(ok({ grossSales: 8000 }, { grossSales: null, totalCollected: null }, { excludesLegacyQr: true }))
    pintar()
    await tarjetaDelTotal()
    await elegir('previous_period')
    expect(await screen.findByTestId('sales-summary-compare-legacy')).toHaveTextContent('salesSummary.compare.excludesLegacyQr')
    expect(screen.getAllByTestId('comparado').some(c => c.textContent?.includes('$8,000.00'))).toBe(true)
    expect(document.querySelectorAll('[data-tono]')).toHaveLength(0)
  })

  it('a la mitad: dice que los dos lados van hasta la misma hora (y el borde de la mesa abierta)', async () => {
    h.response = conComparacion(
      ok({}, {}, {
        untilSameTime: true,
        baseRange: { startDate: '2026-11-23T10:00:00.000Z', endDate: '2026-11-23T20:00:00.000Z' },
        dateRange: { startDate: '2026-11-22T10:00:00.000Z', endDate: '2026-11-22T20:00:00.000Z' },
      }),
    )
    pintar()
    await tarjetaDelTotal()
    await elegir('previous_period')
    const ventanas = await screen.findByTestId('sales-summary-compare-windows')
    expect(ventanas.textContent).toContain('salesSummary.compare.untilSameTimeNote')
    // Con horas: no son días completos.
    expect(ventanas.textContent).toMatch(/lun 23 nov, .+ – .+/)
  })

  it('🔴 un renglón que sale «si hay» sale si el otro periodo lo tuvo (comisiones de terceros: $0 hoy, $30 antes)', async () => {
    h.response = conComparacion(ok({ tenderCommissions: 30 }, { tenderCommissions: { difference: -30, percent: -100, isNew: false } }))
    pintar()
    await tarjetaDelTotal()
    expect(screen.queryByText('salesSummary.rows.tenderCommissions')).not.toBeInTheDocument()
    await elegir('previous_period')
    expect(await screen.findByText('salesSummary.rows.tenderCommissions')).toBeInTheDocument()
  })

  it.each([
    ['con importe', { workOrderPayments: 500 }, '$500.00'],
    ['cobrados y reembolsados ($0 neto)', { workOrderPayments: 0, workOrderPaymentsRefunded: 500 }, '$0.00'],
  ])('🔴 abonos de encargos %s y «Ya lo habías recibido»: salen si el otro periodo los tuvo, con lo de antes debajo (hz:57ef22f9)', async (_, abonos, deAntes) => {
    h.response = conComparacion(
      ok({ ...abonos, workOrderPaymentsCount: 1, workOrderPaymentsApplied: 200, reservationPrepaymentsApplied: 80 }, {}),
      { workOrderPayments: 0, workOrderPaymentsCount: 0, workOrderPaymentsRefunded: 0, workOrderPaymentsApplied: 0, reservationPrepaymentsApplied: 0 },
    )
    pintar()
    await tarjetaDelTotal()
    for (const k of ['workOrderPayments', 'alreadyReceived']) expect(screen.queryByText(`salesSummary.rows.${k}`)).not.toBeInTheDocument()
    expect(screen.getByText('salesSummary.netProfitCaption')).toBeInTheDocument()
    await elegir('previous_period')
    const antesEn = (k: string) =>
      within(screen.getByText(`salesSummary.rows.${k}`).closest('.justify-between') as HTMLElement).getByTestId('comparado').textContent
    await screen.findByText('salesSummary.rows.workOrderPayments')
    expect(antesEn('workOrderPayments')).toContain(deAntes)
    // La suma de los dos campos, en negativo como su renglón.
    expect(antesEn('alreadyReceived')).toContain('-$280.00')
    expect(montoDe('salesSummary.rows.alreadyReceived')).toBe('$0.00')
    // Los textos siguen al renglón, también cuando sale sólo por el otro periodo.
    expect(screen.getByText('salesSummary.netProfitCaptionWithReceived')).toBeInTheDocument()
  })

  it('🔴 la nota de «Ventas por canal» habla de ESTE periodo, que es el que enseña: no sale por lo que recibió el otro (hz:57ef22f9)', async () => {
    const canal = { key: 'COUNTER', ...SUMMARY, tenderCommissions: 0, orderCount: 1, refundCount: 0 } as const
    const comparada = conComparacion(ok({ workOrderPaymentsApplied: 200 }, {}))
    h.response = (f: Record<string, unknown>) => ({ ...comparada(f), byChannel: [canal], byOrderType: [] })
    pintar()
    await tarjetaDelTotal()
    await elegir('previous_period')
    await screen.findByText('salesSummary.rows.alreadyReceived')
    expect(screen.queryByText('salesSummary.alreadyReceivedNote')).not.toBeInTheDocument()
  })

  it('🔴 plan Gratis: la píldora va con candado, sin menú, y la petición nunca lleva compareTo', async () => {
    h.access = false
    pintar()
    await tarjetaDelTotal()
    expect(screen.getByTestId('sales-summary-compare-locked')).toBeDisabled()
    expect(screen.queryByTestId('menu-comparar')).not.toBeInTheDocument()
    expect(screen.getByText(/salesSummary\.basic\.upsell\.compare/)).toBeInTheDocument()
    expect(h.pedidos.every(p => p.compareTo === undefined)).toBe(true)
  })
})

describe('SalesSummary · redondeo de efectivo (27-nov)', () => {
  it('🔴 un día con una venta 39.92/+0.08: las ventas no cambian y «Redondeo de efectivo» sale aparte, debajo de «Ganancia neta»', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, cashRounding: 0.08 } })
    pintar()
    const fila = await screen.findByText('salesSummary.rows.cashRounding')
    expect(montoDe('salesSummary.rows.cashRounding')).toBe('$0.08')
    expect(montoDe('salesSummary.rows.totalCollected')).toBe('$10,500.00')
    expect(antes(screen.getByText('salesSummary.rows.netProfit'), fila)).toBe(true)
    expect(screen.getByText('salesSummary.tooltips.cashRounding')).toBeInTheDocument()
  })

  it('con el filtro de efectivo también sale (el SERVIDOR lo filtra igual que los pagos)', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, cashRounding: -0.42 }, filtered: true })
    pintar()
    await screen.findByText('salesSummary.rows.cashRounding')
    expect(montoDe('salesSummary.rows.cashRounding')).toBe('-$0.42')
  })

  it('control · en 0 o sin el campo (servidor viejo) no sale', async () => {
    h.response = respuesta({ summary: { ...SUMMARY, cashRounding: 0 } })
    pintar()
    await screen.findByText('salesSummary.rows.netSales')
    expect(screen.queryByText('salesSummary.rows.cashRounding')).not.toBeInTheDocument()
  })
})

describe('SalesSummary · renglón «Cancelaciones» (hz:e9a77248:A)', () => {
  /** Sin tarjetas de regalo, paquetes, depósitos, redondeo ni cuentas abiertas: nada «aparte». */
  const SIN_APARTE = { ...SUMMARY, giftCardLoads: 0, giftCardLoadsCount: 0, paidWithGiftCardBalance: 0 }
  const abrirPanelDeControles = async () => {
    await tarjetaDelTotal()
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.metrics\.label/ }))
    return screen.findByRole('dialog')
  }

  it('sale en «Aparte» aunque no haya otro renglón aparte, con el rango EFECTIVO que se le pidió al SERVIDOR', async () => {
    h.response = respuesta({ summary: SIN_APARTE })
    pintar()
    const renglon = await screen.findByTestId('cancelaciones')
    // Ningún otro renglón aparte, pero el título «Aparte» sí: el renglón de Cancelaciones va debajo de él.
    expect(screen.queryByText('salesSummary.rows.deferredSales')).not.toBeInTheDocument()
    expect(antes(screen.getByText('salesSummary.apart'), renglon)).toBe(true)
    const pedido = h.pedidos[h.pedidos.length - 1]
    expect(h.cancelaciones).toEqual({ venueId: 'v1', fullBasePath: '/venues/x', startDate: pedido.startDate, endDate: pedido.endDate })
    expect(antes(screen.getByText('salesSummary.rows.netProfit'), renglon)).toBe(true)
  })

  it('con otros renglones aparte, va después de ellos y debajo del mismo título', async () => {
    pintar()
    const renglon = await screen.findByTestId('cancelaciones')
    expect(antes(screen.getByText('salesSummary.rows.giftCardLoads'), renglon)).toBe(true)
    expect(screen.getAllByText('salesSummary.apart')).toHaveLength(1)
  })

  it('plan Gratis: lleva el rango de hoy que de verdad se pidió, no el guardado', async () => {
    h.access = false
    pintar()
    await screen.findByTestId('cancelaciones')
    const pedido = h.pedidos[h.pedidos.length - 1]
    expect(h.cancelaciones).toMatchObject({ startDate: pedido.startDate, endDate: pedido.endDate })
  })

  it('en la vista de movimientos (`filtered: true`) no sale, ni deja un «Aparte» vacío', async () => {
    h.response = respuesta({ summary: SIN_APARTE, filtered: true })
    pintar()
    await screen.findByText('salesSummary.rows.totalCollected')
    expect(screen.queryByTestId('cancelaciones')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.apart')).not.toBeInTheDocument()
    expect(h.cancelaciones).toBeNull()
  })

  it('sin `orders:read` no sale (no hay a dónde llevar), ni deja un «Aparte» vacío', async () => {
    h.puedeVerPedidos = false
    h.response = respuesta({ summary: SIN_APARTE })
    pintar()
    await screen.findByText('salesSummary.rows.totalCollected')
    expect(screen.queryByTestId('cancelaciones')).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.apart')).not.toBeInTheDocument()
  })

  it('con un filtro de método aplicado desde el panel, deja de salir', async () => {
    h.response = respuesta({ summary: SIN_APARTE })
    pintar()
    await screen.findByTestId('cancelaciones')
    fireEvent.click(screen.getByRole('button', { name: /salesSummary\.controls\.filterBy\.label/ }))
    const panel = await screen.findByRole('dialog')
    const filtrarPor = within(panel).getByText('salesSummary.controls.filterBy.longDescription').closest('.absolute') as HTMLElement
    fireEvent.click(within(filtrarPor).getByText('salesSummary.controls.filterBy.paymentMethod.options.cash'))
    fireEvent.click(within(filtrarPor).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true }))
    await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]?.paymentMethod).toBe('CASH'))
    await waitFor(() => expect(screen.queryByTestId('cancelaciones')).not.toBeInTheDocument())
  })

  it('con un comercio elegido, aunque el SERVIDOR no marque `filtered`, deja de salir', async () => {
    h.merchants = [{ id: 'm1', displayName: 'Comercio Uno', provider: { name: 'Blumon' } }]
    h.response = respuesta({ summary: SIN_APARTE })
    pintar()
    await screen.findByTestId('cancelaciones')
    const panel = await abrirPanelDeControles()
    const comercio = panel.querySelector('[data-panel="merchant"]') as HTMLElement
    fireEvent.click(within(comercio).getByText('Comercio Uno'))
    fireEvent.click(within(comercio).getByRole('button', { name: 'salesSummary.controls.apply', hidden: true }))
    await waitFor(() => expect(h.pedidos[h.pedidos.length - 1]).toMatchObject({ merchantAccountId: 'm1' }))
    await waitFor(() => expect(screen.queryByTestId('cancelaciones')).not.toBeInTheDocument())
  })
})

describe('Resumen de ventas · día de negocio (hz:117e7d39:D6)', () => {
  const ALA_1_30 = new Date('2026-12-06T07:30:00.000Z') // 1:30 del 6-dic en la Ciudad de México

  it('Pro: «Últimos 7 días» son 7 días de negocio, de las 4:00 a las 3:59:59.999 (a la 1:30 el último es el 5)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(ALA_1_30)
      pintar()
      await tarjetaDelTotal()
      expect(h.pedidos[0]).toMatchObject({ startDate: '2026-11-29T10:00:00.000Z', endDate: '2026-12-06T09:59:59.999Z' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('Gratis: «Hoy» a la 1:30 es el día de negocio del 5 (5-dic 4:00 → 6-dic 3:59:59.999)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(ALA_1_30)
      h.access = false
      pintar()
      await tarjetaDelTotal()
      expect(h.pedidos[0]).toMatchObject({ startDate: '2026-12-05T10:00:00.000Z', endDate: '2026-12-06T09:59:59.999Z' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('el selector corta a las 4:00 y la leyenda lo dice junto a él', async () => {
    pintar()
    await tarjetaDelTotal()
    expect(h.horaDelSelector).toBe(4)
    expect(screen.getByText('dateRange.leyendaDelCorte')).toBeInTheDocument()
  })
})
