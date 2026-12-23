/**
 * hz:b32ef103:D3 · Un canje equivocado del último crédito se corrige con «Ajustar» en el panel: el botón sale también en 0.
 * «Redimir» sigue escondido en 0, y en una compra vencida o reembolsada no sale ninguno.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreditItemBalance, CreditPackPurchase } from '@/types/creditPack'

const estables = vi.hoisted(() => ({ i18n: { t: (k: string) => k, i18n: { language: 'es' } } }))
const paquetes = vi.hoisted(() => ({ getPurchases: vi.fn(), redeemItem: vi.fn(), adjustBalance: vi.fn(), refundPurchase: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/creditPack.service', () => ({ default: paquetes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))

import CreditPackPurchasesTab from '../CreditPackPurchases'

const EN_UN_MES = new Date(Date.now() + 30 * 86_400_000).toISOString()
const AYER = new Date(Date.now() - 86_400_000).toISOString()
const saldo = (id: string, quedan: number, over: Partial<CreditItemBalance> = {}): CreditItemBalance => ({
  id,
  productId: id,
  product: { id, name: id, type: 'CLASS' },
  originalQuantity: 5,
  remainingQuantity: quedan,
  ...over,
})

async function botones(over: Partial<CreditPackPurchase>) {
  const compra: CreditPackPurchase = {
    id: 'c1',
    venueId: 'v1',
    customerId: 'cu1',
    customer: { id: 'cu1', firstName: 'Ana' },
    creditPackId: 'pk1',
    creditPack: { name: '5 clases' },
    purchasedAt: AYER,
    expiresAt: EN_UN_MES,
    status: 'EXHAUSTED',
    amountPaid: 500,
    itemBalances: [saldo('Yoga', 0)],
    createdAt: AYER,
    ...over,
  }
  paquetes.getPurchases.mockResolvedValue({ data: [compra], meta: { page: 1, limit: 20, total: 1, totalPages: 1 } })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CreditPackPurchasesTab />
    </QueryClientProvider>,
  )
  await screen.findByText('Ana')
  fireEvent.click(within(screen.getAllByRole('row')[1]).getAllByRole('button')[0])
  await screen.findByText('purchases.balances')
  return {
    redimir: screen.queryAllByRole('button', { name: /actions\.redeem/ }).length,
    ajustar: screen.queryAllByRole('button', { name: /actions\.adjust/ }).length,
  }
}

beforeEach(() => vi.clearAllMocks())

describe('«Ajustar» en un paquete en 0', () => {
  it('compra agotada con vigencia: sale «Ajustar» y no «Redimir»', async () => {
    expect(await botones({})).toEqual({ redimir: 0, ajustar: 1 })
  })

  it('compra agotada que no vence: igual', async () => {
    expect(await botones({ expiresAt: undefined })).toEqual({ redimir: 0, ajustar: 1 })
  })

  it('compra activa con un renglón en 0 y otro con saldo: «Ajustar» en los dos, «Redimir» sólo en el que tiene', async () => {
    expect(await botones({ status: 'ACTIVE', itemBalances: [saldo('Yoga', 0), saldo('Barre', 2)] })).toEqual({ redimir: 1, ajustar: 2 })
  })

  it('compra que ya venció pero sigue «Activa»: el renglón en 0 no saca botón; el que tiene saldo queda como siempre', async () => {
    const itemBalances = [saldo('Yoga', 0), saldo('Barre', 2)]
    expect(await botones({ status: 'ACTIVE', displayStatus: 'EXPIRED', expiresAt: AYER, itemBalances })).toEqual({ redimir: 1, ajustar: 1 })
    // hz:c222f6db:D4: su etiqueta dice lo que manda el SERVIDOR; los botones siguen con `status`.
    expect(screen.getByText('status.EXPIRED')).toBeInTheDocument()
  })

  it.each([
    ['agotada y ya vencida', { expiresAt: AYER }],
    ['vencida', { status: 'EXPIRED' as const, expiresAt: AYER }],
    ['reembolsada', { status: 'REFUNDED' as const }],
    ['Ilimitado en 0', { itemBalances: [saldo('Yoga', 0, { unlimited: true })] }],
  ])('%s: ningún botón', async (_, over) => {
    expect(await botones(over)).toEqual({ redimir: 0, ajustar: 0 })
  })
})

describe('«Ajustar» restando, tecla por tecla', () => {
  // Con `fireEvent.change` de un golpe no se veía: el campo volvía a 0 con el «-» solo, y «-3» acababa SUMANDO 3 (hz:cf6cbc51:D5).
  it('teclear «-3» manda -3, y con el campo vacío no se puede confirmar', async () => {
    paquetes.adjustBalance.mockResolvedValue(undefined)
    await botones({ status: 'ACTIVE', itemBalances: [saldo('Yoga', 5)] })
    fireEvent.click(screen.getByRole('button', { name: /actions\.adjust/ }))
    const ventana = within(await screen.findByRole('dialog'))
    const user = userEvent.setup()

    await user.type(ventana.getByRole('textbox'), 'Se le vendió de más')
    expect(ventana.getByRole('button', { name: 'adjust.confirm' })).toBeDisabled()

    await user.click(ventana.getByRole('spinbutton'))
    await user.keyboard('-3')
    expect(ventana.getByRole('spinbutton')).toHaveValue(-3)

    await user.click(ventana.getByRole('button', { name: 'adjust.confirm' }))
    expect(paquetes.adjustBalance.mock.calls[0][2]).toMatchObject({ quantity: -3, reason: 'Se le vendió de más' })
  })
})
