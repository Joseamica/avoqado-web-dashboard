/** hz:2949dded:D4 · en el detalle de la venta, un cobro o un reembolso que falló se veía como bueno y su estado salía en inglés («FAILED»). */
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: { defaultValue?: string }) => o?.defaultValue ?? key }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))

import { buildOrderActivity } from '@/utils/orderActivity'
import en from '@/locales/en/orders.json'
import es from '@/locales/es/orders.json'
import { PaymentsSection } from '../PaymentsSection'

const createdAt = '2026-12-22T18:00:00.000Z'
const payments = [
  { id: 'bueno', type: 'REGULAR', status: 'COMPLETED', method: 'CASH', amount: '100', createdAt },
  { id: 'cobro', type: 'REGULAR', status: 'FAILED', method: 'CASH', amount: '500', createdAt, receipts: [{ accessKey: 'llave-1234' }] },
  { id: 'reembolso', type: 'REFUND', status: 'FAILED', method: 'CASH', amount: '-25', createdAt },
]
const venta = { id: 'o1', status: 'COMPLETED', createdAt, items: [], actions: [], payments } as never

it('🔴 lo que falló va tachado y sin signo; lo bueno queda igual', () => {
  render(
    <MemoryRouter>
      <PaymentsSection order={venta} venueTimezone="America/Mexico_City" />
    </MemoryRouter>,
  )
  expect(screen.getByText('$100.00')).not.toHaveClass('line-through')
  expect(screen.getByText('$500.00')).toHaveClass('line-through')
  expect(screen.getByText('$25.00')).toHaveClass('line-through')
  expect(screen.queryByText('-$25.00')).toBeNull()
  // Su ticket diría «Total pagado».
  screen.getAllByText('drawer.payments.showMore').forEach(b => fireEvent.click(b))
  expect(screen.queryByText('drawer.payments.receipt')).toBeNull()
})

it('🔴 la línea de tiempo no cuenta como hecho lo que falló', () => {
  const dinero = buildOrderActivity(venta).filter(e => e.type === 'payment' || e.type === 'refund')
  expect(dinero).toHaveLength(1)
  expect(dinero[0]).toMatchObject({ type: 'payment', paymentId: 'bueno' })
})

it('su estado se lee en el idioma de la pantalla', () => {
  expect(es.detail.statuses.FAILED).toBe('Fallido')
  expect(en.detail.statuses.FAILED).toBe('Failed')
})
