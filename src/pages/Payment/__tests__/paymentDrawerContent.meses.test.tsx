/**
 * hz:4583764e:D3: el detalle que abre el dueño desde Pagos dice a cuántos meses sin intereses se cobró la tarjeta
 * (`processorData.installments`). De contado, o en un cobro de antes, la forma de pago queda igual que siempre.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import es from '@/locales/es/payment.json'

const m = vi.hoisted(() => ({ textos: {} as Record<string, unknown>, processorData: null as unknown }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (clave: string, valores: Record<string, unknown> = {}) => {
      const texto = clave.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], m.textos)
      return String(texto ?? valores.defaultValue ?? clave).replace(/{{(\w+)}}/g, (_, k: string) => String(valores[k]))
    },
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
      if (url.endsWith('/payments/p1'))
        return {
          data: {
            id: 'p1',
            amount: '450',
            tipAmount: '0',
            method: 'CREDIT_CARD',
            source: 'TPV',
            createdAt: '2026-12-23T18:00:00Z',
            processorData: m.processorData,
            order: { id: 'o1', discountAmount: '0', total: '450', items: [] },
          },
        }
      if (url.endsWith('/payments/p1/refunds')) return { data: { success: true, data: [] } }
      if (url.endsWith('/payments/p1/receipts')) return { data: [] }
      throw new Error(`GET inesperado: ${url}`)
    },
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'

const formaDePago = async (processorData: unknown) => {
  m.textos = es
  m.processorData = processorData
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  return (await screen.findByText(/Tarjeta de Crédito/)).textContent
}

describe('PaymentDrawerContent · meses sin intereses', () => {
  it('🔴 a 3 meses: va en la forma de pago, después de la tarjeta', async () => {
    expect(await formaDePago({ cardBrand: 'VISA', installments: 3 })).toBe('Tarjeta de Crédito · VISA · 3 meses sin intereses')
  })

  it.each([
    ['de contado', { cardBrand: 'VISA' }],
    ['un solo pago', { cardBrand: 'VISA', installments: 1 }],
  ])('%s: la forma de pago queda igual', async (_caso, processorData) => {
    expect(await formaDePago(processorData)).toBe('Tarjeta de Crédito · VISA')
  })
})
