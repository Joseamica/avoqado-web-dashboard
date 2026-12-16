/**
 * hz:86fd7984:D1: el recibo digital de una venta pagada con tarjeta de regalo decía «OTHER». El SERVIDOR congela el nombre de la forma
 * de pago en `dataSnapshot.payment.tenderLabel`; un recibo viejo no lo trae y dice «Otro método».
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ModernReceiptDesign } from '@/components/receipts/ModernReceiptDesign'
import type { DigitalReceipt } from '@/types/receipt'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const pintar = (payment: Record<string, unknown>) =>
  render(
    <ModernReceiptDesign
      showActions={false}
      receipt={
        {
          id: 'r1',
          accessKey: 'abc',
          paymentId: 'pay_1',
          status: 'SENT',
          createdAt: '2026-12-15T18:00:00.000Z',
          dataSnapshot: {
            payment: { id: 'pay_1', amount: 50, tipAmount: 0, status: 'COMPLETED', createdAt: '2026-12-15T18:00:00.000Z', ...payment },
            venue: { id: 'v1', name: 'Un negocio', currency: 'MXN' },
            order: { id: 'o1', orderNumber: '7', subtotal: 50, taxAmount: 0, total: 50, items: [] },
          },
        } as unknown as DigitalReceipt
      }
    />,
  )

describe('ModernReceiptDesign · forma de pago', () => {
  it('🔴 con nombre, el cliente lee con qué pagó', () => {
    pintar({ method: 'OTHER', tenderLabel: 'Tarjeta de regalo' })
    expect(screen.getByText(/Tarjeta de regalo/)).toBeInTheDocument()
    expect(screen.queryByText(/OTHER/)).not.toBeInTheDocument()
  })

  it('🔴 un recibo viejo, sin nombre, dice «Otro método»', () => {
    pintar({ method: 'OTHER' })
    expect(screen.getByText(/receipt\.methods\.OTHER/)).toBeInTheDocument()
  })

  it('un método que el recibo no conoce tampoco sale como código en inglés', () => {
    pintar({ method: 'ALGO_NUEVO' })
    expect(screen.queryByText(/ALGO_NUEVO/)).not.toBeInTheDocument()
  })

  it('regresión: efectivo y tarjeta quedan igual', () => {
    const { unmount } = pintar({ method: 'CASH' })
    expect(screen.getByText(/receipt\.methods\.CASH/)).toBeInTheDocument()
    unmount()
    pintar({ method: 'CREDIT_CARD', maskedPan: '411111******1234' })
    expect(screen.getByText(/receipt\.methods\.CREDIT_CARD •••• 1234/)).toBeInTheDocument()
  })
})
