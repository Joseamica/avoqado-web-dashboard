import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Product } from '@/types'
import { InventoryDetailsModal } from '../InventoryDetailsModal'

const { getStatus } = vi.hoisted(() => ({ getStatus: vi.fn() }))
vi.mock('@/services/inventory.service', () => ({ productInventoryApi: { getStatus } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('react-i18next', async () => {
  const es = (await import('@/locales/es/inventory.json')).default
  const t = (llave: string, opciones?: Record<string, unknown> | string) => {
    const texto = llave.split('.').reduce<any>((o, k) => o?.[k], es)
    if (typeof texto !== 'string') return typeof opciones === 'string' ? opciones : llave
    return texto.replace(/{{(\w+)}}/g, (_, k) => String((opciones as Record<string, unknown>)[k]))
  }
  return { useTranslation: () => ({ t }) }
})

const abrir = (producto: Partial<Product>, estado: Record<string, unknown>) => {
  getStatus.mockResolvedValue({ data: { success: true, data: estado } })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InventoryDetailsModal product={{ id: 'p1', name: 'Producto', ...producto } as Product} open onOpenChange={() => undefined} />
    </QueryClientProvider>,
  )
}

describe('InventoryDetailsModal: nada del texto en inglés del SERVIDOR (hz:6b3dce0a:D1)', () => {
  beforeEach(() => {
    getStatus.mockReset()
  })

  it('por receta dice qué ingrediente limita', async () => {
    abrir(
      { inventoryMethod: 'RECIPE' },
      {
        maxPortions: 33,
        limitingIngredient: { name: 'Alitas de Pollo', maxPortions: 33 },
        message: 'Limited by Alitas de Pollo (33)',
      },
    )
    expect(await screen.findByText('Lo que limita: Alitas de Pollo (alcanza para 33)')).toBeInTheDocument()
    expect(screen.queryByText(/Limited by/)).not.toBeInTheDocument()
  })

  it('una receta sin ingredientes lo dice', async () => {
    abrir({ inventoryMethod: 'RECIPE' }, { message: 'Recipe not configured yet' })
    expect(await screen.findByText('Falta agregar ingredientes a la receta.')).toBeInTheDocument()
    expect(screen.queryByText(/Recipe/)).not.toBeInTheDocument()
  })

  it('por cantidad enseña las existencias y la unidad traducida', async () => {
    abrir({ inventoryMethod: 'QUANTITY', unit: 'KILOGRAM' }, { currentStock: 9, reorderPoint: 0, message: '9 unit(s) in stock' })
    expect(await screen.findByText('Información de Stock')).toBeInTheDocument()
    expect(screen.getByText('Unidad: Kilogramo')).toBeInTheDocument()
    expect(screen.queryByText(/unit\(s\)/)).not.toBeInTheDocument()
  })
})
