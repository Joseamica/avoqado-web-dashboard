/**
 * Redondeo de efectivo (27-nov): el recibo digital enseña la venta exacta y, si el POS redondeó, el renglón «Redondeo» con su
 * signo (`dataSnapshot.payment.cashRoundingAmount`, pesos; ausente si es 0). Sin el campo, el recibo queda como siempre.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ModernReceiptDesign } from '@/components/receipts/ModernReceiptDesign'
import type { DigitalReceipt } from '@/types/receipt'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))

const recibo = (cashRoundingAmount?: number): DigitalReceipt =>
  ({
    id: 'r1',
    accessKey: 'abc',
    paymentId: 'pay_1',
    status: 'SENT',
    createdAt: '2026-11-27T18:00:00.000Z',
    dataSnapshot: {
      payment: {
        id: 'pay_1',
        amount: 39.92,
        tipAmount: 0,
        method: 'CASH',
        status: 'COMPLETED',
        createdAt: '2026-11-27T18:00:00.000Z',
        ...(cashRoundingAmount !== undefined ? { cashRoundingAmount } : {}),
      },
      venue: { id: 'v1', name: 'Un negocio', currency: 'MXN' },
      order: { id: 'o1', orderNumber: '7', subtotal: 39.92, taxAmount: 0, total: 39.92, items: [] },
    },
  }) as unknown as DigitalReceipt

describe('ModernReceiptDesign · redondeo de efectivo', () => {
  it('con redondeo: la venta exacta y el renglón «Redondeo +$0.08»', () => {
    render(<ModernReceiptDesign receipt={recibo(0.08)} showActions={false} />)
    expect(screen.getByText('receipt.labels.cashRounding')).toBeInTheDocument()
    expect(screen.getByText('+$0.08')).toBeInTheDocument()
    expect(screen.getAllByText('$39.92').length).toBeGreaterThan(0)
  })

  it('hacia abajo lleva el signo menos', () => {
    render(<ModernReceiptDesign receipt={recibo(-0.42)} showActions={false} />)
    expect(screen.getByText('−$0.42')).toBeInTheDocument()
  })

  it('sin el campo (o en 0) no sale el renglón', () => {
    const { unmount } = render(<ModernReceiptDesign receipt={recibo()} showActions={false} />)
    expect(screen.queryByText('receipt.labels.cashRounding')).not.toBeInTheDocument()
    unmount()
    render(<ModernReceiptDesign receipt={recibo(0)} showActions={false} />)
    expect(screen.queryByText('receipt.labels.cashRounding')).not.toBeInTheDocument()
  })
})
