// Plan Gratis (hz:0a8a6dbd:D4): un reporte que viene en Pro lo dice, en vez de «No tienes permiso»; y el que sí contesta el día de hoy lo enseña.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PaymentMethods from '../PaymentMethods'
import Refunds from '../Refunds'
import SalesByCategory from '../SalesByCategory'
import SalesByItem from '../SalesByItem'
import SalesSummary from '../SalesSummary'

type Plan = 'gratis' | 'pro' | 'llegando' | 'fallo' | 'marca blanca'
const h = vi.hoisted(() => ({
  plan: 'gratis' as Plan,
  contrata: true,
  negar: 'plan' as 'plan' | 'prueba vencida' | 'histórico' | 'permiso' | 'nada',
  pedidos: [] as Array<{ url: string; params: Record<string, string> }>,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: unknown) => (o && typeof o === 'object' && 'plan' in o ? `${k}(${(o as { plan: string }).plan})` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
// Lo que contesta el gancho de verdad en cada caso (`useVenueTier`): si no sabe el plan deja pasar, y la marca blanca no conoce ADVANCED_REPORTS.
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({
    hasAccess: h.plan !== 'gratis' && h.plan !== 'marca blanca',
    isLoading: h.plan === 'llegando',
    isResolved: h.plan !== 'llegando' && h.plan !== 'fallo',
    porMarcaBlanca: h.plan === 'marca blanca',
  }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => h.contrata }) }))
vi.mock('@/hooks/usePlanQueTrae', () => ({ usePlanQueTrae: () => () => ({ plan: 'Pro', planes: 'Pro y Premium' }) }))
// El candado real pinta sus hijos borrosos: aquí se marca qué queda dentro y qué fuera.
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({
    feature,
    cerrado,
    sinToque,
    children,
  }: {
    feature: string
    cerrado: boolean
    sinToque?: boolean
    children: ReactNode
  }) =>
    !cerrado || sinToque ? (
      <>{children}</>
    ) : (
      <div data-testid="candado" data-feature={feature}>
        {children}
      </div>
    ),
}))
vi.mock('../components/ExchangesToReviewSection', () => ({ ExchangesToReviewSection: () => <div data-testid="cambios" /> }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => <div data-testid="fechas" /> }))
// El SERVIDOR de verdad: lo que no viene en el plan lo niega con `subscriptionRequired`; lo que la persona no puede ver, sin él.
vi.mock('@/api', () => ({
  default: {
    get: (url: string, { params }: { params?: Record<string, string> } = {}) => {
      if (!params?.startDate) return new Promise(() => {}) // no es el reporte (el Resumen también lee las cuentas de cobro)
      h.pedidos.push({ url, params })
      const esHoy = new Date(params.endDate).getTime() - new Date(params.startDate).getTime() <= 24 * 3_600_000
      if (h.negar === 'nada' || (h.negar === 'histórico' && esHoy)) return new Promise(() => {})
      const porQue = h.negar === 'permiso' ? {} : h.negar === 'prueba vencida' ? { trialExpired: true } : { subscriptionRequired: true }
      const data = { ...porQue, featureCode: 'ADVANCED_REPORTS' }
      return Promise.reject(Object.assign(new Error('403'), { response: { status: 403, data } }))
    },
  },
}))

function abrir(Pantalla: ComponentType) {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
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
  h.plan = 'gratis'
  h.contrata = true
  h.negar = 'plan'
  h.pedidos = []
  localStorage.clear()
})
afterEach(() => vi.useRealTimers())

describe('Plan Gratis en los reportes de Pro', () => {
  it.each([
    ['Reembolsos', Refunds],
    ['Ventas por categoría', SalesByCategory],
    ['Ventas por producto', SalesByItem],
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
    h.plan = 'pro'
    abrir(Pantalla)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(horas(h.pedidos[0])).toBe(7 * 24)
    expect(screen.queryByTestId('candado')).toBeNull()
  })
})

const DE_PRO: Array<[string, ComponentType]> = [
  ['Reembolsos', Refunds],
  ['Ventas por categoría', SalesByCategory],
  ['Ventas por producto', SalesByItem],
]
const CON_HOY: Array<[string, ComponentType]> = [
  ['Resumen de ventas', SalesSummary],
  ['Formas de pago', PaymentMethods],
]

// El panel no siempre sabe el plan: no ha llegado, su lectura falló, o el negocio es de marca blanca. Ahí manda lo que contesta el SERVIDOR.
describe.each<[Plan]>([['llegando'], ['fallo'], ['marca blanca']])('sin saber el plan (%s)', plan => {
  beforeEach(() => {
    h.plan = plan
  })

  it.each(DE_PRO)('🔴 %s: «no viene en tu plan» pone el candado, sin reintentar y sin «No tienes permiso»', async (_, Pantalla) => {
    abrir(Pantalla)
    expect(await screen.findByTestId('candado')).toBeInTheDocument()
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(h.pedidos).toHaveLength(1)
    expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
  })

  it.each(CON_HOY)('🔴 %s: si el histórico no viene en su plan, pasa al día de hoy', async (_, Pantalla) => {
    h.negar = 'histórico'
    abrir(Pantalla)
    await waitFor(() => expect(h.pedidos).toHaveLength(2))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(h.pedidos.map(horas)).toEqual([7 * 24, 24])
    expect(screen.queryByTestId('fechas')).toBeNull()
    expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
  })

  it.each([...DE_PRO, ...CON_HOY])('🔴 %s: si el plan sí lo trae, no se tapa nada', async (_, Pantalla) => {
    h.negar = 'nada'
    abrir(Pantalla)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(h.pedidos.map(horas)).toEqual([7 * 24])
    expect(screen.getByTestId('fechas')).toBeInTheDocument()
    expect(screen.queryByTestId('candado')).toBeNull()
  })
})

it('🔴 una prueba suelta vencida también es del plan: pone el candado', async () => {
  h.plan = 'fallo'
  h.negar = 'prueba vencida'
  abrir(Refunds)
  expect(await screen.findByTestId('candado')).toBeInTheDocument()
})

describe('con el plan ya leído', () => {
  // Se le acabó Pro y el panel todavía no lo relee, o el reloj del aparato está en otro día: el SERVIDOR dice que no y no es de permisos.
  it.each<[string, ComponentType, Plan]>([
    ...DE_PRO.map(([n, P]): [string, ComponentType, Plan] => [n, P, 'pro']),
    ...CON_HOY.flatMap(([n, P]): Array<[string, ComponentType, Plan]> => [
      [n, P, 'pro'],
      [n, P, 'gratis'],
    ]),
  ])('🔴 si el SERVIDOR dice «no viene en tu plan», %s no culpa a los permisos', async (_, Pantalla, plan) => {
    h.plan = plan
    abrir(Pantalla)
    expect(await screen.findByText('loadFailure.notInPlan')).toBeInTheDocument()
    expect(screen.queryByText('loadFailure.forbidden')).toBeNull()
  })

  it.each([...DE_PRO, ...CON_HOY])('un 403 que sí es de permisos en %s se dice', async (_, Pantalla) => {
    h.plan = 'pro'
    h.negar = 'permiso'
    abrir(Pantalla)
    expect(await screen.findByText('loadFailure.forbidden')).toBeInTheDocument()
    expect(screen.queryByTestId('candado')).toBeNull()
  })

  it('🔴 contrató Pro con la pantalla abierta: se abre sola', async () => {
    h.plan = 'llegando'
    const { rerender } = abrir(Refunds)
    await screen.findByTestId('candado')
    h.plan = 'gratis'
    rerender()
    expect(screen.getByTestId('candado')).toBeInTheDocument()
    h.plan = 'pro'
    h.negar = 'nada'
    rerender()
    await waitFor(() => expect(h.pedidos).toHaveLength(2))
    expect(screen.queryByTestId('candado')).toBeNull()
    // Y si luego falla una relectura del plan, el «no» de antes no revive.
    h.plan = 'fallo'
    rerender()
    expect(screen.queryByTestId('candado')).toBeNull()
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

  it('🔴 quien no contrata el plan lee a quién pedírselo, no una liga que no puede abrir', () => {
    h.contrata = false
    abrir(PaymentMethods)
    expect(screen.getByText(/billing:featureGate\.askOwner/)).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('🔴 Gratis: pasado el corte (4:00), «Hoy» pide el día nuevo sin recargar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-30T09:59:30Z') }) // 3:59:30 a. m.
    abrir(PaymentMethods)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(h.pedidos[0].params.startDate).toBe('2026-12-29T10:00:00.000Z')
    await vi.advanceTimersByTimeAsync(61_000)
    await waitFor(() => expect(h.pedidos.slice(-1)[0].params.startDate).toBe('2026-12-30T10:00:00.000Z'))
  })

  it('con Pro: los últimos 7 días y su selector de fechas', async () => {
    h.plan = 'pro'
    abrir(PaymentMethods)
    await waitFor(() => expect(h.pedidos).toHaveLength(1))
    expect(horas(h.pedidos[0])).toBe(7 * 24)
    expect(screen.getByTestId('fechas')).toBeInTheDocument()
    expect(screen.queryByText(/historyLocked/)).toBeNull()
  })
})
