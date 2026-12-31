/**
 * hz:2949dded:D4 · El detalle de un cobro que falló decía «$500 pagado», y el de un reembolso que falló, «$250 reembolsado». Montos de ejemplo.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const m = vi.hoisted(() => ({ payment: null as any, refunds: [] as any[] }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string; amount?: string }) =>
      opts?.amount ? `${key} ${opts.amount}` : (opts?.defaultValue ?? key),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Un negocio' }, fullBasePath: '/venues/un-negocio' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('../IssueRefundSheet', () => ({ IssueRefundSheet: () => null }))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/payments/p1')) return { data: m.payment }
      if (url.endsWith('/payments/p1/refunds')) return { data: { success: true, data: m.refunds } }
      if (url.endsWith('/payments/p1/receipts')) return { data: [{ id: 'd1', accessKey: 'llave-1234' }] }
      throw new Error(`GET inesperado: ${url}`)
    },
    post: async () => ({ data: {} }),
    put: async () => ({ data: {} }),
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'
import es from '@/locales/es/payment.json'
import en from '@/locales/en/payment.json'

afterEach(cleanup)

const pago = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  amount: '500',
  tipAmount: '0',
  method: 'CASH',
  source: 'POS',
  status: 'COMPLETED',
  type: 'REGULAR',
  createdAt: '2026-12-22T18:00:00Z',
  order: { id: 'o1', subtotal: '500', discountAmount: '0', taxAmount: '0', total: '500', items: [] },
  ...over,
})
const reembolso = (status: string) => ({
  id: `r-${status}`,
  amount: -250,
  saleAmount: -250,
  tipAmount: 0,
  status,
  method: 'CASH',
  createdAt: '2026-12-22T19:00:00Z',
  processorData: {},
})

async function pintar(payment: unknown, refunds: unknown[] = []) {
  m.payment = payment
  m.refunds = refunds as any[]
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findAllByRole('heading', { level: 2 })
}
const titulos = () => screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
async function emitirReembolso() {
  const boton = screen.getAllByRole('button').find(b => b.getAttribute('aria-haspopup') === 'menu')!
  fireEvent.keyDown(boton, { key: 'Enter' })
  return screen.findByRole('menuitem', { name: 'Emitir reembolso' })
}

it('🔴 un cobro que falló: lo dice, dice que no suma, y no se puede reembolsar', async () => {
  await pintar(pago({ status: 'FAILED' }))
  expect(titulos()).toEqual(['detail.failed.payment $500.00'])
  expect(screen.getByText('detail.failed.notCounted')).toBeInTheDocument()
  // Ni el desglose (salía «Total $500») ni el ticket, que diría «Total pagado».
  expect(screen.queryByText('Total')).toBeNull()
  expect(screen.queryByText(/Ticket n/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Enviar ticket' })).toBeDisabled()
  expect(await emitirReembolso()).toHaveAttribute('data-disabled')
})

it('🔴 un reembolso que falló, abierto solo: nunca «reembolsado»', async () => {
  await pintar(pago({ status: 'FAILED', type: 'REFUND', amount: '-250' }))
  expect(titulos()).toEqual(['detail.failed.refund $250.00'])
  expect(screen.queryByText(/reembolsado/i)).toBeNull()
  expect(screen.queryByText('detail.refundedAmount')).toBeNull()
  expect(screen.queryByText('Total')).toBeNull()
  expect(screen.queryByText(/-\$/)).toBeNull()
})

it('🔴 en el cobro original, la devolución que falló no se pinta como hecha y la buena sí', async () => {
  await pintar(pago(), [reembolso('FAILED'), reembolso('COMPLETED')])
  await screen.findByText('detail.failed.refund $250.00')
  expect(titulos()).toEqual(['detail.failed.refund $250.00', '$250.00 reembolsado', '$500.00 pagado'])
  expect(screen.getAllByText('detail.failed.notCounted')).toHaveLength(1)
  expect(screen.getAllByText('Total')).toHaveLength(2) // el reembolso bueno y el cobro
  expect(await screen.findByText(/Ticket n/)).toBeInTheDocument()
  expect(await emitirReembolso()).not.toHaveAttribute('data-disabled')
})

it('los textos están donde la pantalla los busca, en español y en inglés', () => {
  for (const idioma of [es, en]) {
    expect(idioma.detail.failed).toEqual({
      payment: expect.stringContaining('{{amount}}'),
      refund: expect.stringContaining('{{amount}}'),
      notCounted: expect.any(String),
      venue: expect.any(String),
      customer: expect.any(String),
    })
    expect(idioma.statuses.failed).toEqual(expect.any(String))
    expect(idioma.types.refundFailed).toEqual(expect.any(String))
  }
})
