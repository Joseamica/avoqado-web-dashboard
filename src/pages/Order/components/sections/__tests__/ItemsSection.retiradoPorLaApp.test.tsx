/**
 * hz:fe3173c2:D4 · Cuando la app de reparto retira un producto de un pedido ya pagado, el SERVIDOR marca el renglón con `removedAt`
 * y reescribe subtotal y total. El detalle de la venta lo enseña tachado y con «Retirado por la app», para que los renglones no
 * parezcan sumar más que el total. Montos de ejemplo.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import type { Order } from '@/types'
import { ItemsSection } from '../ItemsSection'

const renglon = (id: string, productName: string, total: number, over: Record<string, unknown> = {}) => ({
  id,
  productName,
  productId: `p-${id}`,
  quantity: 1,
  unitPrice: total,
  total,
  ...over,
})

const orden = (items: unknown[]) =>
  ({ id: 'o1', items, subtotal: 150, taxAmount: 0, tipAmount: 0, total: 150, source: 'UBER_EATS' }) as unknown as Order

describe('ItemsSection · producto retirado por la app', () => {
  it('el renglón con removedAt sale tachado y con «Retirado por la app»; el vigente no', () => {
    render(
      <ItemsSection
        order={orden([renglon('a', 'Platillo', 150), renglon('b', 'Bebida', 50, { removedAt: '2026-12-16T18:00:00.000Z' })])}
      />,
    )
    expect(screen.getAllByText('drawer.items.removedByApp')).toHaveLength(1)
    expect(screen.getByText('$50.00')).toHaveClass('line-through')
    // El vigente sigue igual (su $150 también es el subtotal y el total).
    for (const el of screen.getAllByText('$150.00')) expect(el).not.toHaveClass('line-through')
  })

  it('sin removedAt no sale la etiqueta', () => {
    render(<ItemsSection order={orden([renglon('a', 'Platillo', 150)])} />)
    expect(screen.queryByText('drawer.items.removedByApp')).not.toBeInTheDocument()
  })
})
