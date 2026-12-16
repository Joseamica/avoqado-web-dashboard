/**
 * hz:433063d4:D18 · El caso «Paquete sin respaldo» y el aviso de la terminal sólo se piden en un folio con un renglón de paquete
 * (`creditPackId`): una venta sin paquete no lee el folio del paquete ni pinta nada de más.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ order: {} as Record<string, unknown> }))
vi.mock('@/api', () => ({ default: { get: vi.fn(async () => ({ data: {} })) } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Taquería' }, fullBasePath: '/venues/t' }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (d: string) => d }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }) }))
vi.mock('@/services/order.service', () => ({ getOrder: async (_v: string, id: string) => ({ ...m.order, id }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}|${Object.values(o).join(',')}` : key) }),
}))
vi.mock('@/pages/Order/components/OrderActionsSheet', () => ({ OrderActionsSheet: () => null }))
vi.mock('@/pages/Order/components/sections/DetailsSection', () => ({ DetailsSection: () => null }))
vi.mock('@/pages/Order/components/sections/ItemsSection', () => ({ ItemsSection: () => null }))
vi.mock('@/pages/Order/components/StampRewardsSection', () => ({ StampRewardsSection: () => null }))
vi.mock('@/pages/Order/components/sections/PaymentsSection', () => ({ PaymentsSection: () => null }))
vi.mock('@/pages/Order/components/sections/ActivitySection', () => ({ ActivitySection: () => null }))
vi.mock('@/pages/Payment/components/ExchangeLinksCard', () => ({ ExchangeLinksCard: () => null }))
vi.mock('@/pages/Order/components/PackCaseBanner', () => ({ PackCaseBanner: () => <div data-testid="pack-case-banner" /> }))

import { OrderDrawerContent } from '../OrderDrawerContent'

const mount = () =>
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <OrderDrawerContent orderId="o1" onClose={() => {}} />
      </QueryClientProvider>
    </MemoryRouter>,
  )

const base = { orderNumber: '101', status: 'COMPLETED', paymentStatus: 'PAID', source: 'TPV', total: 200 }

describe('OrderDrawerContent · el caso del paquete sólo en un folio con renglón de paquete', () => {
  beforeEach(() => {
    m.order = base
  })

  it('con un renglón de paquete (creditPackId) pinta el caso y el aviso', async () => {
    m.order = {
      ...base,
      items: [
        { id: 'i1', productName: 'Café' },
        { id: 'i2', productName: 'Paquete 10', creditPackId: 'cp-1' },
      ],
    }
    mount()
    expect(await screen.findByTestId('pack-case-banner')).toBeInTheDocument()
  })

  it.each([
    [
      'renglones sin paquete',
      {
        items: [
          { id: 'i1', productName: 'Café', creditPackId: null },
          { id: 'i2', productName: 'Pan' },
        ],
      },
    ],
    ['sin renglones', { items: [] }],
    ['sin lista de renglones', {}],
  ])('%s: no pinta nada del paquete', async (_n, extra) => {
    m.order = { ...base, ...extra }
    mount()
    await screen.findByText('101', { exact: false }).catch(() => null)
    await new Promise(r => setTimeout(r, 50))
    expect(screen.queryByTestId('pack-case-banner')).toBeNull()
  })
})
