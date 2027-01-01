/**
 * hz:fefe1a4f:D11: `?existencia=agotados` abre Productos con la MISMA regla del aviso del SERVIDOR (activo, por pieza, mínimo
 * puesto y existencia de 0 o menos), para que la lista enseñe el mismo número. `t` devuelve la clave y sus valores.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const menu = vi.hoisted(() => ({ getProducts: vi.fn(), updateProduct: vi.fn(), deleteProduct: vi.fn() }))
const estables = vi.hoisted(() => {
  const t = (k: string, o?: Record<string, unknown>) =>
    [k, ...Object.entries(o ?? {}).flatMap(([clave, valor]) => (clave === 'defaultValue' ? [] : [String(valor)]))].join(':')
  return { setHeader: () => {}, start: () => {}, i18n: { t, i18n: { language: 'es' } } }
})

vi.mock('@/services/menu.service', async importOriginal => ({ ...(await importOriginal<object>()), ...menu }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-tienda' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/useDebounce', () => ({ useDebounce: (v: unknown) => v }))
vi.mock('@/hooks/use-menu-socket-events', () => ({ useMenuSocketEvents: () => {} }))
vi.mock('@/hooks/useProductCreationTour', () => ({ useProductCreationTour: () => ({ start: estables.start }) }))
vi.mock('@/hooks/useRecipeCreationTour', () => ({ useRecipeCreationTour: () => ({ start: estables.start }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (s: string) => s }) }))
vi.mock('../../MenuMakerLayout', () => ({ useMenuMakerHeader: () => ({ setHeader: estables.setHeader }) }))
vi.mock('@/components/onboarding/TourDiscoveryBanner', () => ({ TourDiscoveryBanner: () => null }))
vi.mock('@/pages/Menu/Products/components/AvisoAparatosIva', () => ({ AvisoAparatosIva: () => null }))
vi.mock('@/components/inventory/InventoryDetailsModal', () => ({ InventoryDetailsModal: () => null }))
vi.mock('@/components/AdjustStockDialog', () => ({ AdjustStockDialog: () => null }))
vi.mock('@/pages/Inventory/components/ProductTypeSelectorModal', () => ({ ProductTypeSelectorModal: () => null }))
vi.mock('@/pages/Menu/Services/ConvertToServiceDialog', () => ({ ConvertToServiceDialog: () => null }))
vi.mock('@/pages/Inventory/components/ProductWizardDialog', () => ({ ProductWizardDialog: () => null }))
vi.mock('../components/ProductGroupDialog', () => ({ ProductGroupDialog: () => null }))
vi.mock('../components/SuggestionsBanner', () => ({ SuggestionsBanner: () => null }))
vi.mock('react-i18next', () => ({ useTranslation: () => estables.i18n }))

import Products from '../Products'

const producto = (name: string, existencia: number, minimo: number, extra: Record<string, unknown> = {}) => ({
  id: name,
  name,
  price: 20,
  type: 'REGULAR',
  active: true,
  imageUrl: null,
  trackInventory: true,
  inventoryMethod: 'QUANTITY',
  // Así llegan del SERVIDOR: Decimal como texto.
  inventory: { currentStock: String(existencia), minimumStock: String(minimo) },
  modifierGroups: [],
  updatedAt: '2026-10-01',
  ...extra,
})
const talla = (v: string, pos: number, existencia: number) =>
  producto(`Playera ${v}`, existencia, 2, {
    productGroupId: 'g1',
    productGroupName: 'Playera',
    variantOptions: [{ name: 'Talla', value: v, namePosition: 0, valuePosition: pos }],
  })

const catalogo = () => [
  producto('Negativo', -3, 5),
  producto('Sin mínimo', 0, 0),
  producto('Inactivo', 0, 5, { active: false }),
  producto('A receta', 0, 5, { inventoryMethod: 'RECIPE' }),
  producto('Con existencia', 4, 5),
  talla('XS', 0, 0),
  talla('S', 1, -1),
  talla('M', 2, 3),
  talla('L', 3, 8),
  talla('XL', 4, 9),
]

function Ubicacion() {
  return <div data-testid="ubicacion">{useLocation().search}</div>
}

function pintar(busqueda: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/venues/mi-tienda/menumaker/products${busqueda}`]}>
        <Products />
        <Ubicacion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const quitar = () => screen.queryByRole('button', { name: 'Clear common:existencia.label filter' })

beforeEach(() => {
  menu.getProducts.mockResolvedValue(catalogo())
})

describe('Products — ?existencia=agotados', () => {
  it('enseña sólo lo que cuenta el aviso, y la familia dice cuántas van', async () => {
    pintar('?existencia=agotados')
    expect(await screen.findByText('Negativo')).toBeInTheDocument()
    for (const fuera of ['Sin mínimo', 'Inactivo', 'A receta', 'Con existencia']) expect(screen.queryByText(fuera)).not.toBeInTheDocument()
    expect(screen.getByText('lista.agotadas:2')).toBeInTheDocument()
    expect(screen.queryByText(/^lista\.variantes/)).not.toBeInTheDocument()
    expect(quitar()).toBeInTheDocument()
  })

  it('quitar el filtro limpia la dirección, conserva lo demás y vuelve la lista de siempre', async () => {
    pintar('?existencia=agotados&otro=1')
    await screen.findByText('Negativo')
    fireEvent.click(quitar()!)
    await waitFor(() => expect(screen.getByTestId('ubicacion').textContent).toBe('?otro=1'))
    expect(screen.getByText('Con existencia')).toBeInTheDocument()
    expect(screen.getByText('lista.variantes:5')).toBeInTheDocument()
    expect(quitar()).not.toBeInTheDocument()
  })

  it('«Borrar filtros» también lo quita', async () => {
    pintar('?existencia=agotados')
    await screen.findByText('Negativo')
    fireEvent.click(screen.getByRole('button', { name: /common:clearFilters/ }))
    await waitFor(() => expect(screen.getByTestId('ubicacion').textContent).toBe(''))
  })

  it.each(['', '?existencia=otra'])('con «%s» la pantalla queda como hoy', async busqueda => {
    pintar(busqueda)
    await screen.findByText('Con existencia')
    expect(screen.getByText('Inactivo')).toBeInTheDocument()
    expect(screen.getByText('lista.variantes:5')).toBeInTheDocument()
    expect(quitar()).not.toBeInTheDocument()
  })

  it('sin agotados dice que no hay agotados', async () => {
    menu.getProducts.mockResolvedValue([producto('Con existencia', 4, 5)])
    pintar('?existencia=agotados')
    expect(await screen.findByText('products.filters.noOutOfStock')).toBeInTheDocument()
  })
})
