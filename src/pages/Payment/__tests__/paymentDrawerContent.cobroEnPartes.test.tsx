/**
 * hz:14c40593:D9 · En un cobro en partes o en una devolución, la tarjeta de totales enseñaba el Subtotal y el Descuento de la venta entera
 * junto al total de ese cobro: no sumaban. Montos de ejemplo.
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

const m = vi.hoisted(() => ({ payment: null as any, puedeVerVentas: true }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string; total?: string }) =>
      opts?.total ? `${key} ${opts.total}` : (opts?.defaultValue ?? key),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Un negocio' }, fullBasePath: '/venues/un-negocio' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => m.puedeVerVentas, isLoading: false }) }))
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
import es from '@/locales/es/payment.json'
import en from '@/locales/en/payment.json'

const DE_ESTE_COBRO = 'detail.thisPaymentAmount'
const REEMBOLSADO = 'detail.refundedAmount'

const pago = (order: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id: 'p1',
  amount: '39.47',
  tipAmount: '0',
  method: 'CARD',
  source: 'POS',
  createdAt: '2026-12-22T18:00:00Z',
  order: {
    id: 'o1',
    source: 'AVOQADO_ANDROID',
    subtotal: '100.98',
    discountAmount: '43.76',
    taxAmount: '0',
    total: '57.22',
    items: [],
    ...order,
  },
  ...over,
})

const importeDe = (etiqueta: string) => screen.queryByText(etiqueta)?.nextElementSibling?.textContent ?? null

async function pintar(payment: unknown, puedeVerVentas = true) {
  m.payment = payment
  m.puedeVerVentas = puedeVerVentas
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
      </QueryClientProvider>
    </MemoryRouter>,
  )
  await screen.findByText('Total')
  return {
    subtotal: importeDe('Subtotal'),
    descuento: importeDe('Descuento'),
    deEsteCobro: importeDe(DE_ESTE_COBRO),
    reembolsado: importeDe(REEMBOLSADO),
    propina: importeDe('Propina'),
    total: importeDe('Total'),
  }
}

describe('PaymentDrawerContent · cobro en partes y devolución', () => {
  it('🔴 un cobro que es UNA PARTE de la venta: «Importe de este cobro» y la liga a la venta, sin Subtotal ni Descuento', async () => {
    expect(await pintar(pago({}))).toEqual({
      subtotal: null,
      descuento: null,
      deEsteCobro: '$39.47',
      reembolsado: null,
      propina: '$0.00',
      total: '$39.47',
    })
    expect(screen.getByRole('link', { name: 'detail.partOfSale $57.22' })).toHaveAttribute('href', '/venues/un-negocio/orders/o1')
  })

  it('🔴 la parte con propina: 39.47 + 5 = 44.47, contra el total de la venta que ya trae las propinas', async () => {
    const visto = await pintar(pago({ total: '62.22' }, { tipAmount: '5' }))
    expect(visto).toMatchObject({ deEsteCobro: '$39.47', propina: '$5.00', total: '$44.47' })
    expect(screen.getByText('detail.partOfSale $62.22')).toBeInTheDocument()
  })

  it('sin permiso de ver ventas: el texto se queda, sin liga', async () => {
    await pintar(pago({}), false)
    expect(screen.getByText('detail.partOfSale $57.22')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /detail\./ })).not.toBeInTheDocument()
  })

  it('🔴 una devolución: «Importe reembolsado» y «Reembolso de una venta», sin Subtotal ni Descuento', async () => {
    const visto = await pintar(
      pago({ subtotal: '130', discountAmount: '13', total: '117' }, { type: 'REFUND', amount: '-36', tipAmount: '0' }),
    )
    expect(visto).toMatchObject({ subtotal: null, descuento: null, deEsteCobro: null })
    expect(visto.reembolsado).toBe(visto.total)
    expect(visto.reembolsado).toContain('36.00')
    expect(screen.getByRole('link', { name: 'detail.refundOfSale $117.00' })).toBeInTheDocument()
  })

  it('el cobro completo queda como antes: Subtotal y Descuento, sin liga a la venta', async () => {
    const visto = await pintar(pago({}, { amount: '57.22' }))
    expect(visto).toMatchObject({ subtotal: '$100.98', descuento: '−$43.76', deEsteCobro: null, total: '$57.22' })
    expect(screen.queryByText(/detail\.(partOfSale|refundOfSale|theSale)/)).not.toBeInTheDocument()
  })

  it('el cobro que NO es parte pero tampoco suma (la venta cambió después): «Venta de», nunca «Parte de»', async () => {
    // Se cobró $205; después la venta quedó en $153.
    await pintar(pago({ subtotal: '153', discountAmount: '0', total: '153' }, { amount: '205' }))
    expect(screen.getByText('detail.theSale $153.00')).toBeInTheDocument()
    expect(screen.queryByText(/detail\.partOfSale/)).not.toBeInTheDocument()
  })

  it('los textos nuevos están donde la pantalla los busca (detail.*), en español y en inglés', () => {
    for (const clave of ['thisPaymentAmount', 'refundedAmount', 'partOfSale', 'refundOfSale', 'theSale'] as const) {
      expect((es.detail as Record<string, unknown>)[clave], clave).toEqual(expect.any(String))
      expect((en.detail as Record<string, unknown>)[clave], clave).toEqual(expect.any(String))
    }
  })

  it('🔴 una cortesía encima de un descuento en pesos (se guarda sin tope) sigue siendo un cobro completo, como en el recibo', async () => {
    const visto = await pintar(pago({ subtotal: '150', discountAmount: '160', total: '0' }, { amount: '0' }))
    expect(visto).toMatchObject({ subtotal: '$150.00', deEsteCobro: null, total: '$0.00' })
    expect(importeDe('Cortesía')).toBe('−$150.00')
  })

  it('un centavo de diferencia no es un cobro en partes (el SERVIDOR lo da por completo)', async () => {
    const visto = await pintar(pago({ subtotal: '21.35', discountAmount: '2.13', total: '19.22' }, { amount: '19.21' }))
    expect(visto).toMatchObject({ subtotal: '$21.35', descuento: '−$2.13', deEsteCobro: null })
  })

  it('un pago manual guarda el descuento contra monto + IVA: no se topa (100 − 110 + 16 = 6)', async () => {
    const visto = await pintar(
      pago({ source: 'DASHBOARD_MANUAL', subtotal: '100', discountAmount: '110', taxAmount: '16', total: '6' }, { amount: '6' }),
    )
    expect(visto).toMatchObject({ subtotal: '$100.00', descuento: '−$110.00', deEsteCobro: null, total: '$6.00' })
  })

  it('un cobro sin venta ligada queda como antes', async () => {
    const visto = await pintar({ ...pago({}), order: null })
    expect(visto).toMatchObject({ subtotal: '$39.47', deEsteCobro: null, total: '$39.47' })
  })
})
