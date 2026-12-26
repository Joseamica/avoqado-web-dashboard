/** hz:5889992b:D1 · «Pagos online»: un canal de Stripe desactivado seguía diciendo «✓ Listo», igual que uno activo. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import { ecommerceMerchantAPI, type EcommerceMerchant } from '@/services/ecommerceMerchant.service'
import { EcommercePaymentsSection } from '../Integrations'

vi.mock('@/api', () => ({ default: { get: vi.fn(), interceptors: { request: { use() {} }, response: { use() {} } } } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'OWNER' } }) }))
vi.mock('../../components/EcommerceMerchantWizard', () => ({ EcommerceMerchantWizard: () => null }))
vi.mock('../VenueChat', () => ({ default: () => null }))

const canal = (channelName: string, code: string, resto: Partial<EcommerceMerchant>) =>
  ({ id: channelName, venueId: 'v1', channelName, contactEmail: 'a@b.mx', provider: { id: code, code, name: code }, ...resto }) as EcommerceMerchant

it.each([
  ['Stripe activo y con el alta completa', 'STRIPE_CONNECT', { active: true, chargesEnabled: true }, '✓ Listo'],
  ['🔴 Stripe desactivado, aunque su alta esté completa', 'STRIPE_CONNECT', { active: false, chargesEnabled: true }, 'Inactivo'],
  ['Stripe activo con el alta a medias', 'STRIPE_CONNECT', { active: true, onboardingStatus: 'IN_PROGRESS' as const }, 'Pendiente'],
  ['otro proveedor activo', 'MERCADO_PAGO', { active: true }, 'Activo'],
  ['otro proveedor desactivado', 'MERCADO_PAGO', { active: false }, 'Inactivo'],
])('%s', async (_caso, code, resto, etiqueta) => {
  vi.spyOn(ecommerceMerchantAPI, 'listByVenue').mockResolvedValue([canal('Mi canal', code, resto)])
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <EcommercePaymentsSection venueId="v1" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const renglon = await screen.findByRole('button', { name: /Mi canal/ })
  expect(renglon).toHaveTextContent(new RegExp(`${etiqueta}$`))
})
