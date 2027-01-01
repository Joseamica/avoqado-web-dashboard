// El folio de la cuenta de un encargo se lee completo en el detalle del cobro; el de una venta normal, como siempre. Textos reales de es/.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'

const m = vi.hoisted(() => ({ order: {} as object, miga: vi.fn(), nada: () => {} }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { slug: 'demo', timezone: 'America/Mexico_City' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER', isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'OWNER' }, activeVenue: {} }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: m.miga, clearCustomSegment: m.nada }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/receipts')) return { data: [] }
      if (!url.endsWith('/payments/p1')) return new Promise(() => {})
      const cobro = { id: 'p1', type: 'REGULAR', amount: '100.00', tipAmount: '0', method: 'CASH', source: 'POS', status: 'COMPLETED' }
      return { data: { ...cobro, createdAt: '2027-01-07T18:00:00Z', order: { id: 'o1', items: [], ...m.order } } }
    },
  },
}))

import PaymentId from '../PaymentId'

it.each([
  ['🔴 el adicional de un encargo', { orderNumber: 'E-0142-2', workOrderId: 'e1' }, 'E-0142-2'],
  ['una venta', { orderNumber: 'ORD-1767664106975', workOrderId: null }, '106975'],
  ['una venta cuyo folio se parece', { orderNumber: 'E-0142-2' }, '01422'],
])('%s: su folio en los datos, en la liga a la venta y en la ruta de arriba', async (_, order, folio) => {
  m.order = order
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({ lng: 'es', defaultNS: 'common', resources: { es: { common, payment } } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/venues/demo/payments/p1']}>
          <Routes>
            <Route path="/venues/demo/payments/:paymentId" element={<PaymentId />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  expect(await screen.findByRole('link', { name: folio })).toHaveAttribute('href', '/venues/demo/orders/o1')
  expect(screen.getAllByText(folio).length).toBeGreaterThan(1)
  expect(m.miga).toHaveBeenLastCalledWith('p1', folio)
})
