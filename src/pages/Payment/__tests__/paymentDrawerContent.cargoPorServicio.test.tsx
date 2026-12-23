/**
 * hz:14c40593:D6 · El detalle de un cobro con cargo por servicio no enseñaba el renglón y los números no sumaban el TOTAL.
 * Cada renglón nuevo sólo sale si con él suma ESE cobro. Montos de ejemplo.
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

const SERVICIO = 'receipt.labels.serviceCharge'
const IVA = 'receipt.labels.addedTax'

const pago = (order: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id: 'p1',
  amount: '110',
  tipAmount: '0',
  method: 'CARD',
  source: 'POS',
  createdAt: '2026-12-22T18:00:00Z',
  order: {
    id: 'o1',
    source: 'AVOQADO_ANDROID',
    subtotal: '100',
    discountAmount: '0',
    taxAmount: '0',
    serviceChargeAmount: '10',
    total: '110',
    items: [],
    ...order,
  },
  ...over,
})

const importeDe = (etiqueta: string) => screen.queryByText(etiqueta)?.nextElementSibling?.textContent ?? null

async function pintar(payment: unknown) {
  m.payment = payment
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  await screen.findByText('Total')
  return {
    subtotal: importeDe('Subtotal'),
    descuento: importeDe('Descuento'),
    servicio: importeDe(SERVICIO),
    iva: importeDe(IVA),
    propina: importeDe('Propina'),
    total: importeDe('Total'),
  }
}

describe('PaymentDrawerContent · cargo por servicio e IVA agregado', () => {
  it('🔴 cobro completo con servicio: 100 + 10 = 110', async () => {
    expect(await pintar(pago({}))).toEqual({
      subtotal: '$100.00',
      descuento: null,
      servicio: '$10.00',
      iva: null,
      propina: '$0.00',
      total: '$110.00',
    })
  })

  it('🔴 con descuento y propina: 100 − 20 + 8 + 5 = 93', async () => {
    const visto = await pintar(pago({ discountAmount: '20', serviceChargeAmount: '8', total: '88' }, { amount: '88', tipAmount: '5' }))
    expect(visto).toEqual({ subtotal: '$100.00', descuento: '−$20.00', servicio: '$8.00', iva: null, propina: '$5.00', total: '$93.00' })
  })

  it('cobro de una PARTE de la venta: no se pinta nada nuevo', async () => {
    const visto = await pintar(pago({ taxAmount: '16', total: '126' }, { amount: '55' }))
    expect(visto).toMatchObject({ servicio: null, iva: null, total: '$55.00' })
  })

  // El importe se deja coincidiendo con la suma: es el tipo de cobro lo que lo excluye, no la cuenta.
  it('una devolución no pinta nada nuevo', async () => {
    const visto = await pintar(pago({}, { type: 'REFUND' }))
    expect(visto).toMatchObject({ servicio: null, iva: null, total: '$110.00' })
  })

  it('un pedido de app con serviceChargeAmount no pinta nada nuevo', async () => {
    const visto = await pintar(pago({ source: 'UBER_EATS', taxAmount: '0' }, { source: 'UBER_EATS' }))
    expect(visto).toMatchObject({ servicio: null, iva: null, total: '$110.00' })
  })

  it.each([undefined, null, '0'])('sin servicio (%s): queda como antes', async serviceChargeAmount => {
    const visto = await pintar(pago({ serviceChargeAmount, total: '100' }, { amount: '100' }))
    expect(visto).toMatchObject({ subtotal: '$100.00', servicio: null, iva: null, total: '$100.00' })
  })

  it('🔴 IVA aparte con servicio: 100 + 10 + 16 = 126, el impuesto después del servicio', async () => {
    const visto = await pintar(pago({ taxAmount: '16', total: '126' }, { amount: '126' }))
    expect(visto).toMatchObject({ servicio: '$10.00', iva: '$16.00', total: '$126.00' })
    expect(screen.getByText(SERVICIO).compareDocumentPosition(screen.getByText(IVA))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('🔴 IVA aparte sin servicio: 100 + 16 = 116', async () => {
    const visto = await pintar(pago({ serviceChargeAmount: '0', taxAmount: '16', total: '116' }, { amount: '116' }))
    expect(visto).toMatchObject({ servicio: null, iva: '$16.00', total: '$116.00' })
  })

  it('🔴 IVA incluido en el precio: sale el servicio, nunca el impuesto', async () => {
    const visto = await pintar(pago({ taxAmount: '13.79' }))
    expect(visto).toMatchObject({ servicio: '$10.00', iva: null, total: '$110.00' })
  })

  it('🔴 con redondeo de efectivo: los renglones suman la venta exacta y el redondeo queda debajo', async () => {
    const visto = await pintar(
      pago({ serviceChargeAmount: '9.92', total: '109.92' }, { amount: '109.92', method: 'CASH', cashRoundingAmount: '0.08' }),
    )
    expect(visto).toMatchObject({ servicio: '$9.92', total: '$109.92' })
    expect(importeDe('Efectivo')).toBe('$110.00')
  })
})
