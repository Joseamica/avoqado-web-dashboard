/**
 * hz:ddfcd1d0:D11 — `Recipe.totalCost` del SERVIDOR ya es el costo de UNA porción (recipe-cost-calculator.ts del server:
 * costo de todas las líneas ÷ portionYield). El panel lo volvía a dividir entre las porciones: en una receta que rinde 24,
 * el dueño veía $0.16 por porción en vez de $3.85, y la tanda completa salía como $3.85 en vez de $92.40.
 *
 * Receta de prueba: rinde 24 porciones; harina 2.4 kg × $30 = $72 y leche 2.04 L × $10 = $20.40.
 * Tanda completa $92.40 → por porción $3.85 (lo que manda el SERVIDOR en `totalCost`). Precio de venta $35 → 11.0 %.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { cloneElement, type ReactElement, type ReactNode } from 'react'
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
const casilla = vi.hoisted(() => ({ ve: true }))
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => casilla.ve }))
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
  casilla.ve = true
  const arbol = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/venues/mi-negocio/pantalla']}>
        <Routes>
          <Route path="/venues/:slug/pantalla" element={cloneElement(ui)} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(arbol())
  return () => rerender(arbol())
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

  it('🔴 con «Precios» abierta le quitan «Ver costos»: regresa a «Recetas» (hz:e255fb63:D1, Codex panel r1 #3)', async () => {
    const otraVez = montar(<Recipes />)
    await asentar()
    fireEvent.click(screen.getByText('tabs.pricing', { exact: false }))
    await asentar()
    const conPrecios = document.body.textContent
    casilla.ve = false
    otraVez()
    await asentar()
    expect(document.body.textContent).not.toBe(conPrecios)
    expect(document.body.textContent).not.toMatch(/%|\$3\.85|\$92\.40/)
    expect(screen.getByText('Pan dulce')).toBeInTheDocument()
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

/** Una receta de un solo ingrediente, contado en piezas, en la forma del SERVIDOR (Decimal redondeado a 4). */
function recetaDeUnRenglon(o: {
  id: string
  portionYield: number
  totalCost: string
  quantity: string
  costPerUnit: string
  costPerServing: string
}) {
  return {
    ...RECETA,
    id: `r-${o.id}`,
    productId: o.id,
    portionYield: o.portionYield,
    totalCost: o.totalCost,
    lines: [
      {
        ...RECETA.lines[0],
        id: `l-${o.id}`,
        recipeId: `r-${o.id}`,
        quantity: o.quantity,
        unit: 'PIECE',
        costPerServing: o.costPerServing,
        rawMaterial: {
          ...RECETA.lines[0].rawMaterial,
          name: 'Huevo',
          unit: 'PIECE',
          costPerUnit: o.costPerUnit,
          avgCostPerUnit: o.costPerUnit,
        },
      },
    ],
  }
}
// $1.05 entre 6 = 0.175 por porción: el SERVIDOR guarda 0.1750.
const RECETA_105 = recetaDeUnRenglon({
  id: 'p2',
  portionYield: 6,
  totalCost: '0.1750',
  quantity: '1.050',
  costPerUnit: '1.0000',
  costPerServing: '0.1750',
})
// $100 entre 300 = 0.3333… por porción: el SERVIDOR guarda 0.3333, que por 300 daría $99.99.
const RECETA_300 = recetaDeUnRenglon({
  id: 'p3',
  portionYield: 300,
  totalCost: '0.3333',
  quantity: '100.000',
  costPerUnit: '1.0000',
  costPerServing: '0.3333',
})

describe('Redondeo: el costo por porción es el mismo centavo en todas las pantallas, y la tanda sale de los ingredientes', () => {
  beforeEach(() => {
    m.get.mockImplementation((url: string) => {
      if (/inventory\/products\/p2\/recipe/.test(url)) return Promise.resolve({ data: { data: RECETA_105 } })
      if (/inventory\/products\/p3\/recipe/.test(url)) return Promise.resolve({ data: { data: RECETA_300 } })
      if (/venues\/v1\/products/.test(url)) return Promise.resolve({ data: { data: [{ ...PRODUCTO, id: 'p2', recipe: RECETA_105 }] } })
      if (/menucategories/.test(url)) return Promise.resolve({ data: [PRODUCTO.category] })
      return Promise.resolve({ data: { data: [] } })
    })
  })

  it('$1.05 entre 6: editor, detalle y lista dicen el mismo costo por porción', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={{ id: 'p2', name: 'Pan dulce', price: 10 }} />)
    await asentar()
    const enElEditor = valorDe('recipes.fields.costPerServing')
    cleanup()

    montar(
      <RecipeDetailDialog
        open
        onOpenChange={() => undefined}
        product={{ ...PRODUCTO, id: 'p2', price: 10, recipe: RECETA_105 } as never}
      />,
    )
    const enElDetalle = valorDe('Costo por porción')
    cleanup()

    montar(<Recipes />)
    await asentar()
    expect(await screen.findByText(`${Currency(0.175)} / porción`)).toBeInTheDocument()

    expect(enElEditor).toBe(Currency(0.175))
    expect(enElDetalle).toBe(Currency(0.175))
  })

  it('$100 entre 300: editor y lista dicen la MISMA tanda (la porción guardada × 300) y la porción $0.33', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={{ id: 'p3', name: 'Pan dulce', price: 10 }} />)
    await asentar()
    expect(valorDe('recipes.fields.totalCost')).toBe(Currency(0.3333 * 300))
    expect(valorDe('recipes.fields.costPerServing')).toBe(Currency(0.33))
  })

  it('Codex r2: el insumo subió de precio y la receta aún no se recalcula ⇒ el editor NO usa el precio vivo', async () => {
    // Rinde 10, guardado $10 por porción (tanda $100); el insumo hoy cuesta $12 (tanda viva sería $120).
    const RECETA_VIEJA = recetaDeUnRenglon({
      id: 'p4',
      portionYield: 10,
      totalCost: '10.0000',
      quantity: '10.000',
      costPerUnit: '12.0000',
      costPerServing: '10.0000',
    })
    m.get.mockImplementation((url: string) => {
      if (/inventory\/products\/p4\/recipe/.test(url)) return Promise.resolve({ data: { data: RECETA_VIEJA } })
      return Promise.resolve({ data: { data: [] } })
    })
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={{ id: 'p4', name: 'Pan dulce', price: 50 }} />)
    await asentar()
    expect(valorDe('recipes.fields.totalCost')).toBe(Currency(100))
    expect(valorDe('recipes.fields.costPerServing')).toBe(Currency(10))
  })
})

describe('Ordenar la lista por costo, % y contribución', () => {
  // Por nombre: Agua, Bolillo, Café. Cada columna ordena distinto, así que se nota si no ordena o si ordena por otra cosa.
  const DE_UNA = (id: string, name: string, price: number, portionYield: number, totalCost: string) => ({
    ...PRODUCTO,
    id,
    name,
    price,
    recipe: { ...RECETA, id: `r-${id}`, productId: id, portionYield, totalCost, lines: [] },
  })
  const PRODUCTOS = [
    DE_UNA('a', 'Agua fresca', 20, 1, '10.0000'), // tanda 10 · porción 10 · 50 % · contribución 10
    DE_UNA('b', 'Bolillo', 35, 24, '3.8500'), // tanda 92.40 · porción 3.85 · 11 % · contribución 31.15
    DE_UNA('c', 'Café', 50, 2, '20.0000'), // tanda 40 · porción 20 · 40 % · contribución 30
  ]
  // Codex r2: con precio 0 (y costo 0) el % daba NaN y desordenaba la columna: esa fila va al final.
  const CON_DONA = [...PRODUCTOS, DE_UNA('d', 'Dona', 0, 1, '0.0000')]
  const orden = () =>
    screen
      .getAllByRole('row')
      .map(fila => CON_DONA.find(p => fila.textContent?.includes(p.name))?.name)
      .filter(Boolean)
  // El encabezado de la tabla; el mismo texto puede salir también en un filtro.
  const ordena = (encabezado: string) =>
    fireEvent.click(
      screen
        .getAllByText(encabezado)
        .find(el => el.closest('th'))!
        .closest('button')!,
    )

  beforeEach(() => {
    m.get.mockImplementation((url: string) => {
      if (/venues\/v1\/products/.test(url)) return Promise.resolve({ data: { data: PRODUCTOS } })
      if (/menucategories/.test(url)) return Promise.resolve({ data: [PRODUCTO.category] })
      return Promise.resolve({ data: { data: [] } })
    })
  })

  it.each([
    ['Recetas', 'pricing.fields.foodCostPercentage'],
    ['Precios', 'pricing.fields.foodCostPercentage'],
  ])('pestaña %s, «%s»: sin precio de venta va al final, no desordena', async (pestana, encabezado) => {
    m.get.mockImplementation((url: string) => {
      if (/venues\/v1\/products/.test(url)) return Promise.resolve({ data: { data: CON_DONA } })
      if (/menucategories/.test(url)) return Promise.resolve({ data: [PRODUCTO.category] })
      return Promise.resolve({ data: { data: [] } })
    })
    montar(<Recipes />)
    await asentar()
    await screen.findByText('Bolillo')
    if (pestana === 'Precios') {
      fireEvent.click(screen.getByText('recipes.tabs.pricing').closest('button')!)
      await waitFor(() => expect(screen.getAllByText(encabezado).some(el => el.closest('th'))).toBe(true))
    }
    ordena(encabezado)
    await waitFor(() => expect(orden()).toEqual(['Bolillo', 'Café', 'Agua fresca', 'Dona']))
  })

  it.each([
    ['Recetas', 'recipes.fields.totalCost', ['Agua fresca', 'Café', 'Bolillo']],
    ['Recetas', 'pricing.fields.foodCostPercentage', ['Bolillo', 'Café', 'Agua fresca']],
    ['Precios', 'pricing.fields.recipeCost', ['Bolillo', 'Agua fresca', 'Café']],
    ['Precios', 'pricing.fields.foodCostPercentage', ['Bolillo', 'Café', 'Agua fresca']],
    ['Precios', 'pricing.fields.contribution', ['Agua fresca', 'Café', 'Bolillo']],
  ])('pestaña %s, «%s»: ordena de menor a mayor y al revés', async (pestana, encabezado, ascendente) => {
    montar(<Recipes />)
    await asentar()
    await screen.findByText('Bolillo')
    if (pestana === 'Precios') {
      fireEvent.click(screen.getByText('recipes.tabs.pricing').closest('button')!)
      await waitFor(() => expect(screen.getAllByText(encabezado).some(el => el.closest('th'))).toBe(true))
    }

    ordena(encabezado)
    await waitFor(() => expect(orden()).toEqual(ascendente))
    ordena(encabezado)
    await waitFor(() => expect(orden()).toEqual([...ascendente].reverse()))
  })
})

describe('Editar receta sin precio de venta', () => {
  it('el % de costo no dice «Infinity%»', async () => {
    montar(<RecipeDialog open onOpenChange={() => undefined} mode="edit" product={{ id: 'p1', name: 'Pan dulce', price: 0 }} />)
    await asentar()

    expect(valorDe('pricing.fields.foodCostPercentage')).toBe('—')
  })
})
