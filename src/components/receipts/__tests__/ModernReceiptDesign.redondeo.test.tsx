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
  /** El importe del mismo renglón que la etiqueta. */
  const importeDe = (etiqueta: string) => screen.getByText(etiqueta).closest('.justify-between')?.lastElementChild?.textContent

  it('🔴 Codex código r1 #7 · con redondeo: «Total $39.92», «Redondeo +$0.08» y «Pagado en efectivo $40.00»; nada dice «Total pagado»', () => {
    render(<ModernReceiptDesign receipt={recibo(0.08)} showActions={false} />)
    expect(importeDe('receipt.labels.total')).toBe('$39.92')
    expect(importeDe('receipt.labels.cashRounding')).toBe('+$0.08')
    expect(importeDe('receipt.labels.paidInCash')).toBe('$40.00')
    expect(screen.queryByText('receipt.labels.totalPaid')).not.toBeInTheDocument()
  })

  it('hacia abajo lleva el signo menos y lo pagado es menos que la venta', () => {
    render(<ModernReceiptDesign receipt={recibo(-0.42)} showActions={false} />)
    expect(importeDe('receipt.labels.total')).toBe('$39.92')
    expect(importeDe('receipt.labels.cashRounding')).toBe('−$0.42')
    expect(importeDe('receipt.labels.paidInCash')).toBe('$39.50')
  })

  it('sin el campo (o en 0) no sale el renglón', () => {
    const { unmount } = render(<ModernReceiptDesign receipt={recibo()} showActions={false} />)
    expect(screen.queryByText('receipt.labels.cashRounding')).not.toBeInTheDocument()
    expect(screen.queryByText('receipt.labels.paidInCash')).not.toBeInTheDocument()
    expect(importeDe('receipt.labels.totalPaid')).toBe('$39.92')
    unmount()
    render(<ModernReceiptDesign receipt={recibo(0)} showActions={false} />)
    expect(screen.queryByText('receipt.labels.cashRounding')).not.toBeInTheDocument()
  })
})
