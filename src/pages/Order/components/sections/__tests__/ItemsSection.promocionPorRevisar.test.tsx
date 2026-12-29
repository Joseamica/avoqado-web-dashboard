/**
 * hz:2790c379:D1 · Un combo por revisar no siempre entró a precio de lista: el vendido sin internet conserva su precio. El panel enseña el
 * rótulo en su idioma y detrás el motivo que escribió el servidor.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

import type { Order } from '@/types'
import { ItemsSection } from '../ItemsSection'

const MOTIVO = 'La promoción ya había cambiado cuando se vendió: se respetó el precio que tenía en la caja.'
const venta = (promo: Record<string, unknown>) =>
  ({
    id: 'o1',
    items: [{ id: 'i1', productName: 'Café', quantity: 2, unitPrice: 50, total: 50, modifiers: [] }],
    promotions: [
      { id: 'p1', instanceId: 'x', name: '2x1 en café', type: 'BUNDLE', gross: 100, discount: 50, net: 50, itemIds: ['i1'], ...promo },
    ],
    subtotal: 50,
    taxAmount: 0,
    tipAmount: 0,
    total: 50,
    source: 'AVOQADO_ANDROID',
  }) as unknown as Order

describe('ItemsSection · promoción por revisar', () => {
  it('enseña el rótulo traducido y el motivo del servidor', () => {
    render(<ItemsSection order={venta({ needsReview: true, reviewReason: MOTIVO })} />)
    expect(screen.getByText(`drawer.items.promotionNeedsReview: ${MOTIVO}`)).toBeInTheDocument()
  })

  it.each([null, '', '  '])('sin motivo (%j), sólo el rótulo', motivo => {
    render(<ItemsSection order={venta({ needsReview: true, reviewReason: motivo })} />)
    expect(screen.getByText('drawer.items.promotionNeedsReview')).toBeInTheDocument()
  })

  it('sin marca, nada', () => {
    render(<ItemsSection order={venta({ needsReview: false, reviewReason: MOTIVO })} />)
    expect(screen.queryByText(/promotionNeedsReview/)).not.toBeInTheDocument()
  })
})
