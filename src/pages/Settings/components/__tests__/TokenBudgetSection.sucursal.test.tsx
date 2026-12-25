import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

// 🔴 hz:99e19f75:D21: «Tokens IA» enseña y cobra lo de la sucursal en pantalla, con la tarjeta predeterminada (no la primera de la lista).
const h = vi.hoisted(() => {
  const t = (k: string) => k
  return { estado: vi.fn(), compra: vi.fn(), i18n: { t, i18n: { language: 'es' } } }
})
vi.mock('react-i18next', async original => ({ ...(await original<object>()), useTranslation: () => h.i18n }))
vi.mock('@/api', () => ({
  default: {
    get: async () => ({
      data: {
        data: [
          { id: 'pm_nueva', card: { brand: 'visa', last4: '5556' }, isDefault: false },
          { id: 'pm_predeterminada', card: { brand: 'mastercard', last4: '4444' }, isDefault: true },
        ],
      },
    }),
  },
}))
vi.mock('@/services/chatService', async original => ({
  ...(await original<object>()),
  getTokenBudgetStatus: (...a: unknown[]) => h.estado(...a),
  purchaseTokens: (...a: unknown[]) => h.compra(...a),
}))

import { TokenBudgetSection } from '../TokenBudgetSection'

const saldo = (totalTokensPurchased: number) => ({
  freeTokensRemaining: 0, extraTokensBalance: 5, totalAvailable: 5, percentageUsed: 0, isInOverage: false, overageTokensUsed: 0, overageCost: 0,
  autoRechargeEnabled: false, autoRechargeThreshold: 1000, autoRechargeAmount: 10000, totalTokensPurchased, totalTokensUsed: 0, totalAmountSpent: 0,
  pricing: { pricePerThousandTokens: 0.6, currency: 'MXN', freeTokensPerMonth: 1000000 },
})
const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const pinta = (venueId: string) => (
  <QueryClientProvider client={cliente}>
    <TokenBudgetSection venueId={venueId} />
  </QueryClientProvider>
)

beforeEach(() => {
  h.estado.mockImplementation(async (venueId: string) => saldo(venueId === 'sur' ? 222000 : 111000))
  h.compra.mockResolvedValue({})
})

it('🔴 el saldo es el de la sucursal en pantalla, también al cambiar de sucursal sin recargar', async () => {
  const { rerender } = render(pinta('norte'))
  expect(await screen.findByText('111K')).toBeInTheDocument()
  rerender(pinta('sur'))
  expect(await screen.findByText('222K')).toBeInTheDocument()
  expect(screen.queryByText('111K')).not.toBeInTheDocument()
})

it('🔴 la compra va a esa sucursal, con la tarjeta predeterminada, que es la que enseña', async () => {
  render(pinta('sur'))
  await waitFor(() => expect(screen.getByText('tokenBudget.addFundsButton')).toBeEnabled())
  fireEvent.click(screen.getByText('tokenBudget.addFundsButton'))
  expect(await screen.findByText(/•••• 4444/)).toBeInTheDocument()
  fireEvent.click(screen.getByText('tokenBudget.addFunds.buyButton'))
  await waitFor(() => expect(h.compra).toHaveBeenCalledWith('sur', expect.any(Number), 'pm_predeterminada'))
})

it('🔴 dos toques seguidos en «Comprar» cobran una sola vez, y tras un error se puede volver a intentar', async () => {
  h.compra.mockReset().mockRejectedValueOnce(new Error('rechazada')).mockResolvedValue({})
  render(pinta('sur'))
  await waitFor(() => expect(screen.getByText('tokenBudget.addFundsButton')).toBeEnabled())
  fireEvent.click(screen.getByText('tokenBudget.addFundsButton'))
  const comprar = await screen.findByText('tokenBudget.addFunds.buyButton')
  act(() => {
    comprar.click()
    comprar.click()
  })
  await waitFor(() => expect(h.compra).toHaveBeenCalled())
  await act(() => new Promise(r => setTimeout(r, 50)))
  expect(h.compra).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('tokenBudget.addFunds.buyButton'))
  await waitFor(() => expect(h.compra).toHaveBeenCalledTimes(2))
})
