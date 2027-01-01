/**
 * hz:15ec4b14:D24: el dueño abre un cobro con tarjeta y ve cuánto le descontaron de comisión y cuánto llega a su banco. La regla es la de
 * `aBancos` (la misma de «Comisiones» en Reportes); aquí se prueba qué renglones salen y cuáles no.
 */
import { describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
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

const pago = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  amount: '100',
  tipAmount: '10',
  method: 'CREDIT_CARD',
  status: 'COMPLETED',
  type: 'REGULAR',
  source: 'TPV',
  fundsFlow: 'AVOQADO_PROCESSED',
  merchantAccountId: 'ma1',
  // Como llega a un dueño: sin lo que le cuesta a Avoqado ni lo que gana.
  transactionCost: { venueChargeAmount: '2.5', venueFixedFee: '0.5' },
  createdAt: '2026-12-30T18:00:00Z',
  order: { id: 'o1', discountAmount: '0', subtotal: '100', total: '100', items: [] },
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

const abrir = async (over: Record<string, unknown> = {}) => {
  m.payment = pago(over)
  pintar()
  await screen.findAllByRole('heading', { level: 2 }) // lo que falló no trae «Total» (hz:2949dded:D4)
}
const nadaDeComision = () => {
  for (const llave of ['detail.cardFee', 'detail.cardFeeReturned', 'detail.toYourBank', 'detail.fromYourBank'])
    expect(screen.queryByText(llave)).not.toBeInTheDocument()
}

describe('PaymentDrawerContent · comisión de la tarjeta', () => {
  it('🔴 cobro con tarjeta en la terminal: comisión y lo que llega al banco', async () => {
    await abrir()
    expect(importeDe('Total')).toBe('$110.00')
    expect(importeDe('detail.cardFee')).toBe('−$3.00')
    expect(importeDe('detail.toYourBank')).toBe('$107.00')
  })

  it('la comisión va al centavo y los tres renglones cuadran', async () => {
    await abrir({ transactionCost: { venueChargeAmount: '0.875', venueFixedFee: '0' } })
    expect(importeDe('detail.cardFee')).toBe('−$0.88')
    expect(importeDe('detail.toYourBank')).toBe('$109.12')
  })

  it('reembolso hecho en la terminal: la comisión regresa y el resto se descuenta del banco', async () => {
    await abrir({
      type: 'REFUND',
      processor: 'TBD',
      amount: '-100',
      tipAmount: '-10',
      transactionCost: { venueChargeAmount: '-3', venueFixedFee: '0' },
    })
    expect(importeDe('detail.cardFeeReturned')).toBe('+$3.00')
    expect(importeDe('detail.fromYourBank')).toBe('−$107.00')
    expect(screen.queryByText('detail.cardFee')).not.toBeInTheDocument()
  })

  it('con la comisión ya calculada se dice, aunque sea $0 o se lleve todo el cobro', async () => {
    await abrir({ transactionCost: { venueChargeAmount: '0.003', venueFixedFee: '0' } })
    expect(importeDe('detail.cardFee')).toBe('$0.00')
    expect(importeDe('detail.toYourBank')).toBe('$110.00')
    cleanup()
    await abrir({ amount: '4.12', tipAmount: '0', transactionCost: { venueChargeAmount: '0.1236', venueFixedFee: '4' } })
    expect(importeDe('detail.cardFee')).toBe('−$4.12')
    expect(importeDe('detail.toYourBank')).toBe('$0.00')
  })

  it('si la comisión pasa del cobro, el dinero va al revés y el texto también', async () => {
    const costo = { venueChargeAmount: '0.12', venueFixedFee: '4' }
    await abrir({ amount: '4', tipAmount: '0', transactionCost: costo })
    expect(importeDe('detail.fromYourBank')).toBe('−$0.12')
    cleanup()
    const alReves = { venueChargeAmount: '-0.12', venueFixedFee: '-4' }
    await abrir({ type: 'REFUND', processor: 'TBD', amount: '-4', tipAmount: '0', transactionCost: alReves })
    expect(importeDe('detail.toYourBank')).toBe('$0.12')
    cleanup()
    // En decimales de la computadora 4.10 + 0.02 − 4.12 no da cero exacto: nunca «-$0.00».
    await abrir({ amount: '4.10', tipAmount: '0.02', transactionCost: costo })
    expect(importeDe('detail.toYourBank')).toBe('$0.00')
  })

  // Los dos textos siguen al signo del dinero, en cobro y en reembolso (una tarifa corregida después puede voltear la comisión).
  it.each([
    ['REGULAR', '100', '3', 'cardFee', '−$3.00', 'toYourBank', '$97.00'],
    ['REGULAR', '100', '-3', 'cardFeeReturned', '+$3.00', 'toYourBank', '$103.00'],
    ['REGULAR', '100', '103', 'cardFee', '−$103.00', 'fromYourBank', '−$3.00'],
    ['REFUND', '-100', '-3', 'cardFeeReturned', '+$3.00', 'fromYourBank', '−$97.00'],
    ['REFUND', '-100', '1', 'cardFee', '−$1.00', 'fromYourBank', '−$101.00'],
    ['REFUND', '-100', '-103', 'cardFeeReturned', '+$103.00', 'toYourBank', '$3.00'],
    ['REFUND', '-100', '0', 'cardFeeReturned', '$0.00', 'fromYourBank', '−$100.00'],
  ])('%s de %s con comisión de %s', async (type, amount, cargo, comision, importe, banco, neto) => {
    await abrir({ type, processor: 'TBD', amount, tipAmount: '0', transactionCost: { venueChargeAmount: cargo, venueFixedFee: '0' } })
    expect(importeDe(`detail.${comision}`)).toBe(importe)
    expect(importeDe(`detail.${banco}`)).toBe(neto)
  })

  it.each([
    // «Emitir reembolso» del panel y del POS sólo se anota: el banco no movió nada, aunque el SERVIDOR le calcule su comisión.
    [
      'reembolso que sólo se anotó',
      {
        type: 'REFUND',
        processor: 'dashboard',
        amount: '-50',
        tipAmount: '0',
        transactionCost: { venueChargeAmount: '-1.5', venueFixedFee: '0' },
      },
    ],
    ['cobro en línea al que se le calculó un costo', { ecommerceMerchantId: 'em1' }],
    ['transferencia con comercio y costo', { method: 'BANK_TRANSFER', fundsFlow: null }],
    ['efectivo', { method: 'CASH', fundsFlow: 'CASH_DRAWER', merchantAccountId: null, transactionCost: null }],
    [
      'reembolso en efectivo de un cobro con tarjeta',
      { type: 'REFUND', method: 'CASH', fundsFlow: 'CASH_DRAWER', amount: '-100', tipAmount: '0' },
    ],
    ['tarjeta cuya comisión todavía se calcula: no dice $0', { transactionCost: null }],
    // `feeAmount` es sólo la parte de Avoqado: la de Stripe o Mercado Pago la ve en su cuenta, así que «llega a tu banco» sería falso.
    ['cobro en línea', { merchantAccountId: null, ecommerceMerchantId: 'em1', feeAmount: '1.16', transactionCost: null }],
    ['tarjeta que no se cobró', { status: 'FAILED' }],
  ])('%s: sin renglones de comisión', async (_caso, over) => {
    await abrir(over)
    nadaDeComision()
  })
})
