// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

// hz:ca384958:D3: un combo sólo se canjea en la caja al cobrar. El panel lo dice y no ofrece un «Aplicar» que el servidor rechaza.
const m = vi.hoisted(() => ({ premios: [] as unknown[] }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/services/walletCard.service', () => ({
  stampCardService: { getStatus: async () => ({ rewardsToClaim: m.premios }), redeem: vi.fn() },
}))

import { StampRewardsSection } from '@/pages/Order/components/StampRewardsSection'

const pinta = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <StampRewardsSection order={{ id: 'o1', paymentStatus: 'PENDING', orderCustomers: [{ isPrimary: true, customerId: 'c1' }] } as never} />
    </QueryClientProvider>,
  )

describe('Premios por cobrar en el detalle de la venta', () => {
  it('un combo dice que se canjea en la caja y no trae «Aplicar»; el de una parte sí', async () => {
    m.premios = [
      { id: 'r1', rewardLabel: 'Bebida + Flan', createdAt: '2026-12-09', onlyAtCheckout: true },
      { id: 'r2', rewardLabel: 'Café gratis', createdAt: '2026-12-09', onlyAtCheckout: false },
      { id: 'r3', rewardLabel: 'Premio de un servidor anterior', createdAt: '2026-12-09' },
    ]
    pinta()
    await waitFor(() => expect(screen.getByText('Bebida + Flan')).toBeTruthy())
    expect(screen.getAllByText('card.redeem.onlyAtCheckout')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'card.redeem.action' })).toHaveLength(2)
  })
})
