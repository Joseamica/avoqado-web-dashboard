/**
 * Redondeo de efectivo (27-nov): el detalle que abre el dueño desde Pagos enseña la venta exacta, el redondeo con su signo y el
 * efectivo que entró al cajón; el reembolso sigue sobre la venta exacta (el redondeo se queda en la caja, límite declarado).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const m = vi.hoisted(() => ({ sheetProps: null as any, payment: null as any }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key,
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Un negocio' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('../IssueRefundSheet', () => ({
  IssueRefundSheet: (props: any) => {
    m.sheetProps = props
    return null
  },
}))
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

const pago = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  amount: '39.92',
  tipAmount: '0',
  method: 'CASH',
  source: 'POS',
  createdAt: '2026-11-27T18:00:00Z',
  order: { id: 'o1', discountAmount: '0', total: '39.92', items: [] },
  ...over,
})

function pintar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
}

/** El importe del renglón de totales con esa etiqueta. */
const importeDe = (etiqueta: string) => screen.getByText(etiqueta).nextElementSibling?.textContent

beforeEach(() => {
  m.sheetProps = null
})

describe('PaymentDrawerContent · redondeo de efectivo', () => {
  it('🔴 cobro 39.92 con +0.08: venta $39.92, «Redondeo de efectivo +$0.08», «Efectivo $40.00» y el reembolso ofrece 39.92', async () => {
    m.payment = pago({ cashRoundingAmount: '0.08' })
    pintar()
    await screen.findByText('Redondeo de efectivo')
    expect(importeDe('Total')).toBe('$39.92')
    expect(importeDe('Redondeo de efectivo')).toBe('+$0.08')
    expect(importeDe('Efectivo')).toBe('$40.00')
    // El encabezado dice lo que entró al cajón, no la venta exacta (Codex código r2 #5).
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('$40.00 pagado')
    await waitFor(() => expect(m.sheetProps?.maxRefundable).toBe(39.92))
    expect(m.sheetProps.remainingSaleAmount).toBe(39.92)
  })

  it('sin el campo (o en 0) queda como hoy: sin renglón de redondeo ni de efectivo', async () => {
    m.payment = pago({ cashRoundingAmount: '0' })
    pintar()
    await screen.findByText('Total')
    expect(screen.queryByText('Redondeo de efectivo')).not.toBeInTheDocument()
    expect(screen.queryByText('Efectivo')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('$39.92 pagado')
  })
})
