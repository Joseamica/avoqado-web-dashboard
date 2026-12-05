import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TooltipProvider } from '@/components/ui/tooltip'
import { useBusinessSummary } from '@/hooks/useAccounting'
import type { BusinessSummaryResponse } from '@/services/reports/accounting.service'
import BusinessSummary from './BusinessSummary'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => (opts ? `${key} ${Object.values(opts).join(' ')}` : key),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/useAccounting', () => ({ useBusinessSummary: vi.fn() }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/components/AvisoDeCarga', () => ({ AvisoDeCarga: () => null }))

const resumen = (
  cogsCents: number,
  ventas: { salesCount: number; refundCount: number },
  netRevenueCents = 10000,
): BusinessSummaryResponse => ({
  venueId: 'v1',
  venueName: 'Sucursal de prueba',
  currency: 'MXN',
  timezone: 'America/Mexico_City',
  period: { from: '2026-12-01', to: '2026-12-31' },
  taxRateAssumed: 0.16,
  revenue: { netRevenueCents, ivaCents: 0 } as BusinessSummaryResponse['revenue'],
  invoicing: {
    stampedCount: 0,
    stampedTotalCents: 0,
    nominativeCount: 0,
    globalCount: 0,
    invoicedApproxCents: 0,
    uninvoicedApproxCents: 0,
    invoicedPct: 0,
  },
  collection: { cashCents: 0, electronicCents: 0, cashPct: 0 },
  costs: { processingFeesCents: 0 },
  result: { netAfterFeesCents: netRevenueCents, cogsCents, grossProfitCents: netRevenueCents - cogsCents },
  tips: { totalCents: 0 },
  reconciliation: { statements: 0, lineCount: 0, matchedCount: 0 },
  metrics: { ...ventas, averageTicketCents: 0 },
})

const conDatos = (data: BusinessSummaryResponse) =>
  vi.mocked(useBusinessSummary).mockReturnValue({
    data,
    error: null,
    isError: false,
    isFetching: false,
    isPaused: false,
    refetch: vi.fn(),
  } as never)

const pantalla = () =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <BusinessSummary />
      </TooltipProvider>
    </MemoryRouter>,
  )

// Lo que regresa al inventario por un reembolso con «Reabastecer» se resta en el mes en que regresa (hz:fadcb147:D30): un mes con
// más regresos que ventas lee un costo de ventas NEGATIVO, y el DUEÑO tiene que verlo, no una pantalla sin la tarjeta.
describe('BusinessSummary · costo de ventas negativo (hz:fadcb147:D30)', () => {
  beforeEach(() => {
    vi.mocked(useBusinessSummary).mockReset()
  })

  it('🔴 costo negativo: se ven el costo y la utilidad bruta, con la nota de lo que regresó', () => {
    conDatos(resumen(-4000, { salesCount: 0, refundCount: 1 }, -5000))
    pantalla()
    expect(screen.getByText('businessSummary.cogs')).toBeInTheDocument()
    expect(screen.getByText('businessSummary.grossProfit')).toBeInTheDocument()
    expect(screen.getByText('businessSummary.cogsReturned')).toBeInTheDocument()
  })

  it('🔴 sin ventas ni reembolsos en el mes, pero con mercancía que regresó: no dice «Sin ventas», enseña el costo', () => {
    conDatos(resumen(-4000, { salesCount: 0, refundCount: 0 }, 0))
    pantalla()
    expect(screen.queryByText('businessSummary.zeroTitle')).not.toBeInTheDocument()
    expect(screen.getByText('businessSummary.cogs')).toBeInTheDocument()
  })

  it('control · costo positivo: las dos tarjetas, sin la nota', () => {
    conDatos(resumen(4000, { salesCount: 2, refundCount: 0 }))
    pantalla()
    expect(screen.getByText('businessSummary.cogs')).toBeInTheDocument()
    expect(screen.getByText('businessSummary.grossProfit')).toBeInTheDocument()
    expect(screen.queryByText('businessSummary.cogsReturned')).not.toBeInTheDocument()
  })

  it('control · costo en 0 (sin inventario): no se pintan las tarjetas de costo', () => {
    conDatos(resumen(0, { salesCount: 2, refundCount: 0 }))
    pantalla()
    expect(screen.queryByText('businessSummary.cogs')).not.toBeInTheDocument()
    expect(screen.queryByText('businessSummary.grossProfit')).not.toBeInTheDocument()
  })

  it('control · sin ventas, sin reembolsos y sin costo: «Sin ventas en el periodo»', () => {
    conDatos(resumen(0, { salesCount: 0, refundCount: 0 }, 0))
    pantalla()
    expect(screen.getByText('businessSummary.zeroTitle')).toBeInTheDocument()
  })
})
