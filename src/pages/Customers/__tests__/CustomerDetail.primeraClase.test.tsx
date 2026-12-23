/**
 * Vigencia desde la primera clase (hz:79185340:D6): en la ficha de la clienta, una compra ya hecha y sin reservar dice
 * «Empieza en su primera clase · 30 días» (también en su renglón Ilimitado), nunca «Sin expiración» ni «vence el undefined».
 * Con una reserva, la fecha de siempre; una compra normal o de un SERVIDOR viejo se ve como hoy.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreditPackPurchase } from '@/types/creditPack'

const estables = vi.hoisted(() => ({
  i18n: {
    // `t` pega los valores con «:» para poder buscar el texto y sus números en la pantalla.
    t: (k: string, o?: Record<string, unknown> | string) =>
      typeof o === 'object' ? [k, ...Object.entries(o).flatMap(([c, v]) => (c === 'defaultValue' ? [] : [String(v)]))].join(':') : k,
    i18n: { language: 'es' },
  },
}))
const servicios = vi.hoisted(() => ({
  cliente: { getCustomer: vi.fn(), getCustomerGroups: vi.fn(), deleteCustomer: vi.fn() },
  lealtad: { getCustomerTransactions: vi.fn(), getConfig: vi.fn(), adjustPoints: vi.fn() },
  paquetes: { getCustomerPurchases: vi.fn() },
}))

vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))
vi.mock('@/services/customer.service', () => ({ default: servicios.cliente }))
vi.mock('@/services/loyalty.service', () => ({ default: servicios.lealtad }))
vi.mock('@/services/creditPack.service', () => ({ default: servicios.paquetes }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio', venue: { id: 'v1', currency: 'MXN' } }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => `F(${d})` }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/pages/Customers/components/CustomerForm', () => ({ default: () => null }))
vi.mock('@/pages/Customers/components/ReferralCard', () => ({ default: () => null }))
vi.mock('@/pages/Customers/components/WalletPassCard', () => ({ default: () => null }))
vi.mock('@/pages/Customers/components/StampCardSection', () => ({ StampCardSection: () => null }))
vi.mock('@/pages/Customers/components/StoreCreditSection', () => ({ StoreCreditSection: () => null }))

import CustomerDetail from '../CustomerDetail'

const VENCE = '2027-02-11T05:59:59.999Z'

const compra = (over: Partial<CreditPackPurchase>): CreditPackPurchase => ({
  id: 'c1',
  venueId: 'v1',
  customerId: 'cu1',
  customer: { id: 'cu1', firstName: 'Ana', lastName: 'López' },
  creditPackId: 'pk1',
  creditPack: { name: 'Paquete 10' },
  purchasedAt: '2027-01-02T06:00:00.000Z',
  expiresAt: null,
  status: 'ACTIVE',
  amountPaid: 1000,
  itemBalances: [
    { id: 'b1', productId: 'p1', product: { id: 'p1', name: 'Lagree', type: 'CLASS' }, originalQuantity: 10, remainingQuantity: 10 },
  ],
  createdAt: '2027-01-02T06:00:00.000Z',
  ...over,
})

const saldoIlimitado = {
  id: 'b-ilim',
  productId: 'p2',
  product: { id: 'p2', name: 'Barre', type: 'CLASS' },
  originalQuantity: 99999,
  remainingQuantity: 99999,
  unlimited: true,
}

async function abrirCreditos(purchases: CreditPackPurchase[], total = purchases.length) {
  servicios.paquetes.getCustomerPurchases.mockResolvedValue({ purchases, total })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter initialEntries={['/clientes/cu1']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/clientes/:customerId" element={<CustomerDetail />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  )
  const pestana = await screen.findByRole('tab', { name: /detail\.tabs\.credits/ })
  await userEvent.setup().click(pestana)
  await screen.findByText(purchases[0].creditPack.name)
}
const tarjeta = (nombre: string) => screen.getByText(nombre).closest('.border.rounded-lg') as HTMLElement

beforeEach(() => {
  servicios.cliente.getCustomer.mockResolvedValue({
    id: 'cu1',
    firstName: 'Ana',
    lastName: 'López',
    createdAt: '2026-01-01T00:00:00.000Z',
    loyaltyPoints: 0,
    orders: [],
  })
  servicios.cliente.getCustomerGroups.mockResolvedValue({ data: [] })
  servicios.lealtad.getCustomerTransactions.mockResolvedValue({ data: [] })
  servicios.lealtad.getConfig.mockResolvedValue(null)
})

describe('Ficha de la clienta · vigencia de un paquete', () => {
  it('sin estrenar dice «Empieza en su primera clase · 30 días», no «Sin expiración»', async () => {
    await abrirCreditos([compra({ daysFromFirstClass: 30, expiresAt: null })])
    expect(screen.getByText('detail.credits.notStarted:30')).toBeInTheDocument()
    expect(screen.queryByText('detail.credits.noExpiry')).not.toBeInTheDocument()
  })

  it('hz:05efe1a4:D2 · una de citas dice «primera cita» y una de las dos cosas «primera clase o cita», también en su Ilimitado', async () => {
    const facial = { ...saldoIlimitado, product: { id: 'p3', name: 'Facial', type: 'APPOINTMENTS_SERVICE' } }
    const sinFecha = { daysFromFirstClass: 30, expiresAt: null }
    await abrirCreditos([
      compra({ ...sinFecha, creditPack: { name: 'Faciales' }, itemBalances: [facial] }),
      compra({ ...sinFecha, id: 'c2', creditPack: { name: 'De todo' }, itemBalances: [facial, { ...saldoIlimitado, id: 'b2' }] }),
    ])
    for (const llave of ['detail.credits.notStarted', 'unlimited.notStarted']) {
      expect(within(tarjeta('Faciales')).getByText(`${llave}:30:cita`)).toBeInTheDocument()
      expect(within(tarjeta('De todo')).getAllByText(`${llave}:30:mixto`)[0]).toBeInTheDocument()
    }
  })

  it('una compra reembolsada que nunca se estrenó no dice «Empieza en su primera clase»', async () => {
    await abrirCreditos([compra({ daysFromFirstClass: 30, expiresAt: null, status: 'REFUNDED' })])
    expect(screen.queryByText(/notStarted/)).not.toBeInTheDocument()
    expect(screen.getByText('detail.credits.noExpiry')).toBeInTheDocument()
  })

  it('con una reserva dice la fecha de siempre', async () => {
    await abrirCreditos([compra({ daysFromFirstClass: 30, expiresAt: VENCE })])
    expect(screen.getByText(`detail.credits.expires:F(${VENCE})`)).toBeInTheDocument()
    expect(screen.queryByText(/notStarted/)).not.toBeInTheDocument()
  })

  it('una compra normal, o de un SERVIDOR viejo, se ve como hoy', async () => {
    await abrirCreditos([
      compra({ expiresAt: null, creditPack: { name: 'Normal' } }),
      compra({ id: 'c2', expiresAt: VENCE, creditPack: { name: 'Vieja' } }),
    ])
    expect(within(tarjeta('Normal')).getByText('detail.credits.noExpiry')).toBeInTheDocument()
    expect(within(tarjeta('Vieja')).getByText(`detail.credits.expires:F(${VENCE})`)).toBeInTheDocument()
    expect(screen.queryByText(/notStarted/)).not.toBeInTheDocument()
  })

  it('un Ilimitado sin estrenar dice «Ilimitado · empieza en su primera clase · 30 días», nunca 99,999', async () => {
    await abrirCreditos([compra({ daysFromFirstClass: 30, expiresAt: null, itemBalances: [saldoIlimitado] })])
    await waitFor(() => expect(screen.getByText('unlimited.notStarted:30')).toBeInTheDocument())
    expect(screen.queryByText(/unlimited\.active/)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/99999|99,999/)
  })

  it('un Ilimitado ya estrenado sigue diciendo «vence el …»', async () => {
    await abrirCreditos([
      compra({ daysFromFirstClass: 30, expiresAt: VENCE, itemBalances: [{ ...saldoIlimitado, remainingQuantity: 99998 }] }),
    ])
    expect(await screen.findByText(`unlimited.active:F(${VENCE}):1`)).toBeInTheDocument()
  })
})

// hz:c417f868:D1: la ficha trae las 20 más nuevas y no decía que había más.
describe('Ficha de la clienta · más compras de las que se ven', () => {
  it('la pestaña cuenta todas y abajo dice cuántas se muestran', async () => {
    await abrirCreditos([compra({})], 23)
    expect(screen.getByRole('tab', { name: /detail\.tabs\.credits/ })).toHaveTextContent('23')
    expect(screen.getByText(/detail\.credits\.showingNewest/)).toBeInTheDocument()
  })

  it('si están todas, no dice nada', async () => {
    await abrirCreditos([compra({})])
    expect(screen.queryByText(/showingNewest/)).not.toBeInTheDocument()
  })
})
