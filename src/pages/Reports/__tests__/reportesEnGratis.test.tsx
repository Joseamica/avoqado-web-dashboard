// Plan Gratis (hz:0a8a6dbd:D4): un reporte que viene en Pro lo dice, en vez de «No tienes permiso»; y el que sí contesta el día de hoy lo enseña.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentMethods from '../PaymentMethods'
import Refunds from '../Refunds'
import SalesByCategory from '../SalesByCategory'
import SalesSummary from '../SalesSummary'

const h = vi.hoisted(() => ({ access: false, cargando: false, pedidos: [] as Array<{ url: string; params: Record<string, string> }> }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: unknown) => (o && typeof o === 'object' && 'plan' in o ? `${k}(${(o as { plan: string }).plan})` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: h.access || h.cargando, isLoading: h.cargando }),
}))
vi.mock('@/hooks/usePlanQueTrae', () => ({ usePlanQueTrae: () => () => ({ plan: 'Pro', planes: 'Pro y Premium' }) }))
// El candado real pinta sus hijos borrosos: aquí se marca qué queda dentro y qué fuera.
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ feature, children }: { feature: string; children: ReactNode }) =>
    h.access || h.cargando ? (
      <>{children}</>
    ) : (
      <div data-testid="candado" data-feature={feature}>
        {children}
      </div>
    ),
}))
vi.mock('../components/ExchangesToReviewSection', () => ({ ExchangesToReviewSection: () => <div data-testid="cambios" /> }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => <div data-testid="fechas" /> }))
// El SERVIDOR de verdad: fuera de «hoy», o en un reporte de Pro, contesta 403.
vi.mock('@/api', () => ({
  default: {
    get: (url: string, { params }: { params: Record<string, string> }) => {
      h.pedidos.push({ url, params })
      return Promise.reject(Object.assign(new Error('403'), { response: { status: 403 } }))
    },
  },
}))

function abrir(Pantalla: ComponentType) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const arbol = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Pantalla />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(arbol())
  return { rerender: () => rerender(arbol()) }
}
const horas = ({ params }: { params: Record<string, string> }) =>
  Math.round((new Date(params.endDate).getTime() - new Date(params.startDate).getTime()) / 3_600_000)

beforeEach(() => {
  h.access = false
  h.cargando = false
  h.pedidos = []
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

describe('Plan Gratis en los reportes de Pro', () => {
  it.each([
    ['Reembolsos', Refunds],
    ['Ventas por categoría', SalesByCategory],
  ])('🔴 %s dice que viene en Pro: no pide nada al SERVIDOR ni culpa a los permisos', async (_, Pantalla) => {
    abrir(Pantalla)
    expect(screen.getByTestId('candado')).toHaveAttribute('data-feature', 'ADVANCED_REPORTS')
    await new Promise(r => setTimeout(r, 0))
    expect(h.pedidos).toEqual([])
    expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
  })

  it('«Cambios por revisar» no es de Pro: sigue fuera del candado', () => {
    abrir(Refunds)
    expect(screen.getByTestId('candado')).not.toContainElement(screen.getByTestId('cambios'))
  })

  it.each([
    ['Reembolsos', Refunds],
    ['Ventas por categoría', SalesByCategory],
  ])('con Pro, %s pide los últimos 7 días y sin candado', async (_, Pantalla) => {
    h.access = true
    abrir(Pantalla)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(horas(h.pedidos[0])).toBe(7 * 24)
    expect(screen.queryByTestId('candado')).toBeNull()
  })
})

// Internet lento: el reporte contesta 403 antes de que se sepa el plan. Ni entonces ni ya con el candado se culpa a los permisos.
describe('mientras llega el plan', () => {
  it.each([
    ['Resumen de ventas', SalesSummary],
    ['Formas de pago', PaymentMethods],
    ['Reembolsos', Refunds],
    ['Ventas por categoría', SalesByCategory],
  ])('🔴 %s sigue cargando: no dice «No tienes permiso»', async (_, Pantalla) => {
    h.cargando = true
    const { rerender } = abrir(Pantalla)
    await waitFor(() => expect(h.pedidos.length).toBeGreaterThan(0))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
    if (Pantalla !== Refunds && Pantalla !== SalesByCategory) return
    h.cargando = false
    rerender()
    expect(screen.getByTestId('candado')).toBeInTheDocument()
    expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
  })

  it.each([
    ['Resumen de ventas', SalesSummary],
    ['Formas de pago', PaymentMethods],
    ['Reembolsos', Refunds],
    ['Ventas por categoría', SalesByCategory],
  ])('con el plan ya confirmado, un 403 de verdad en %s sí se dice', async (_, Pantalla) => {
    h.access = true
    abrir(Pantalla)
    expect(await screen.findByText('loadFailure.forbidden')).toBeInTheDocument()
  })
})

describe('Formas de pago', () => {
  it('🔴 Gratis: pide sólo el día de hoy, sin selector de fechas, y dice qué plan trae el histórico', async () => {
    abrir(PaymentMethods)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(horas(h.pedidos[0])).toBe(24)
    expect(screen.queryByTestId('fechas')).toBeNull()
    expect(screen.getByText('salesSummary.basic.today')).toBeInTheDocument()
    expect(screen.getByText(/salesSummary\.basic\.historyLocked\(Pro\)/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'salesSummary.basic.historyCta' })).toHaveAttribute(
      'href',
      '/venues/x/settings/billing/subscriptions',
    )
  })

  it('🔴 Gratis: pasado el corte (4:00), «Hoy» pide el día nuevo sin recargar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-30T09:59:30Z') }) // 3:59:30 a. m.
    abrir(PaymentMethods)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(h.pedidos[0].params.startDate).toBe('2026-12-29T10:00:00.000Z')
    await vi.advanceTimersByTimeAsync(61_000)
    await waitFor(() => expect(h.pedidos.at(-1)?.params.startDate).toBe('2026-12-30T10:00:00.000Z'))
  })

  it('con Pro: los últimos 7 días y su selector de fechas', async () => {
    h.access = true
    abrir(PaymentMethods)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(horas(h.pedidos[0])).toBe(7 * 24)
    expect(screen.getByTestId('fechas')).toBeInTheDocument()
    expect(screen.queryByText(/historyLocked/)).toBeNull()
  })
})
