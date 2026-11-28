/**
 * Redondeo de efectivo (27-nov): en el detalle de la venta, cada pago en efectivo redondeado enseña su renglón «Redondeo de
 * efectivo» con signo, debajo de su importe exacto. Con 0 o sin el campo, nada nuevo.
 */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import { PaymentsSection } from '../PaymentsSection'

const pago = (over: Record<string, unknown>) => ({
  id: 'p1',
  amount: '39.92',
  tipAmount: '0',
  method: 'CASH',
  status: 'COMPLETED',
  createdAt: '2026-11-27T18:00:00.000Z',
  ...over,
})

const pintar = (payments: unknown[]) =>
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PaymentsSection
        order={{ id: 'o1', status: 'COMPLETED', paymentStatus: 'PAID', remainingBalance: 0, payments } as never}
        venueTimezone="America/Mexico_City"
      />
    </MemoryRouter>,
  )

describe('PaymentsSection · redondeo de efectivo', () => {
  it('el pago enseña su importe exacto y «Redondeo de efectivo +$0.08»', () => {
    pintar([pago({ cashRoundingAmount: '0.08' })])
    expect(screen.getByText('$39.92')).toBeInTheDocument()
    expect(screen.getByText('drawer.payments.cashRounding')).toBeInTheDocument()
    expect(screen.getByText('+$0.08')).toBeInTheDocument()
  })

  it('sin redondeo no sale el renglón', () => {
    pintar([pago({ cashRoundingAmount: '0.00' }), pago({ id: 'p2' })])
    expect(screen.queryByText('drawer.payments.cashRounding')).not.toBeInTheDocument()
  })
})
