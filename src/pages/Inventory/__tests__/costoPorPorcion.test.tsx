/**
 * hz:ddfcd1d0:D11 — `Recipe.totalCost` del SERVIDOR ya es el costo de UNA porción (recipe-cost-calculator.ts del server:
 * costo de todas las líneas ÷ portionYield). El panel lo volvía a dividir entre las porciones: en una receta que rinde 24,
 * el dueño veía $0.16 por porción en vez de $3.85, y la tanda completa salía como $3.85 en vez de $92.40.
 *
 * Receta de prueba: rinde 24 porciones; harina 2.4 kg × $30 = $72 y leche 2.04 L × $10 = $20.40.
 * Tanda completa $92.40 → por porción $3.85 (lo que manda el SERVIDOR en `totalCost`). Precio de venta $35 → 11.0 %.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Currency } from '@/utils/currency'
import Recipes from '../Recipes'
import { RecipeDetailDialog } from '../components/RecipeDetailDialog'
import { RecipeDialog } from '../components/RecipeDialog'
import { RecipeUsageDialog } from '../components/RecipeUsageDialog'

// Radix usa pointer capture, que jsdom no trae.
Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

const m = vi.hoisted(() => ({
  get: vi.fn(),
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  venue: {
    venueId: 'v1',
    venueSlug: 'mi-negocio',
    fullBasePath: '/venues/mi-negocio',
    venue: { id: 'v1', name: 'Mi negocio', timezone: 'America/Mexico_City' },
  },
}))
vi.mock('@/api', () => ({ default: { get: m.get, put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }), Trans: () => null }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('../components/YieldStatusHoverCard', () => ({ YieldStatusHoverCard: () => null }))
vi.mock('../components/AddIngredientDialog', () => ({ AddIngredientDialog: () => null }))
// La lista lo trae cerrado (alta de producto desde el asistente de recetas); aquí no se usa.
vi.mock('../components/ProductWizardDialog', () => ({ ProductWizardDialog: () => null }))

vi.setConfig({ testTimeout: 30_000 })

const PORCIONES = 24
const POR_PORCION = 3.85
const TANDA = 92.4
const PRECIO = 35

/** La receta tal como la manda el SERVIDOR: los Decimal llegan como texto y `totalCost` ya es por porción. */
const RECETA = {
  id: 'r1',
  productId: 'p1',
  portionYield: PORCIONES,
  totalCost: '3.8500',
  prepTime: null,
  cookTime: null,
  notes: null,
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-01T12:00:00.000Z',
  lines: [
    {
      id: 'l1',
      recipeId: 'r1',
      rawMaterialId: 'rm1',
      quantity: '2.400',
      unit: 'KILOGRAM',
      costPerServing: '3.0000',
      displayOrder: 0,
      isOptional: false,
      substituteNotes: null,
      isVariable: false,
      linkedModifierGroupId: null,
      linkedModifierGroup: null,
      rawMaterial: {
        id: 'rm1',
        name: 'Harina',
        sku: 'HAR',
        unit: 'KILOGRAM',
        costPerUnit: '30.0000',
        avgCostPerUnit: '30.0000',
        currentStock: '50',
        minimumStock: '5',
        active: true,
      },
    },
    {
      id: 'l2',
      recipeId: 'r1',
      rawMaterialId: 'rm2',
      quantity: '2.040',
      unit: 'LITER',
      costPerServing: '0.8500',
      displayOrder: 1,
      isOptional: false,
      substituteNotes: null,
      isVariable: false,
      linkedModifierGroupId: null,
      linkedModifierGroup: null,
      rawMaterial: {
        id: 'rm2',
        name: 'Leche',
        sku: 'LEC',
        unit: 'LITER',
        costPerUnit: '10.0000',
        avgCostPerUnit: '10.0000',
        currentStock: '40',
        minimumStock: '4',
        active: true,
      },
    },
  ],
}
const PRODUCTO = {
  id: 'p1',
  name: 'Pan dulce',
  price: PRECIO,
  active: true,
  type: 'FOOD',
  trackInventory: true,
  inventoryMethod: 'RECIPE',
  category: { id: 'c1', name: 'Panadería' },
}

let client: QueryClient
function montar(ui: ReactElement) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/venues/mi-negocio/pantalla']}>
        <Routes>
          <Route path="/venues/:slug/pantalla" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
async function asentar() {
  await waitFor(() => expect(client.isFetching()).toBe(0))
  await act(async () => {
    await new Promise(r => setTimeout(r, 30))
  })
}
/** El valor que se pinta justo debajo de su etiqueta. */
const valorDe = (etiqueta: string) => screen.getByText(etiqueta).nextElementSibling?.textContent

beforeEach(() => {
  m.get.mockImplementation((url: string) => {
    if (/inventory\/products\/p1\/recipe/.test(url)) return Promise.resolve({ data: { data: RECETA } })
    if (/raw-materials\/rm1\/recipes/.test(url)) return Promise.resolve({ data: { data: [{ ...PRODUCTO, recipe: RECETA }] } })
    if (/venues\/v1\/products/.test(url)) return Promise.resolve({ data: { data: [{ ...PRODUCTO, recipe: RECETA }] } })
    if (/menucategories/.test(url)) return Promise.resolve({ data: [PRODUCTO.category] })
    return Promise.resolve({ data: { data: [] } })
  })
})

describe('Editar receta: el costo por porción es el que manda el SERVIDOR, sin volver a dividirlo', () => {
  it('rinde 24: $3.85 por porción y $92.40 la tanda completa', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={{ id: 'p1', name: 'Pan dulce', price: PRECIO }} />)
    await asentar()

    expect(valorDe('recipes.fields.costPerServing')).toBe(Currency(POR_PORCION))
    expect(valorDe('recipes.fields.totalCost')).toBe(Currency(TANDA))
    expect(valorDe('pricing.fields.foodCostPercentage')).toBe('11.0%')
    // Cada ingrediente sigue diciendo lo que cuesta en la tanda: 2.4 kg × $30 = $72.
    expect(screen.getByText('Harina').closest('.flex-1')?.textContent).toContain(`= ${Currency(72)}`)
  })

  it('si el dueño cambia las porciones sin guardar, la tanda no cambia y se reparte entre las nuevas', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={{ id: 'p1', name: 'Pan dulce', price: PRECIO }} />)
    await asentar()

    fireEvent.change(document.getElementById('portionYield')!, { target: { value: '12' } })

    await waitFor(() => expect(valorDe('recipes.fields.costPerServing')).toBe(Currency(TANDA / 12)))
    expect(valorDe('recipes.fields.totalCost')).toBe(Currency(TANDA))
    expect(screen.getByText('Harina').closest('.flex-1')?.textContent).toContain(`= ${Currency(72)}`)
  })
})

describe('Detalle de la receta', () => {
  it('rinde 24: «Costo total» es la tanda, «Costo por porción» $3.85 y el margen sale de ese costo', () => {
    montar(<RecipeDetailDialog open onOpenChange={() => undefined} product={{ ...PRODUCTO, recipe: RECETA } as never} />)

    expect(valorDe('Costo total')).toBe(Currency(TANDA))
    expect(valorDe('Costo por porción')).toBe(Currency(POR_PORCION))
    // (35 − 3.85) / 35 = 89.0 %
    expect(screen.getByText('89.0% de margen')).toBeInTheDocument()
  })
})

describe('Lista de recetas', () => {
  it('rinde 24: la columna dice la tanda arriba y $3.85 por porción abajo', async () => {
    montar(<Recipes />)
    await asentar()

    expect(await screen.findByText(`${Currency(POR_PORCION)} / porción`)).toBeInTheDocument()
    expect(screen.getByText(Currency(TANDA))).toBeInTheDocument()
  })
})

describe('Recetas que usan un ingrediente', () => {
  it('el costo de una porción se llama «Costo por porción», no «Costo total»', async () => {
    montar(
      <RecipeUsageDialog
        open
        onOpenChange={() => undefined}
        rawMaterial={{ id: 'rm1', name: 'Harina' } as never}
        onRecipeClick={() => undefined}
      />,
    )
    await asentar()

    expect(screen.getByText(`recipes.fields.costPerServing: ${Currency(POR_PORCION)}`)).toBeInTheDocument()
    expect(screen.queryByText(/recipes\.fields\.totalCost/)).toBeNull()
  })
})
