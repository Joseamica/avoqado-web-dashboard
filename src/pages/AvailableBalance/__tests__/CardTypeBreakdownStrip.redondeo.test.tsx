/**
 * Redondeo de efectivo (Codex código r2 #3): el Neto del efectivo ya incluye el redondeo que entró al cajón; el desglose lo
 * explica con su propia columna, y sólo si algún método lo trae.
 */
import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { CardTypeBreakdownStrip, type CardTypeBreakdownItem } from '../CardTypeBreakdownStrip'
import { Currency } from '@/utils/currency'

const efectivo = (over: Partial<CardTypeBreakdownItem> = {}): CardTypeBreakdownItem => ({
  cardType: 'CASH',
  baseSales: 39.92,
  tips: 0,
  netAmount: 40,
  fees: 0,
  transactionCount: 1,
  settlementDays: 0,
  ...over,
})

function pintar(items: CardTypeBreakdownItem[]) {
  render(<CardTypeBreakdownStrip items={items} formatCurrency={Currency} cardTypeLabel={k => (k === 'CASH' ? 'Efectivo' : k)} />)
}

/** Textos de las celdas del renglón cuyo método es `etiqueta`. */
const celdas = (etiqueta: string) =>
  within(screen.getByText(etiqueta, { selector: 'td span' }).closest('tr')!)
    .getAllByRole('cell')
    .map(c => c.textContent)

describe('CardTypeBreakdownStrip · redondeo de efectivo', () => {
  it('🔴 venta $39.92 con +$0.08: «Venta $39.92 · Redondeo de efectivo +$0.08 · Neto $40.00»', () => {
    pintar([efectivo({ cashRounding: 0.08 })])
    expect(screen.getByRole('columnheader', { name: 'Redondeo de efectivo' })).toBeInTheDocument()
    const fila = celdas('Efectivo')
    expect(fila[1]).toBe('$39.92') // Venta
    expect(fila[3]).toBe('+$0.08') // Redondeo de efectivo
    expect(fila[5]).toBe('$40.00') // Neto
    const total = within(screen.getByText('Total', { selector: 'td' }).closest('tr')!).getAllByRole('cell')
    expect(total[3].textContent).toBe('+$0.08')
  })

  it('sin redondeo (campo ausente o 0): sin la columna, como hoy', () => {
    pintar([
      efectivo({ netAmount: 39.92, cashRounding: 0 }),
      { ...efectivo({ netAmount: 100, baseSales: 103 }), cardType: 'CREDIT', fees: 3 },
    ])
    expect(screen.queryByRole('columnheader', { name: 'Redondeo de efectivo' })).not.toBeInTheDocument()
  })
})
