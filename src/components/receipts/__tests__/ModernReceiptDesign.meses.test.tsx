/**
 * hz:4583764e:D3: el recibo digital de una tarjeta a meses sin intereses dice a cuántos. El SERVIDOR lo congela en
 * `dataSnapshot.payment.installments`; un cobro de contado o un recibo viejo no lo trae, y no se dice nada.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ModernReceiptDesign } from '@/components/receipts/ModernReceiptDesign'
import en from '@/locales/en/payment.json'
import es from '@/locales/es/payment.json'
import type { DigitalReceipt } from '@/types/receipt'

const m = vi.hoisted(() => ({ textos: {} as Record<string, unknown> }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (clave: string, valores: Record<string, unknown> = {}) => {
      const texto = clave.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], m.textos)
      return String(texto ?? clave).replace(/{{(\w+)}}/g, (_, k: string) => String(valores[k]))
    },
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const pintar = (payment: Record<string, unknown>, textos: Record<string, unknown> = es) => {
  m.textos = textos
  return render(
    <ModernReceiptDesign
      showActions={false}
      receipt={
        {
          id: 'r1',
          accessKey: 'abc',
          paymentId: 'pay_1',
          status: 'SENT',
          createdAt: '2026-12-23T18:00:00.000Z',
          dataSnapshot: {
            payment: {
              id: 'pay_1',
              amount: 450,
              tipAmount: 0,
              status: 'COMPLETED',
              createdAt: '2026-12-23T18:00:00.000Z',
              method: 'CREDIT_CARD',
              ...payment,
            },
            venue: { id: 'v1', name: 'Un negocio', currency: 'MXN' },
            order: { id: 'o1', orderNumber: '7', subtotal: 450, taxAmount: 0, total: 450, items: [] },
          },
        } as unknown as DigitalReceipt
      }
    />,
  )
}

describe('ModernReceiptDesign · meses sin intereses', () => {
  it('🔴 a 3 meses: lo dice junto a la forma de pago', () => {
    pintar({ installments: 3 })
    expect(screen.getByText('3 meses sin intereses')).toBeInTheDocument()
  })

  it('en inglés también', () => {
    pintar({ installments: 12 }, en)
    expect(screen.getByText('12 monthly payments, interest-free')).toBeInTheDocument()
  })

  it('de contado, o un recibo de antes: no dice nada de meses', () => {
    pintar({})
    expect(screen.queryByText(/meses/)).not.toBeInTheDocument()
  })
})
