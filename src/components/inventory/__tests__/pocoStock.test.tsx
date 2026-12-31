import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { Product } from '@/types'
import { InventoryBadge } from '../InventoryBadge'
import { InventoryDetailsModal } from '../InventoryDetailsModal'

vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => true }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-unit-translation', () => ({ useUnitTranslation: () => ({ getFullName: String, getShortLabel: String }) }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined, isLoading: true }) }))

const producto = (cambios: Partial<Product>) =>
  ({ id: 'p1', name: 'Café', trackInventory: true, inventoryMethod: 'QUANTITY', ...cambios }) as unknown as Product

describe('hz:15ec4b14:D23 · «Stock Bajo» se dice con el punto de reorden del producto, no con un 5 fijo', () => {
  it.each([
    ['8 piezas de un mínimo de 10', { availableQuantity: 8, inventory: { minimumStock: '10' } }, 'lowStock'],
    ['4 piezas de un mínimo de 2', { availableQuantity: 4, inventory: { minimumStock: '2' } }, 'inStock'],
    ['mínimo 0', { availableQuantity: 1, inventory: { minimumStock: '0' } }, 'inStock'],
    ['por receta, 5 porciones', { availableQuantity: 5, inventoryMethod: 'RECIPE' }, 'lowStock'],
    ['por receta, 6 porciones', { availableQuantity: 6, inventoryMethod: 'RECIPE' }, 'inStock'],
    ['sin nada', { availableQuantity: 0, inventory: { minimumStock: '10' } }, 'outOfStock'],
  ])('%s', (_caso, cambios, estado) => {
    const p = producto(cambios as unknown as Partial<Product>)
    render(<InventoryDetailsModal product={p} open onOpenChange={() => undefined} />)
    expect(screen.getByText(`badge.status.${estado}`)).toBeInTheDocument()
    // La lista pinta el mismo estado que abre la ventana.
    const { container } = render(<InventoryBadge product={p} />)
    expect(container.firstElementChild!.className).toMatch(
      { lowStock: /amber/, inStock: /text-foreground/, outOfStock: /text-red/ }[estado]!,
    )
  })
})
