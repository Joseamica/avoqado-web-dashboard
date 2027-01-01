/** hz:828283a6:D9 · Historial de ventas no ofrece lo que termina en «Acceso denegado»: «Cuentas por cobrar» y la ficha del cliente. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const POR_COBRAR = 'tpv-reports:pay-later-aging'
const m = vi.hoisted(() => ({ permisos: [] as string[], pedidas: [] as string[], t: (key: string) => key }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      m.pedidas.push(url)
      if (url.includes('pay-later-aging')) return { data: { data: { summary: { total_balance: 450, total_count: 2 } } } }
      if (url.endsWith('/orders')) {
        const venta = {
          id: 'o1',
          orderNumber: '101',
          status: 'COMPLETED',
          paymentStatus: 'PAID',
          type: 'DINE_IN',
          total: 100,
          createdAt: '2026-12-01T18:00:00.000Z',
          payments: [],
          customerId: 'c-ana',
          customer: { id: 'c-ana', firstName: 'Ana', lastName: 'López' },
        }
        return { data: { data: [venta], meta: { total: 1, page: 1, pageSize: 20, pageCount: 1 } } }
      }
      // La lista llega junto con sus números (hz:15ec4b14:D2).
      if (url.endsWith('/orders/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 0, filteredTotal: 0 } } }
      return new Promise(() => {})
    },
  },
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p), getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', timezone: 'America/Mexico_City' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ socket: null, isConnected: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'WAITER' }, checkFeatureAccess: () => false }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: false }),
  useVenueTier: () => ({ hasFeatureAccess: () => false }),
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null, default: () => null }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => undefined },
}))

import Orders from '../Orders'

const Donde = () => <output data-testid="donde">{useLocation().pathname}</output>
const abrir = async (...permisos: string[]) => {
  m.permisos = permisos
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/venues/demo/orders']}>
        <Orders />
        <Donde />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return screen.findByText('Ana López', undefined, { timeout: 10_000 })
}
const pidioPorCobrar = () => m.pedidas.some(url => url.includes('pay-later-aging'))

describe('Historial de ventas · sin permiso', () => {
  beforeEach(() => void (m.pedidas.length = 0))

  it('🔴 sin «Cuentas por cobrar»: ni botón, ni franja, ni consulta que da 403', async () => {
    await abrir('orders:read')
    expect(screen.queryByText('payLater.button')).not.toBeInTheDocument()
    expect(screen.queryByText('payLater.banner.title')).not.toBeInTheDocument()
    expect(pidioPorCobrar()).toBe(false)
  })

  it('con el permiso salen el botón y la franja con su total', async () => {
    await abrir('orders:read', POR_COBRAR)
    expect(screen.getByText('payLater.button')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('payLater.banner.title')).toBeInTheDocument())
  })

  it('🔴 sin ver clientes: el nombre se lee, sin botón a su ficha', async () => {
    await abrir('orders:read')
    expect(screen.queryByRole('button', { name: 'Ana López' })).not.toBeInTheDocument()
  })

  it('con ver clientes, el nombre abre su ficha', async () => {
    await abrir('orders:read', 'customers:read')
    fireEvent.click(screen.getByRole('button', { name: 'Ana López' }))
    expect(screen.getByTestId('donde')).toHaveTextContent('/venues/demo/customers/c-ana')
  })
})
