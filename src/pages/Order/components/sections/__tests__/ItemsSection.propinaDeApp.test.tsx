/**
 * hz:fe3173c2:D1 · En un pedido de app (Rappi, Uber, DiDi) el SERVIDOR guarda `Order.total` SIN la propina (la propina va aparte, en
 * `tipAmount`). El detalle pintaba «Propina $20» y debajo «Total $175»: los renglones no sumaban. El «Total» que se ve es lo que pagó
 * el cliente, con la propina, como el «Total cobrado» de Square. Montos de ejemplo.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import type { Order } from '@/types'
import { ItemsSection } from '../ItemsSection'

const orden = (over: Record<string, unknown>) =>
  ({ id: 'o1', items: [], subtotal: 175, taxAmount: 0, tipAmount: 20, total: 175, source: 'RAPPI', ...over }) as unknown as Order

const totalPintado = () => screen.getByText('drawer.totals.total').nextElementSibling?.textContent

describe('ItemsSection · propina de un pedido de app', () => {
  it('🔴 Rappi $175 + $20 de propina: el Total dice $195, la suma de los renglones', () => {
    render(<ItemsSection order={orden({})} />)
    expect(totalPintado()).toBe('$195.00')
  })

  it('Uber con cargos y propina: $194 + $5 de cargos + $10 de propina = $209', () => {
    render(<ItemsSection order={orden({ source: 'UBER_EATS', subtotal: 194, deliveryFeeAmount: '5', tipAmount: 10, total: 199 })} />)
    expect(screen.getByText('$5.00')).toBeInTheDocument()
    expect(totalPintado()).toBe('$209.00')
  })

  it('🔴 Rappi en efectivo ya cobrado en caja (el cobro reescribió el total CON la propina): no la suma dos veces', () => {
    render(<ItemsSection order={orden({ total: 195 })} />)
    expect(totalPintado()).toBe('$195.00')
  })

  it('🔴 Codex r1 #1: Uber con $5 de cargos y $5 de propina: no confunde los cargos con la propina ($194 + $5 + $5 = $204)', () => {
    render(<ItemsSection order={orden({ source: 'UBER_EATS', subtotal: 194, deliveryFeeAmount: '5', tipAmount: 5, total: 199 })} />)
    expect(screen.getByText('drawer.totals.deliveryFee')).toBeInTheDocument()
    expect(totalPintado()).toBe('$204.00')
  })

  it('🔴 Codex r2 #3: Uber con cargos que llegaron en un ajuste ($50 + $5 de cargos, $5 de propina): el Total dice $60', () => {
    render(<ItemsSection order={orden({ source: 'UBER_EATS', subtotal: 50, deliveryFeeAmount: '0', tipAmount: 5, total: 55 })} />)
    expect(screen.getByText('drawer.totals.deliveryFee')).toBeInTheDocument()
    expect(totalPintado()).toBe('$60.00')
  })

  // Regresión: las ventas del POS siguen pintando su total tal cual.
  it('una venta del POS pinta su total guardado, sin sumar la propina otra vez', () => {
    render(<ItemsSection order={orden({ source: 'AVOQADO_ANDROID', total: 195 })} />)
    expect(totalPintado()).toBe('$195.00')
  })

  it('un pedido de app sin propina pinta su total igual que antes', () => {
    render(<ItemsSection order={orden({ tipAmount: 0 })} />)
    expect(totalPintado()).toBe('$175.00')
  })
})
