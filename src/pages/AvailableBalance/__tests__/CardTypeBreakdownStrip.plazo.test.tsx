/** La columna «Liquidación» dice en qué días cuenta la regla del comercio: hábiles o naturales (hz:a84b003c:D3). */
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { CardTypeBreakdownStrip, type CardTypeBreakdownItem } from '../CardTypeBreakdownStrip'
import { Currency } from '@/utils/currency'

const credito = (settlementDays: number, settlementDayType?: CardTypeBreakdownItem['settlementDayType']) => {
  const item: CardTypeBreakdownItem = {
    cardType: 'CREDIT',
    baseSales: 100,
    tips: 0,
    netAmount: 97,
    fees: 3,
    transactionCount: 1,
    settlementDays,
    settlementDayType,
  }
  render(<CardTypeBreakdownStrip items={[item]} formatCurrency={Currency} cardTypeLabel={k => k} />)
}

describe('CardTypeBreakdownStrip · plazo de liquidación', () => {
  it.each([
    [1, 'CALENDAR_DAYS', '1 día natural'],
    [3, 'CALENDAR_DAYS', '3 días naturales'],
    [1, 'BUSINESS_DAYS', '1 día háb.'],
    [3, 'BUSINESS_DAYS', '3 días háb.'],
    [3, undefined, '3 días háb.'], // servidor anterior: no manda el tipo, se queda como hoy
  ] as const)('%i con %s → «%s», en la columna y en el teléfono', (dias, tipo, texto) => {
    credito(dias, tipo)
    expect(screen.getByRole('cell', { name: texto })).toBeInTheDocument()
    expect(screen.getByText(`Llega en ${texto}`)).toBeInTheDocument()
  })
})
