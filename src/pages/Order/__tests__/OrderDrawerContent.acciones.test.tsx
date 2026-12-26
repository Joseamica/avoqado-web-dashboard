/** hz:828283a6:D7 · el «⋯» de una venta sale sólo si adentro hay algo que tocar. Con el menú de verdad. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ permisos: [] as string[], plan: true }))
vi.mock('@/api', () => ({ default: { get: vi.fn(async () => ({ data: {} })) } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: m.plan }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Estética' }, fullBasePath: '/venues/demo' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }) }))
vi.mock('@/services/order.service', () => ({
  getOrder: async () => ({
    id: 'o1',
    orderNumber: '101',
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    source: 'TPV',
    payments: [{ id: 'p1' }],
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/pages/Cfdi/components/faltaParaFacturar', () => ({ useFaltaParaFacturar: () => null }))
vi.mock('@/pages/Cfdi/components/FaltaParaFacturarDialog', () => ({ FaltaParaFacturarDialog: () => null }))
vi.mock('@/pages/Cfdi/components/IssueCfdiDialog', () => ({ IssueCfdiDialog: () => null }))
vi.mock('@/pages/Order/components/sections/DetailsSection', () => ({ DetailsSection: () => null }))
vi.mock('@/pages/Order/components/sections/ItemsSection', () => ({ ItemsSection: () => null }))
vi.mock('@/pages/Order/components/StampRewardsSection', () => ({ StampRewardsSection: () => null }))
vi.mock('@/pages/Order/components/sections/PaymentsSection', () => ({ PaymentsSection: () => null }))
vi.mock('@/pages/Order/components/sections/ActivitySection', () => ({ ActivitySection: () => null }))
vi.mock('@/pages/Payment/components/ExchangeLinksCard', () => ({ ExchangeLinksCard: () => null }))

import { OrderDrawerContent } from '../OrderDrawerContent'

const VER = 'drawer.actions.viewTransaction'
const ENVIAR = 'drawer.actions.sendReceipt'
const FACTURAR = 'issueDialog.openButton'

describe('OrderDrawerContent · «⋯»', () => {
  it.each([
    ['🔴 sin ver pagos ni facturar', ['orders:read'], true, []],
    ['🔴 puede facturar, pero su plan no trae facturación', ['orders:read', 'cfdi:issue'], false, []],
    ['🔴 sólo factura', ['orders:read', 'cfdi:issue'], true, [FACTURAR]],
    ['ve pagos', ['orders:read', 'payments:read'], true, [VER, ENVIAR]],
    ['ve pagos y factura', ['orders:read', 'payments:read', 'cfdi:issue'], true, [VER, ENVIAR, FACTURAR]],
  ])('%s', async (_caso, permisos, plan, botones) => {
    Object.assign(m, { permisos, plan })
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <OrderDrawerContent orderId="o1" onClose={() => {}} />
        </QueryClientProvider>
      </MemoryRouter>,
    )
    await screen.findByTitle('drawer.actions.print')
    const mas = screen.queryByTitle('drawer.actions.more')
    if (!botones.length) return expect(mas).not.toBeInTheDocument()
    fireEvent.click(mas!)
    const enElMenu = [VER, ENVIAR, FACTURAR].filter(name => screen.queryByRole('button', { name }))
    expect(enElMenu).toEqual(botones)
  })
})
