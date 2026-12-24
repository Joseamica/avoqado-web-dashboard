import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import '@/i18n'
import en from '@/locales/en/inventory.json'
import es from '@/locales/es/inventory.json'
import { InventoryMovementsDialog } from '../InventoryMovementsDialog'

vi.mock('@/api', () => ({ default: { get: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))

const VENTA = {
  id: 'm1',
  type: 'SALE',
  quantity: -2,
  previousStock: 10,
  newStock: 8,
  reason: 'Sold 2x Cerveza Corona',
  createdAt: '2026-12-24T00:36:15.322Z',
}
const PRODUCTO = { id: 'p1', name: 'Cerveza Corona', sku: 'BEB-3', unit: 'UNIT', inventory: { currentStock: 8 } }

const abre = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InventoryMovementsDialog open onOpenChange={() => {}} product={PRODUCTO as never} />
    </QueryClientProvider>,
  )

describe('Movimientos de un producto (hz:a71fa74a:D5)', () => {
  beforeEach(() => vi.mocked(api.get).mockReset())

  it('lee la lista del sobre que manda el servidor y dice de qué venta fue', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { message: 'Inventory movements for product p1', data: [VENTA] } })
    abre()
    expect(await screen.findByText(/2 × Cerveza Corona/)).toBeInTheDocument()
    expect(screen.queryByText(/Sold 2x/)).not.toBeInTheDocument()
    expect(screen.queryByText(/movements\.types/)).not.toBeInTheDocument()
  })

  it('sin movimientos lo dice, en vez de enseñar la llave del texto (hz:a71fa74a:D8)', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: [] } })
    abre()
    expect(await screen.findByText(en.rawMaterials.movements.noRecentMovements)).toBeInTheDocument()
    expect(screen.queryByText('noData')).not.toBeInTheDocument()
  })

  // Los tipos que guarda el servidor (MovementType y RawMaterialMovementType): sin su texto, la etiqueta enseña la llave.
  it.each([
    'PURCHASE',
    'SALE',
    'USAGE',
    'ADJUSTMENT',
    'SPOILAGE',
    'LOSS',
    'TRANSFER',
    'TRANSFER_IN',
    'TRANSFER_OUT',
    'COUNT',
    'RETURN',
  ] as const)('el tipo %s tiene su texto', tipo => {
    expect(es.rawMaterials.movements.types[tipo]).toBeTruthy()
    expect(en.rawMaterials.movements.types[tipo]).toBeTruthy()
  })
})
