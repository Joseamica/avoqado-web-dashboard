/** hz:2949dded:D4: un cobro o un reembolso que falló se veía y se sumaba como bueno. Aquí, el renglón, la barra y el archivo; las tarjetas, en
 * `paymentSummary.test.ts`. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import Payments from '../Payments'

const m = vi.hoisted(() => {
  const pago = (id: string, extra: Record<string, unknown>) => ({
    id,
    tipAmount: '0',
    source: 'POS',
    status: 'COMPLETED',
    type: 'REGULAR',
    createdAt: '2026-12-01T18:00:00.000Z',
    updatedAt: '2026-12-01T18:00:00.000Z',
    merchantAccountId: null,
    transactionCost: null,
    ...extra,
  })
  return {
    cobros: [
      pago('bueno', { amount: '100', tipAmount: '10', method: 'CASH' }),
      pago('cobro-fallido', { amount: '500', tipAmount: '50', method: 'CREDIT_CARD', status: 'FAILED' }),
      pago('reembolso-fallido', { amount: '-20', tipAmount: '-2', method: 'CREDIT_CARD', type: 'REFUND', status: 'FAILED' }),
      pago('reembolso', { amount: '-30', method: 'CASH', type: 'REFUND' }),
    ],
    t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
    venue: {
      id: 'v1',
      name: 'Un negocio',
      slug: 'mi-negocio',
      timezone: 'America/Mexico_City',
      currency: 'MXN',
      features: [],
      modules: [],
    },
  }
})

vi.mock('@/api', () => {
  const get = async (url: string) => {
    if (url.endsWith('/payments/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 4, filteredTotal: 4 } } }
    if (url.endsWith('/payments/filter-options'))
      return { data: { data: { merchantAccounts: [], methods: [], sources: [], waiters: [], cardBrands: [], devices: [] } } }
    if (url.endsWith('/payments')) return { data: { data: m.cobros, meta: { total: 4 } } }
    return { data: { data: [] } }
  }
  const otro = async () => ({ data: { data: {} } })
  return { default: { get, post: otro, put: otro, patch: otro, delete: otro } }
})
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: m.venue }),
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
    checkFeatureAccess: () => true,
  }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER', getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true }),
  useVenueTier: () => ({ hasFeatureAccess: () => true }),
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null, default: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => undefined },
}))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    disconnect() {}
  },
)
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 10_000 })
afterEach(cleanup)

const casillas = () => [...document.querySelectorAll<HTMLElement>('tbody [role="checkbox"]')]
/** La tabla marca al bajar el botón del ratón (así se arrastra para marcar varios). */
const marcar = (i: number) => {
  fireEvent.mouseDown(casillas()[i])
  fireEvent.mouseUp(casillas()[i])
}
const dice = (etiqueta: string) => screen.getByText(`${etiqueta}:`).nextSibling?.textContent

it('🔴 lo que falló dice «Fallido» y no suma en la barra; lo bueno queda como antes', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/payments']}>
        <Payments />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(casillas()).toHaveLength(4))
  const renglon = (i: number) => within(casillas()[i].closest('tr')!)

  expect(renglon(0).queryByText('statuses.failed')).toBeNull()
  expect(renglon(1).getByText('statuses.failed')).toBeInTheDocument()
  expect(renglon(2).getByText('types.refundFailed')).toBeInTheDocument()
  expect(renglon(2).queryByText('types.refund')).toBeNull()
  expect(renglon(3).getByText('types.refund')).toBeInTheDocument()
  // Su subtotal y su propina también van tachados, y la propina sin el verde de una buena.
  expect(renglon(1).getByText('$500.00')).toHaveClass('line-through')
  expect(renglon(1).getByText('$50.00')).toHaveClass('line-through')
  expect(renglon(1).queryByText('10.0%')).toBeNull()
  expect(renglon(0).getByText('$100.00')).not.toHaveClass('line-through')
  expect(renglon(0).getByText('10.0%')).toBeInTheDocument()

  for (const i of [0, 1, 2, 3]) marcar(i)
  await waitFor(() => expect(screen.getByText(/^4 /)).toBeInTheDocument())
  expect(dice('columns.subtotal')).toBe('$70.00') // 100 − 30
  expect(dice('columns.tip')).toBe('$10.00')
  expect(dice('columns.total')).toBe('$80.00')
})

it('🔴 el archivo trae «Estatus» de fábrica: sin él, un cobro que falló se lee como bueno', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/payments']}>
        <Payments />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(casillas()).toHaveLength(4))
  fireEvent.click(document.querySelector('[data-tour="payments-export-btn"]')!)
  const estatus = await screen.findByRole('checkbox', { name: 'Estatus' })
  expect(estatus).toBeChecked()
})
