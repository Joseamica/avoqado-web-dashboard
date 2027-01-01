/** hz:fefe1a4f:D11: `?existencia=agotados` en Insumos = la regla del aviso: activo, punto de reorden > 0 y existencia de 0 o menos. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const t = (k: string) => k
  return { getAll: vi.fn(), i18n: { t, i18n: { language: 'es' } } }
})

vi.mock('@/services/inventory.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/inventory.service')>()
  return { ...real, rawMaterialsApi: { ...real.rawMaterialsApi, getAll: h.getAll } }
})
vi.mock('@/services/purchaseOrder.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/purchaseOrder.service')>()
  return { ...real, purchaseOrderService: { getPurchaseOrders: () => Promise.resolve({ data: [] }) } }
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => false }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/use-unit-translation', () => ({
  useUnitTranslation: () => ({ formatUnit: () => 'u', formatUnitWithQuantity: () => 'u' }),
}))
vi.mock('@/hooks/useIngredientCreationTour', () => ({ useIngredientCreationTour: () => ({ start: () => {} }) }))
vi.mock('@/components/onboarding/TourDiscoveryBanner', () => ({ TourDiscoveryBanner: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
for (const dialogo of [
  'RegisterProductionDialog',
  'RawMaterialDialog',
  'AdjustStockDialog',
  'WasteLogDialog',
  'StockMovementsDialog',
  'RecipeUsageDialog',
  'RecipeDialog',
  'RawMaterialDetailDialog',
]) {
  vi.doMock(`../components/${dialogo}`, () => ({ [dialogo]: () => null }))
}
vi.mock('react-i18next', () => ({ useTranslation: () => h.i18n, Trans: () => null }))

const { default: RawMaterials } = await import('../RawMaterials')

const insumo = (name: string, existencia: number, reorden: number, extra: Record<string, unknown> = {}) => ({
  id: name,
  name,
  sku: `SKU ${name}`,
  category: 'OTHER',
  unit: 'KILOGRAM',
  currentStock: String(existencia),
  minimumStock: '0',
  reorderPoint: String(reorden),
  costPerUnit: '1',
  active: true,
  perishable: false,
  _count: { recipeLines: 0 },
  ...extra,
})

function Ubicacion() {
  return <div data-testid="ubicacion">{useLocation().search}</div>
}

function pintar(busqueda: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/venues/x/inventory/raw-materials${busqueda}`]}>
        <RawMaterials />
        <Ubicacion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const quitar = () => screen.queryByRole('button', { name: 'Clear common:existencia.label filter' })

beforeEach(() => {
  h.getAll.mockResolvedValue({
    data: {
      data: [
        insumo('Negativo', -3, 5),
        insumo('En cero', 0, 5),
        insumo('Sin punto', 0, 0),
        insumo('Inactivo', 0, 5, { active: false }),
        insumo('Con existencia', 4, 5),
      ],
    },
  })
})

describe('RawMaterials — ?existencia=agotados', () => {
  it('enseña sólo lo que cuenta el aviso; quitarlo limpia la dirección y conserva lo demás', async () => {
    pintar('?existencia=agotados&otro=1')
    expect(await screen.findByText('Negativo')).toBeInTheDocument()
    expect(screen.getByText('En cero')).toBeInTheDocument()
    for (const fuera of ['Sin punto', 'Inactivo', 'Con existencia']) expect(screen.queryByText(fuera)).not.toBeInTheDocument()
    fireEvent.click(quitar()!)
    await waitFor(() => expect(screen.getByTestId('ubicacion').textContent).toBe('?otro=1'))
    expect(screen.getByText('Con existencia')).toBeInTheDocument()
    expect(quitar()).not.toBeInTheDocument()
  })

  it.each(['', '?existencia=otra'])('con «%s» la pantalla queda como hoy', async busqueda => {
    pintar(busqueda)
    expect(await screen.findByText('Con existencia')).toBeInTheDocument()
    expect(screen.getByText('Inactivo')).toBeInTheDocument()
    expect(quitar()).not.toBeInTheDocument()
  })

  it('sin agotados dice que no hay agotados', async () => {
    h.getAll.mockResolvedValue({ data: { data: [insumo('Con existencia', 4, 5)] } })
    pintar('?existencia=agotados')
    expect(await screen.findByText('rawMaterials.filters.noOutOfStock')).toBeInTheDocument()
    expect(screen.queryByText('rawMaterials.emptyState.title')).not.toBeInTheDocument()
  })
})
