import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PaymentLinks from '../PaymentLinks'

// hz:5889992b:D1: una liga cuyo canal está desactivado ya no se puede pagar; la lista no debe decir «Activa».
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-a', fullBasePath: '/venues/a' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: () => '', formatDateTime: () => '' }) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ search: '', pathname: '/', hash: '' }) }))
vi.mock('@/services/ecommerceMerchant.service', () => ({
  ecommerceMerchantAPI: {
    listByVenue: async () => [
      { id: 'apagado', active: false, chargesEnabled: true },
      { id: 'prendido', active: true, chargesEnabled: true },
    ],
  },
}))
const base = {
  title: 'Anticipo',
  amountType: 'FIXED',
  amount: 500,
  currency: 'MXN',
  totalCollected: 0,
  status: 'ACTIVE',
  isReusable: false,
  paymentCount: 0,
}
vi.mock('@/services/paymentLink.service', () => ({
  default: {
    getPaymentLinks: async () => ({
      total: 4,
      paymentLinks: [
        { ...base, id: 'de-apagado', ecommerceMerchantId: 'apagado' },
        { ...base, id: 'de-prendido', ecommerceMerchantId: 'prendido' },
        { ...base, id: 'pagada', ecommerceMerchantId: 'apagado', paymentCount: 1 },
        { ...base, id: 'pausada', ecommerceMerchantId: 'apagado', status: 'PAUSED' },
      ],
    }),
  },
}))
vi.mock('@/components/data-table', () => ({
  default: ({
    columns,
    data,
  }: {
    columns: Array<{ accessorKey?: string; cell?: (c: unknown) => unknown }>
    data: Array<{ id: string }>
  }) => (
    <div>
      {data.map(row => (
        <div key={row.id} data-testid={row.id}>
          {columns.find(c => c.accessorKey === 'status')?.cell?.({ row: { original: row } }) as never}
        </div>
      ))}
    </div>
  ),
}))
vi.mock('../CreatePaymentLinkDialog', () => ({ default: () => null }))
vi.mock('../SharePaymentLinkDialog', () => ({ SharePaymentLinkDialog: () => null }))
vi.mock('@/pages/Venue/components/EcommerceMerchantWizard', () => ({ EcommerceMerchantWizard: () => null }))

afterEach(cleanup)

describe('lista de ligas: canal desactivado', () => {
  it('dice «Canal desactivado» sólo en la que se podría pagar; la pagada y la pausada conservan lo suyo', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentLinks />
      </QueryClientProvider>,
    )
    await vi.waitFor(() => expect(screen.getByTestId('de-apagado')).toHaveTextContent('status.channelInactive'))
    expect(screen.getByTestId('de-prendido')).toHaveTextContent('status.active')
    expect(screen.getByTestId('pagada')).toHaveTextContent('status.used')
    expect(screen.getByTestId('pausada')).toHaveTextContent('status.paused')
  })
})
