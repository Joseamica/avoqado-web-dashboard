/** hz:15ec4b14:D5: al marcar cobros, la barra de abajo decía el efectivo como «A Bancos». La regla se prueba en `aBancos.test.ts`; aquí, la barra. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
      pago('efectivo', { amount: '1192.11', method: 'CASH', fundsFlow: 'CASH_DRAWER' }),
      pago('tarjeta', {
        amount: '200',
        method: 'CREDIT_CARD',
        fundsFlow: 'AVOQADO_PROCESSED',
        merchantAccountId: 'ma1',
        transactionCost: { venueChargeAmount: '5', venueFixedFee: '0', grossProfit: '1', amount: '200' },
      }),
      pago('reembolso', { amount: '-50', method: 'CREDIT_CARD', type: 'REFUND', fundsFlow: 'AVOQADO_PROCESSED', merchantAccountId: 'ma1' }),
    ],
    t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
    venue: { id: 'v1', name: 'Un negocio', slug: 'mi-negocio', timezone: 'America/Mexico_City', currency: 'MXN', features: [], modules: [] },
  }
})

vi.mock('@/api', () => {
  const get = async (url: string) => {
    if (url.endsWith('/payments/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 3, filteredTotal: 3 } } }
    if (url.endsWith('/payments/filter-options'))
      return { data: { data: { merchantAccounts: [], methods: [], sources: [], waiters: [], cardBrands: [], devices: [] } } }
    if (url.endsWith('/payments')) return { data: { data: m.cobros, meta: { total: 3 } } }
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

it('🔴 «A Bancos» sólo cuenta lo que deposita Avoqado: el efectivo suma $0, la tarjeta su neto y el reembolso resta', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/payments']}>
        <Payments />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(casillas()).toHaveLength(3))

  marcar(0)
  await waitFor(() => expect(dice('columns.total')).toBe('$1,192.11'))
  expect(dice('detail.summary.toBank')).toBe('$0.00')

  marcar(1)
  await waitFor(() => expect(dice('columns.total')).toBe('$1,392.11'))
  expect(dice('detail.summary.toBank')).toBe('$195.00')

  marcar(2)
  await waitFor(() => expect(dice('columns.total')).toBe('$1,342.11'))
  expect(dice('detail.summary.toBank')).toBe('$145.00')
})
