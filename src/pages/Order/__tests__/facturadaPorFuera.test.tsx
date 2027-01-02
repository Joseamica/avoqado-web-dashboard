// La venta que facturó el contador por fuera lo dice en la lista y en su ficha; las demás, como siempre. Textos reales de es/.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { configure, render, screen, within } from '@testing-library/react'
import i18next from 'i18next'
import type { ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import orders from '@/locales/es/orders.json'

const m = vi.hoisted(() => ({ ventas: [] as Record<string, unknown>[] }))
vi.mock('@/api', () => {
  const get = async (url: string) => {
    if (url.endsWith('/orders')) return { data: { data: m.ventas, meta: { total: m.ventas.length, page: 1, totalPages: 1 } } }
    if (url.endsWith('/orders/summary')) return { data: { data: { groups: [], filteredGroups: [], total: 0, filteredTotal: 0 } } }
    const suya = m.ventas.find(v => url.endsWith(`/orders/${v.id}`))
    return suya ? { data: suya } : new Promise(() => {})
  }
  return { default: { get } }
})
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', timezone: 'America/Mexico_City' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/context/SocketContext', () => {
  const nada = () => {}
  return { useSocket: () => ({ socket: { on: nada, off: nada }, isConnected: true, joinVenueRoom: nada, leaveVenueRoom: nada }) }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { role: 'OWNER' }, activeVenue: { timezone: 'America/Mexico_City' }, checkFeatureAccess: () => true }),
}))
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

import Orders from '../Orders'

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 8_000 })

const DICE = 'Ya la facturó tu contador'
/** Una venta como la contesta hoy el SERVIDOR: sin el campo. */
const venta = (mas: object = {}) => ({
  id: 'o1',
  orderNumber: 'E-0142',
  status: 'COMPLETED',
  paymentStatus: 'PAID',
  remainingBalance: 0,
  total: 1000,
  subtotal: 1000,
  type: 'TAKEOUT',
  source: 'POS',
  createdAt: '2027-01-09T18:00:00.000Z',
  payments: [],
  items: [{ id: 'i1', productName: 'Mesa', quantity: 1, unitPrice: 1000, total: 1000 }],
  ...mas,
})

async function abrir(ruta: string) {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, orders } },
  })
  const { unmount } = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[ruta]}>
          <Routes>
            <Route path="/venues/demo/orders/:orderId?" element={<Orders />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return unmount
}
const renglones = async () => {
  await screen.findAllByText('E-0142')
  return [...document.querySelectorAll<HTMLElement>('tbody tr')]
}
/** Los `id` que genera Radix cambian en cada montaje. */
const pintado = (e: HTMLElement) => e.innerHTML.replace(/radix-[^"]*|:r\w+:/g, '')

beforeEach(() => void (m.ventas = [venta()]))

describe('La lista de Ventas', () => {
  it('sólo lo dice la marcada', async () => {
    m.ventas = [venta({ invoicedOutsideAt: '2027-01-10T18:00:00.000Z' }), venta({ id: 'o2', invoicedOutsideAt: null })]
    await abrir('/venues/demo/orders')
    expect((await renglones()).map(r => !!within(r).queryByText(DICE))).toEqual([true, false])
  })

  it('🔴 sin la marca el renglón es idéntico al de un SERVIDOR que no la manda', async () => {
    const desmontar = await abrir('/venues/demo/orders')
    const [antes] = (await renglones()).map(pintado)
    desmontar()
    m.ventas = [venta({ invoicedOutsideAt: null })]
    await abrir('/venues/demo/orders')
    expect((await renglones()).map(pintado)).toEqual([antes])
    expect(antes).not.toMatch(/contador/)
  })

  it('🔴 el folio de una cuenta de encargo sale completo; el de otra venta, recortado como siempre', async () => {
    m.ventas = [
      venta({ workOrderId: 'w1' }),
      venta({ id: 'o2', orderNumber: 'E-0142-2', workOrderId: 'w1' }),
      venta({ id: 'o3', orderNumber: 'ORD-1767664106975', workOrderId: null }),
    ]
    await abrir('/venues/demo/orders')
    const folios = (await renglones()).map(r => r.textContent?.match(/E-0142-2|E-0142|#\S{6}/)?.[0])
    expect(folios).toEqual(['E-0142', 'E-0142-2', '#106975'])
  })
})

describe('La ficha de la venta', () => {
  it.each([
    ['marcada', { invoicedOutsideAt: '2027-01-10T18:00:00.000Z' }, 1],
    ['sin marcar', { invoicedOutsideAt: null }, 0],
    ['de un SERVIDOR que no la manda', {}, 0],
  ])('%s', async (_, mas, veces) => {
    m.ventas = [venta(mas)]
    await abrir('/venues/demo/orders/o1')
    const ficha = within(await screen.findByRole('dialog'))
    await ficha.findAllByText('Mesa')
    expect(ficha.queryAllByText(DICE)).toHaveLength(veces)
  })
})
