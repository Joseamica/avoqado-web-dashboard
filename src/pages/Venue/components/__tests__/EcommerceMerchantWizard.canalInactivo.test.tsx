/** hz:5889992b:D1 · El detalle de un canal de Stripe desactivado decía «Tu cuenta está activa · Puedes recibir pagos». */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import type { EcommerceMerchant } from '@/services/ecommerceMerchant.service'
import es from '@/locales/es/ecommerce.json'
import { EcommerceMerchantWizard } from '../EcommerceMerchantWizard'

vi.mock('@/api', () => ({ default: { get: vi.fn(), interceptors: { request: { use() {} }, response: { use() {} } } } }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k.split('.').reduce((o: any, p) => o?.[p], es) ?? k }),
}))

it.each([
  ['🔴 desactivado', false, 'Este canal está desactivado', 'Tu cuenta está activa'],
  ['activo', true, 'Tu cuenta está activa', 'Este canal está desactivado'],
])('%s', async (_caso, active, dice, noDice) => {
  const merchant = {
    id: 'c1',
    channelName: 'Mi canal',
    contactEmail: 'a@b.mx',
    active,
    onboardingStatus: 'COMPLETED',
    provider: { id: 's', code: 'STRIPE_CONNECT', name: 'Stripe' },
  } as EcommerceMerchant
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <EcommerceMerchantWizard open onClose={() => {}} venueId="v1" merchant={merchant} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByText(dice)).toBeInTheDocument()
  expect(screen.queryByText(noDice)).not.toBeInTheDocument()
})
