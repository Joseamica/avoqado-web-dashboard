/**
 * hz:a0119304:D2 · Un pedido de Uber con cargos del comercio (bolsa, envío propio) guardados en `deliveryFeeAmount`: el detalle de la
 * venta dice de dónde salen («Cargos del pedido a domicilio», el mismo texto que la factura) y el descuento de un pedido de app se
 * llama «Promoción de la app», no «Cortesía». Montos de ejemplo.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import type { Order } from '@/types'
import { ItemsSection } from '../ItemsSection'

const orden = (over: Record<string, unknown>) =>
  ({ id: 'o1', items: [], subtotal: 194, taxAmount: 0, tipAmount: 0, total: 199, source: 'UBER_EATS', ...over }) as unknown as Order

describe('ItemsSection · cargos de un pedido a domicilio', () => {
  it('enseña «Cargos del pedido a domicilio $5.00» entre el subtotal y el total', () => {
    render(<ItemsSection order={orden({ deliveryFeeAmount: '5' })} />)
    expect(screen.getByText('drawer.totals.deliveryFee')).toBeInTheDocument()
    expect(screen.getByText('$5.00')).toBeInTheDocument()
  })

  it('la promoción de la app que cubre toda la comida no se llama «Cortesía»', () => {
    render(<ItemsSection order={orden({ deliveryFeeAmount: '5', discountAmount: '194', total: 5 })} />)
    expect(screen.getByText('drawer.totals.appPromotion')).toBeInTheDocument()
    expect(screen.queryByText('drawer.totals.courtesy')).not.toBeInTheDocument()
  })

  it('tras un retiro de la app enseña el cargo vigente ($3), no el del cobro original ($5) que guarda la factura', () => {
    // El SERVIDOR reescribe subtotal y total ($150 + $3) y deja deliveryFeeAmount en los $5 del cobro original (Codex r1 #3).
    render(<ItemsSection order={orden({ subtotal: 150, deliveryFeeAmount: '5', total: 153 })} />)
    expect(screen.getByText('$3.00')).toBeInTheDocument()
    expect(screen.queryByText('$5.00')).not.toBeInTheDocument()
  })

  // Regresión: una venta del POS sigue igual.
  it('una venta del POS sin cargos no enseña el renglón y su 100 % sigue siendo «Cortesía»', () => {
    render(<ItemsSection order={orden({ source: 'AVOQADO_ANDROID', discountAmount: '194', total: 0 })} />)
    expect(screen.queryByText('drawer.totals.deliveryFee')).not.toBeInTheDocument()
    expect(screen.getByText('drawer.totals.courtesy')).toBeInTheDocument()
  })

  it('un descuento parcial del POS sigue siendo «Descuento»', () => {
    render(<ItemsSection order={orden({ source: 'TPV', discountAmount: '20', total: 174 })} />)
    expect(screen.getByText('drawer.totals.discount')).toBeInTheDocument()
  })
})
