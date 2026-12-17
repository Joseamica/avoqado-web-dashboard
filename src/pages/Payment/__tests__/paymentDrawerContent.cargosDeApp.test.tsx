/**
 * hz:fe3173c2:D2 · El detalle del pago de un pedido de Uber decía «Subtotal $194 · Total $199» sin explicar los $5: los cargos del
 * comercio (bolsa, envío propio) salen en su renglón, con el nombre de la factura. Montos de ejemplo.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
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

const pago = (order: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id: 'p1',
  amount: '199',
  tipAmount: '0',
  method: 'CARD',
  source: 'UBER_EATS',
  createdAt: '2026-12-17T18:00:00Z',
  order: {
    id: 'o1',
    source: 'UBER_EATS',
    subtotal: '194',
    discountAmount: '0',
    taxAmount: '0',
    tipAmount: '0',
    total: '199',
    items: [],
    ...order,
  },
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

const importeDe = (etiqueta: string) => screen.getByText(etiqueta).nextElementSibling?.textContent

beforeEach(() => {
  m.sheetProps = null
})

describe('PaymentDrawerContent · cargos de un pedido de app', () => {
  it('🔴 Uber $194 + $5 de bolsa: «Cargos del pedido a domicilio $5.00» entre el Subtotal y el Total de $199', async () => {
    m.payment = pago({ deliveryFeeAmount: '5' })
    pintar()
    await screen.findByText('Total')
    expect(importeDe('Subtotal')).toBe('$194.00')
    expect(importeDe('detail.deliveryFee')).toBe('$5.00')
    expect(importeDe('Total')).toBe('$199.00')
  })

  it('el descuento de un pedido de app es «Promoción de la app», no «Descuento» ni «Cortesía»', async () => {
    m.payment = pago({ deliveryFeeAmount: '5', discountAmount: '20', total: '179' }, { amount: '179' })
    pintar()
    await screen.findByText('Total')
    expect(importeDe('detail.appPromotion')).toBe('−$20.00')
    expect(importeDe('detail.deliveryFee')).toBe('$5.00')
  })

  it('🔴 Codex r1 #2: el pago original tras un retiro de la app (la orden ya cambió): no pinta un cargo que no suma con su total', async () => {
    // Cobró $205 ($200 + $5); después la app retiró $50 de comida y $2 de cargos: la orden dice $150 + $3 = $153.
    m.payment = pago({ subtotal: '150', deliveryFeeAmount: '5', total: '153' }, { amount: '205' })
    pintar()
    await screen.findByText('Total')
    expect(screen.queryByText('detail.deliveryFee')).not.toBeInTheDocument()
    expect(importeDe('Total')).toBe('$205.00')
  })

  it('🔴 Codex r2 #1: retiro que deja el mismo total con otros cargos: con un renglón retirado no pinta los cargos de hoy', async () => {
    // Cobró $200 − $52 + $5 = $153; tras el retiro la orden dice $150 + $3 = $153: suma igual, pero el cargo cobrado fue $5.
    m.payment = pago(
      { subtotal: '150', deliveryFeeAmount: '5', total: '153', items: [{ id: 'i1', removedAt: '2026-12-17T10:00:00Z' }] },
      { amount: '153' },
    )
    pintar()
    await screen.findByText('Total')
    expect(screen.queryByText('detail.deliveryFee')).not.toBeInTheDocument()
    expect(importeDe('Total')).toBe('$153.00')
  })

  it('🔴 Codex r3 #1: cargos que la app agregó DESPUÉS del cobro (no estaban en el pedido): el pago no los pinta', async () => {
    // Cobró $200 + $20 de propina. Un ajuste dejó la orden en $200 − $5 + $5 de cargos: suma igual, pero el cobro no llevaba cargos.
    m.payment = pago({ subtotal: '200', discountAmount: '5', deliveryFeeAmount: '0', total: '200' }, { amount: '200', tipAmount: '20' })
    pintar()
    await screen.findByText('Total')
    expect(screen.queryByText('detail.deliveryFee')).not.toBeInTheDocument()
  })

  it('una devolución de un pedido de Uber no pinta los cargos de la orden', async () => {
    m.payment = pago({ deliveryFeeAmount: '5' }, { amount: '-199', type: 'REFUND' })
    pintar()
    await screen.findByText('Total')
    expect(screen.queryByText('detail.deliveryFee')).not.toBeInTheDocument()
  })

  // Regresión: un cobro del POS sigue igual.
  it('un cobro del POS no enseña el renglón', async () => {
    m.payment = pago({ source: 'AVOQADO_ANDROID', deliveryFeeAmount: null, total: '199', subtotal: '199' }, { source: 'POS' })
    pintar()
    await screen.findByText('Total')
    expect(screen.queryByText('detail.deliveryFee')).not.toBeInTheDocument()
  })
})
