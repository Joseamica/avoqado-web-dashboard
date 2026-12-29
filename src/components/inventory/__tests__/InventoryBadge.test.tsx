import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Product } from '@/types'
import { InventoryBadge } from '../InventoryBadge'

const producto = { id: 'p1', trackInventory: true, inventoryMethod: 'QUANTITY', availableQuantity: 24 } as Product

describe('InventoryBadge', () => {
  it('tocar las existencias abre su detalle y no también lo que abre el renglón', () => {
    const abrirDetalle = vi.fn()
    const abrirRenglon = vi.fn()
    render(
      <div onClick={abrirRenglon}>
        <InventoryBadge product={producto} onClick={abrirDetalle} />
      </div>,
    )
    fireEvent.click(screen.getByText('24'))
    expect(abrirDetalle).toHaveBeenCalledTimes(1)
    expect(abrirRenglon).not.toHaveBeenCalled()
  })

  it('sin acción propia (o sin inventario), el toque sigue siendo del renglón', () => {
    const abrirRenglon = vi.fn()
    render(
      <div onClick={abrirRenglon}>
        <InventoryBadge product={producto} />
        <InventoryBadge product={{ ...producto, trackInventory: false }} onClick={vi.fn()} />
      </div>,
    )
    fireEvent.click(screen.getByText('24'))
    fireEvent.click(screen.getByText('—'))
    expect(abrirRenglon).toHaveBeenCalledTimes(2)
  })
})
