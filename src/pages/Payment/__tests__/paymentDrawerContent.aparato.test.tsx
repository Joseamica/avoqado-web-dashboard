/**
 * hz:6e9bf65f:D3: la ficha del cobro dice el aparato que manda el SERVIDOR (`device`), como la columna «Aparato» de la lista.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const m = vi.hoisted(() => ({ payment: null as any }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Un negocio' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('../IssueRefundSheet', () => ({ IssueRefundSheet: () => null }))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/payments/p1')) return { data: m.payment }
      if (url.endsWith('/payments/p1/refunds')) return { data: { success: true, data: [] } }
      if (url.endsWith('/payments/p1/receipts')) return { data: [] }
      throw new Error(`GET inesperado: ${url}`)
    },
    post: async () => ({ data: {} }),
    put: async () => ({ data: {} }),
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'

function pintar(device: unknown) {
  m.payment = {
    id: 'p1',
    amount: '10',
    tipAmount: '0',
    method: 'CASH',
    source: 'POS',
    createdAt: '2026-12-23T18:00:00Z',
    order: { id: 'o1', discountAmount: '0', total: '10', items: [] },
    device,
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
}

describe('PaymentDrawerContent · aparato', () => {
  it('🔴 con aparato: dice su nombre', async () => {
    pintar({ id: 't1', name: 'PAX Barra' })
    expect(await screen.findByText('PAX Barra')).toBeInTheDocument()
    expect(screen.queryByText('Sin dispositivo')).not.toBeInTheDocument()
  })

  it('terminal trasladada (sin nombre): «Sin dispositivo», como la lista', async () => {
    pintar({ id: 't1', name: null })
    expect(await screen.findByText('Sin dispositivo')).toBeInTheDocument()
  })
})
