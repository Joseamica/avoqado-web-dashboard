// Pagos con encargos: el renglón de un abono lleva a su ficha y la columna de la descarga sale sólo si el negocio los usa. Textos reales de es/.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'

const m = vi.hoisted(() => ({
  cobros: [] as object[],
  ajustes: {} as unknown,
  lecturas: 0,
  sin: [] as string[],
  venue: { id: 'v1', name: 'Un negocio', slug: 'demo', timezone: 'America/Mexico_City', currency: 'MXN', features: [], modules: [] },
}))
vi.mock('@/api', () => {
  const get = async (url: string) => {
    if (url.endsWith('/work-orders/settings')) {
      m.lecturas++
      if (m.ajustes instanceof Error) throw m.ajustes
      return { data: m.ajustes }
    }
    if (url.endsWith('/payments/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 2, filteredTotal: 2 } } }
    if (url.endsWith('/payments/filter-options'))
      return { data: { data: { merchantAccounts: [], methods: [], sources: [], waiters: [], cardBrands: [], devices: [] } } }
    if (url.endsWith('/payments')) return { data: { data: m.cobros, meta: { total: m.cobros.length } } }
    return { data: { data: [] } }
  }
  const otro = async () => ({ data: { data: {} } })
  return { default: { get, post: otro, put: otro, patch: otro, delete: otro } }
})
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'demo', fullBasePath: '/venues/demo', venue: m.venue }),
}))
vi.mock('@/context/SocketContext', () => {
  const nada = () => {}
  return { useSocket: () => ({ socket: { on: nada, off: nada }, isConnected: true, joinVenueRoom: nada, leaveVenueRoom: nada }) }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', role: 'OWNER', venues: [] },
    staffInfo: { role: 'OWNER' },
    activeVenue: m.venue,
    allVenues: [],
    checkFeatureAccess: () => false,
  }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !m.sin.includes(p), isLoading: false, role: 'OWNER', getDataScope: () => 'venue' }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true }),
  useVenueTier: () => ({ hasFeatureAccess: () => true }),
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/components/ui/tooltip', () => {
  const Pasa = ({ children }: { children: ReactNode }) => <>{children}</>
  return { TooltipProvider: Pasa, Tooltip: Pasa, TapTooltip: Pasa, TooltipTrigger: Pasa, TooltipContent: () => null }
})
vi.mock('../PaymentDrawerContent', () => ({ PaymentDrawerContent: () => <p>El detalle del cobro</p> }))
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    disconnect() {}
  },
)
vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 10_000 })

import { workOrderKeys } from '@/hooks/use-work-orders'
import Payments from '../Payments'

/** Un cobro como lo contesta hoy el SERVIDOR: sin nada de encargos. */
const cobro = (id: string, mas: object = {}) => ({
  id,
  amount: '500',
  tipAmount: '0',
  method: 'CASH',
  source: 'POS',
  status: 'COMPLETED',
  type: 'REGULAR',
  createdAt: '2027-01-07T18:00:00.000Z',
  updatedAt: '2027-01-07T18:00:00.000Z',
  merchantAccountId: null,
  transactionCost: null,
  ...mas,
})
const DE_ENCARGO = { workOrder: { id: 'e1', folio: 'E-0142' } }

let cliente: QueryClient
async function pintar(...cobros: object[]) {
  m.cobros = cobros
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, payment } },
  })
  const router = createMemoryRouter(
    [
      { path: '/venues/demo/payments', element: <Payments /> },
      { path: '/venues/demo/payments/:paymentId', element: <Payments /> },
      { path: '/venues/demo/work-orders/:id', element: <p>La ficha</p> },
    ],
    { initialEntries: ['/venues/demo/payments'] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  await waitFor(() => expect(screen.getAllByText('$500.00').length).toBeGreaterThan(0))
  return () => router.state.location.pathname
}
const renglones = () => [...document.querySelectorAll<HTMLElement>('tbody tr')]

beforeEach(() => {
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  m.sin = []
  m.ajustes = { available: true, enabled: true, hasLive: false }
  m.lecturas = 0
})

describe('Pagos · el renglón de un abono', () => {
  it('sin nada de encargos (la respuesta de hoy) no dice nada', async () => {
    await pintar(cobro('p1'), cobro('p2', { amount: '-500', type: 'REFUND' }))
    expect(document.body).not.toHaveTextContent(/encargo/i)
    expect(renglones()[0].querySelector('a')).toBeNull()
  })

  it('dice de qué encargo es y abre su ficha, sin abrir también el cobro; su devolución, igual', async () => {
    const donde = await pintar(cobro('p1', DE_ENCARGO), cobro('p2'), cobro('p3', { ...DE_ENCARGO, amount: '-500', type: 'REFUND' }))
    expect(renglones().map(r => !!within(r).queryByRole('link', { name: 'Encargo E-0142' }))).toEqual([true, false, true])
    fireEvent.click(within(renglones()[0]).getByRole('link', { name: 'Encargo E-0142' }))
    expect(donde()).toBe('/venues/demo/work-orders/e1')
  })

  it('el cobro que no pasó también dice de qué encargo era', async () => {
    await pintar(cobro('p1', { ...DE_ENCARGO, method: 'CREDIT_CARD', status: 'FAILED' }))
    expect(renglones()[0]).toHaveTextContent('Fallido')
    expect(within(renglones()[0]).getByRole('link', { name: 'Encargo E-0142' })).toHaveAttribute('href', '/venues/demo/work-orders/e1')
  })

  it('el resto del renglón sigue abriendo el detalle del cobro', async () => {
    const donde = await pintar(cobro('p1', DE_ENCARGO))
    fireEvent.click(renglones()[0])
    expect(await screen.findByText('El detalle del cobro')).toBeInTheDocument()
    expect(donde()).toBe('/venues/demo/payments/p1')
  })

  it('quien no puede ver encargos lee de cuál es, sin una liga que no le abriría', async () => {
    m.sin = ['work-orders:read']
    await pintar(cobro('p1', DE_ENCARGO))
    expect(within(renglones()[0]).getByText('Encargo E-0142')).toBeInTheDocument()
    expect(renglones()[0].querySelector('a')).toBeNull()
  })
})

describe('Pagos · la descarga', () => {
  const columnas = async () => {
    await pintar(cobro('p1'))
    fireEvent.click(document.querySelector('[data-tour="payments-export-btn"]')!)
    await screen.findByRole('checkbox', { name: 'Total' })
    return screen.queryByRole('checkbox', { name: 'Encargo' })
  }
  it.each([
    ['un negocio que no los usa', { available: true, enabled: false, hasLive: false }],
    ['un SERVIDOR que no los ofrece', { available: false }],
  ])('%s: la columna no sale', async (_caso, ajustes) => {
    m.ajustes = ajustes
    expect(await columnas()).toBeNull()
  })
  it.each([false, true])('con encargos, la columna se puede pedir; de fábrica no va (ya venía de Encargos: %s)', async yaLoSabia => {
    if (yaLoSabia) cliente.setQueryData(workOrderKeys.settings('v1'), m.ajustes)
    expect(await columnas()).not.toBeChecked()
  })
})

describe('Pagos · los ajustes de encargos', () => {
  const llave = workOrderKeys.settings('v1')
  it('si el menú no los ha leído, los lee', async () => {
    await pintar(cobro('p1'))
    expect(m.lecturas).toBe(1)
  })
  it('lo que el menú ya sabe no se vuelve a pedir, aunque sea de hace rato', async () => {
    cliente.setQueryData(llave, m.ajustes, { updatedAt: 1 })
    await pintar(cobro('p1'))
    expect(m.lecturas).toBe(0)
  })
  it('si al menú le falló, abrir Pagos no insiste', async () => {
    m.ajustes = new Error('sin red')
    await cliente.prefetchQuery({ queryKey: llave, queryFn: () => Promise.reject(m.ajustes) })
    await pintar(cobro('p1'))
    expect(m.lecturas).toBe(0)
  })
})
