/** hz:06682717:D1 · Historial de ventas: una cancelada no dice que se debe, ni en la lista ni en la ficha que ya estaba abierta al cancelarla. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, configure, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  estado: 'CONFIRMED',
  avisos: {} as Record<string, Array<(e?: unknown) => void>>,
  t: (key: string, o?: { defaultValue?: string }) => o?.defaultValue ?? key,
}))
vi.mock('@/api', () => {
  const venta = () => ({
    id: 'o1',
    orderNumber: '101',
    status: m.estado,
    paymentStatus: 'PENDING',
    payLater: true,
    remainingBalance: 69,
    total: 69,
    subtotal: 69,
    type: 'DINE_IN',
    source: 'TPV',
    createdAt: '2026-12-01T18:00:00.000Z',
    payments: [],
    items: [],
    orderCustomers: [{ customerId: 'c1', isPrimary: true, customer: { id: 'c1', firstName: 'Ana', lastName: 'López' } }],
  })
  const get = async (url: string) => {
    if (url.endsWith('/orders')) return { data: { data: [venta()], meta: { total: 1, page: 1, totalPages: 1 } } }
    if (url.endsWith('/orders/o1')) return { data: venta() }
    if (url.endsWith('/orders/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 0, filteredTotal: 0 } } }
    return new Promise(() => {})
  }
  return { default: { get } }
})
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', timezone: 'America/Mexico_City' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/context/SocketContext', () => {
  const socket = { on: (e: string, fn: () => void) => void (m.avisos[e] ??= []).push(fn), off: () => {} }
  return { useSocket: () => ({ socket, isConnected: true, joinVenueRoom: () => {}, leaveVenueRoom: () => {} }) }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'OWNER' }, checkFeatureAccess: () => true }) }))
vi.mock('@/context/BreadcrumbContext', () => {
  const nada = () => {}
  return { useBreadcrumb: () => ({ setCustomSegment: nada, clearCustomSegment: nada }) }
})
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

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 8_000 })

const abrir = (ruta: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/venues/demo/orders/:orderId?" element={<Orders />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
const renglon = async () => within((await screen.findByText('Ana López')).closest('tr') as HTMLElement)

beforeEach(() => {
  m.estado = 'CONFIRMED'
  m.avisos = {}
})

it('la lista: «Pagar después» dice «Por cobrar»', async () => {
  abrir('/venues/demo/orders')
  expect((await renglon()).getByText(/^(payLater\.badge|Por cobrar)$/)).toBeInTheDocument()
})

it('🔴 la lista: cancelada, no', async () => {
  m.estado = 'CANCELLED'
  abrir('/venues/demo/orders')
  expect((await renglon()).queryByText(/^(payLater\.badge|Por cobrar)$/)).toBeNull()
})

it('🔴 la cancelan desde otra computadora con la ficha abierta: deja de decir que se debe (Codex r1 · 1)', async () => {
  abrir('/venues/demo/orders/o1')
  const ficha = await screen.findByRole('dialog')
  // Lo que dice la ficha cuando se debe: su etiqueta y el renglón de Pagos.
  const deuda = () => within(ficha).queryAllByText(/^(payLater\.badge|Por cobrar|drawer\.payments\.pendingBalance|Pendiente de cobrar)$/)
  await waitFor(() => expect(deuda()).toHaveLength(2))
  m.estado = 'CANCELLED'
  act(() => m.avisos.order_updated.forEach(fn => fn({ venueId: 'v1' })))
  await waitFor(() => expect(deuda()).toHaveLength(0))
})
