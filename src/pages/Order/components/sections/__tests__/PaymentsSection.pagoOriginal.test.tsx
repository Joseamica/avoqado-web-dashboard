/** hz:828283a6:D7 · la liga «Pago original» de un reembolso llevaba a «Acceso denegado» a quien no puede ver pagos. */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

const permisos = vi.hoisted(() => ({ lista: [] as string[] }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => permisos.lista.includes(p) }) }))

import { PaymentsSection } from '../PaymentsSection'

const abrirReembolso = (...lista: string[]) => {
  permisos.lista = lista
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PaymentsSection
        order={
          {
            id: 'o1',
            status: 'COMPLETED',
            payments: [{ id: 'r1', type: 'REFUND', amount: -50, originalPaymentId: 'pago1234567' }],
          } as never
        }
        venueTimezone="America/Mexico_City"
      />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByText('drawer.payments.showMore'))
}

describe('PaymentsSection · «Pago original» de un reembolso', () => {
  it('🔴 sin «Ver pagos y transacciones»: el folio se lee, sin liga', () => {
    abrirReembolso('orders:read')
    expect(screen.getByText('pago1234')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('con el permiso, la liga sigue abriendo ese pago', () => {
    abrirReembolso('orders:read', 'payments:read')
    expect(screen.getByRole('link', { name: 'pago1234' })).toHaveAttribute('href', '/payments/pago1234567')
  })
})
