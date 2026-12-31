/**
 * hz:52f90cc6:D1: el SERVIDOR manda el día del negocio ya resuelto, como medianoche UTC («2026-12-30T00:00:00.000Z» = 30-dic).
 * La pantalla lo volvía a pasar a la hora del negocio y en todo México la venta de hoy salía con la fecha de ayer.
 */
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const venue = vi.hoisted(() => ({ timezone: '' }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: venue }) }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
}))

import { TransactionCardType, type TimelineEntry } from '@/services/availableBalance.service'
import { SettlementTimelineTable } from '../SettlementTimelineTable'

const venta = (dia: string): TimelineEntry => ({
  date: `${dia}T00:00:00.000Z`,
  cardType: TransactionCardType.CREDIT,
  transactionCount: 1,
  grossAmount: 100,
  fees: 3,
  netAmount: 97,
  status: 'PENDING',
  estimatedSettlementDate: null,
})

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

// En cada zona es 30-dic; en México de noche, en UTC ya es 31.
describe.each([
  ['America/Mexico_City', '2026-12-31T02:00:00Z'],
  ['America/Tijuana', '2026-12-30T17:00:00Z'],
  ['Europe/Madrid', '2026-12-29T23:30:00Z'],
])('línea de tiempo en %s', (zona, ahora) => {
  it('cada venta sale en su día, «Hoy» es hoy y lo de hace más de 7 días queda guardado', () => {
    venue.timezone = zona
    vi.setSystemTime(new Date(ahora))
    render(
      <SettlementTimelineTable
        data={['2026-12-22', '2026-12-23', '2026-12-28', '2026-12-30'].map(venta)}
        formatCurrency={String}
        cardTypeLabel={k => k}
      />,
    )

    const dias = screen.getAllByTestId(/^timeline-day-/)
    expect(dias.map(d => d.dataset.testid)).toEqual(['timeline-day-2026-12-23', 'timeline-day-2026-12-28', 'timeline-day-2026-12-30'])
    expect(dias.map(d => within(d).getByText(/dic/i).textContent)).toEqual([
      expect.stringMatching(/^mié\D+23 dic/),
      expect.stringMatching(/^lun\D+28 dic/),
      expect.stringMatching(/^mié\D+30 dic/),
    ])
    expect(dias.map(d => within(d).queryByText('timeline.today') !== null)).toEqual([false, false, true])
    expect(screen.getByTestId('settlement-timeline-earlier')).toBeTruthy()
  })
})
