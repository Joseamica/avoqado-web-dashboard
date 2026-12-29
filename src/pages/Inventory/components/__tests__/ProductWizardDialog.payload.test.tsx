/** Exact calls observed through the real form before the single-page visual change. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

const menu = vi.hoisted(() => ({
  getMenuCategories: vi.fn(),
  getModifierGroups: vi.fn(),
  getIvaPorProducto: vi.fn(),
  IVA_QUERY_KEY: (venueId: string) => ['iva-por-producto', venueId] as const,
}))
vi.mock('@/services/menu.service', () => menu)
const inventory = vi.hoisted(() => ({
  productWizardApi: {
    shouldUseInventory: vi.fn(),
    getWizardProgress: vi.fn(),
    createProductWithInventory: vi.fn(),
    configureSimpleStock: vi.fn(),
    configureRecipe: vi.fn(),
  },
  rawMaterialsApi: { getAll: vi.fn() },
  recipesApi: { get: vi.fn(), update: vi.fn() },
  productInventoryApi: { switchInventoryMethod: vi.fn() },
}))
vi.mock('@/services/inventory.service', () => inventory)
const groups = vi.hoisted(() => ({ createProductGroup: vi.fn(), listOptionLibrary: vi.fn() }))
vi.mock('@/services/productGroups.service', () => groups)
const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api', () => ({ default: http }))
const fiscal = vi.hoisted(() => ({ searchSatCatalog: vi.fn() }))
vi.mock('@/services/cfdi.service', () => ({ cfdiService: fiscal }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'v1',
    venueSlug: 'mi-tienda',
    fullBasePath: '/venues/mi-tienda',
    venue: { id: 'v1', organizationId: 'o1' },
  }),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const access = vi.hoisted(() => ({ cfdi: false }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useVenueTier: () => ({}),
  useTierFeatureAccess: (code: string) => ({
    hasAccess: code === 'CFDI' ? access.cfdi : true,
    isResolved: true,
    isLoading: false,
    requiredTier: 'PRO',
  }),
}))
vi.mock('@/hooks/use-print-stations', () => ({
  usePrintStations: () => ({ data: [{ id: 'station1', name: 'Empaque', active: true }], isLoading: false }),
}))
vi.mock('@/hooks/use-terminology', () => ({ useTerminology: () => ({ term: (key: string) => key }) }))
// Stable functions mirror the uploader's setters; vi.fn implementations are reset by Vitest.
vi.mock('@/hooks/use-image-uploader', () => {
  const uploader = {
    uploading: false,
    imageUrl: null,
    imageForCrop: null,
    crop: { x: 0, y: 0 },
    zoom: 1,
    onCropComplete: () => undefined,
    handleFileUpload: () => undefined,
    handleCropConfirm: () => undefined,
    handleFileRemove: () => undefined,
    resetImage: () => undefined,
    setImageForCrop: () => undefined,
    setCrop: () => undefined,
    setZoom: () => undefined,
  }
  return { useImageUploader: () => uploader }
})
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es-MX' } }),
}))

import { ProductWizardDialog } from '../ProductWizardDialog'
import type { ProductType } from '@/services/inventory.service'

const existingProduct = {
  id: 'p1',
  name: 'Café en grano',
  description: 'Tueste medio',
  price: 250,
  type: 'REGULAR',
  categoryId: 'c1',
  imageUrl: 'https://cdn.example.com/cafe.jpg',
  sku: 'CAFE-001',
  gtin: '7501234567893',
  soldByWeight: false,
  modifierGroups: [{ groupId: 'm1', group: { id: 'm1', name: 'Empaque de regalo' } }],
  printStationId: 'station1',
  satProductKey: '50201706',
  satUnitKey: 'H87',
  ivaTratamiento: 'IVA_16',
}
const rawMaterials = [
  { id: 'rm1', name: 'Café molido', unit: 'KILOGRAM', category: 'BEVERAGES', costPerUnit: 200, currentStock: 10 },
  { id: 'rm2', name: 'Leche', unit: 'LITER', category: 'DAIRY', costPerUnit: 30, currentStock: 20 },
]

function mount({ mode = 'create', productType = 'REGULAR' }: { mode?: 'create' | 'edit'; productType?: ProductType } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ProductWizardDialog
          open
          onOpenChange={() => undefined}
          mode={mode}
          productType={productType}
          {...(mode === 'edit' ? { productId: 'p1' } : {})}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// After the visual change optional fields may need their public opener; before it, fields already exist.
async function openOptional(section: string) {
  const opener = document.querySelector<HTMLElement>(`[data-tour="product-wizard-add-${section}"]`)
  if (opener) {
    await waitFor(() => expect(opener).toBeEnabled())
    await userEvent.click(opener)
  }
}
function change(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } })
}
async function fillProduct(name = 'Libreta', price = '85', category = true) {
  change(await screen.findByPlaceholderText('wizard.step1.namePlaceholder'), name)
  change(screen.getByLabelText(/^wizard\.step1\.price/), price)
  if (category) {
    await userEvent.click(screen.getByPlaceholderText('wizard.step1.categoryPlaceholder'))
    await userEvent.click(await screen.findByRole('option', { name: 'General' }))
  }
}
async function saveCreate() {
  await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
  await waitFor(() => expect(inventory.productWizardApi.createProductWithInventory).toHaveBeenCalledTimes(1))
  expect(groups.createProductGroup).not.toHaveBeenCalled()
  expect(http.put).not.toHaveBeenCalled()
  return inventory.productWizardApi.createProductWithInventory.mock.calls
}
async function enableInventory() {
  await openOptional('inventory')
  await waitFor(() => expect(screen.getByRole('radio', { name: /wizard\.step2\.quantityTracking/ })).toBeChecked())
}
async function addIngredient(name: string, quantity: string, optional = false, variable?: string) {
  await userEvent.click(document.querySelector('[data-tour="product-wizard-add-ingredient"]') as HTMLElement)
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(name) }))
  change(screen.getByLabelText(/^recipes\.ingredients\.quantity/), quantity)
  if (optional) {
    await userEvent.click(screen.getByRole('checkbox', { name: 'recipes.ingredients.optional' }))
    change(screen.getByLabelText('recipes.ingredients.substituteNotes'), 'Puede ser vegetal')
  }
  if (variable !== undefined) {
    await userEvent.click(screen.getByRole('button', { name: /variableIngredient/ }))
    await userEvent.click(screen.getByRole('switch', { name: /variableIngredient/ }))
    if (variable) {
      // jsdom no trae lo que Radix usa del puntero: se abre con el teclado.
      Element.prototype.scrollIntoView ??= () => undefined
      screen.getByRole('combobox', { name: /linkedModifierGroup/ }).focus()
      await userEvent.keyboard('{Enter}')
      await userEvent.click(await screen.findByRole('option', { name: variable }))
    }
  }
  await userEvent.click(screen.getByRole('button', { name: 'save' }))
  await waitFor(() => expect(screen.queryByLabelText(/^recipes\.ingredients\.quantity/)).not.toBeInTheDocument())
}

beforeEach(() => {
  access.cfdi = false
  menu.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'General' }])
  menu.getModifierGroups.mockResolvedValue([{ id: 'm1', name: 'Empaque de regalo', modifiers: [] }])
  menu.getIvaPorProducto.mockResolvedValue({
    encendido: true,
    habilitadoAt: null,
    contabilidad: false,
    bloqueos: [],
    avisos: [],
    facturasSinSello: [],
  })
  inventory.productWizardApi.shouldUseInventory.mockResolvedValue({ data: { data: { hasInventoryFeature: true } } })
  inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: null, details: null } } })
  inventory.productWizardApi.createProductWithInventory.mockResolvedValue({ data: { data: { productId: 'p9' } } })
  inventory.productWizardApi.configureSimpleStock.mockResolvedValue({})
  inventory.productWizardApi.configureRecipe.mockResolvedValue({})
  inventory.rawMaterialsApi.getAll.mockResolvedValue({ data: { data: rawMaterials } })
  inventory.recipesApi.get.mockResolvedValue({ data: { data: null } })
  inventory.recipesApi.update.mockResolvedValue({})
  groups.listOptionLibrary.mockResolvedValue([])
  groups.createProductGroup.mockResolvedValue({ groupId: 'g1', productIds: ['p1', 'p2'], categoryId: 'c1' })
  http.get.mockResolvedValue({ data: { data: existingProduct } })
  http.put.mockResolvedValue({ data: {} })
  fiscal.searchSatCatalog.mockImplementation(async (_venue, type) =>
    type === 'product' ? [{ key: '53121603', description: 'Bolsas' }] : [{ key: 'H87', description: 'Pieza' }],
  )
})

describe('ProductWizardDialog: observed request contracts before the visual move', () => {
  it('creates a regular product with only name, price and category', async () => {
    mount()
    await fillProduct()
    expect(await saveCreate()).toMatchInlineSnapshot(`
      [
        [
          "v1",
          {
            "inventory": {
              "useInventory": false,
            },
            "product": {
              "categoryId": "c1",
              "description": "",
              "modifierGroupIds": [],
              "name": "Libreta",
              "price": 85,
              "printStationId": null,
              "soldByWeight": false,
              "type": "REGULAR",
            },
          },
        ],
      ]
    `)
  })

  it('creates quantity stock, including an explicitly entered zero', async () => {
    mount()
    await fillProduct('Vaso', '55')
    await enableInventory()
    change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '0')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '12.5')
    change(screen.getByLabelText(/^wizard\.step3\.reorderPoint/), '4')
    expect(await saveCreate()).toMatchInlineSnapshot(`
      [
        [
          "v1",
          {
            "inventory": {
              "inventoryMethod": "QUANTITY",
              "useInventory": true,
            },
            "product": {
              "categoryId": "c1",
              "description": "",
              "modifierGroupIds": [],
              "name": "Vaso",
              "price": 55,
              "printStationId": null,
              "soldByWeight": false,
              "type": "REGULAR",
            },
            "simpleStock": {
              "costPerUnit": 12.5,
              "initialStock": 0,
              "reorderPoint": 4,
              "unit": "UNIT",
            },
          },
        ],
      ]
    `)
  })

  it('creates a recipe with two ingredients and the optional recipe details', async () => {
    mount({ productType: 'FOOD_AND_BEV' })
    await fillProduct('Café con leche', '45')
    await enableInventory()
    await userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ }))
    change(screen.getByLabelText(/^recipes\.fields\.portionYield/), '2')
    await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
    change(screen.getByLabelText('recipes.fields.prepTime'), '5')
    change(screen.getByLabelText('recipes.fields.cookTime'), '3')
    change(screen.getByLabelText('recipes.fields.notes'), 'Servir caliente')
    await addIngredient('Café molido', '0.04')
    await addIngredient('Leche', '0.3', true)
    expect(await saveCreate()).toMatchInlineSnapshot(`
      [
        [
          "v1",
          {
            "inventory": {
              "inventoryMethod": "RECIPE",
              "useInventory": true,
            },
            "product": {
              "categoryId": "c1",
              "description": "",
              "modifierGroupIds": [],
              "name": "Café con leche",
              "price": 45,
              "printStationId": null,
              "soldByWeight": false,
              "type": "FOOD_AND_BEV",
            },
            "recipe": {
              "cookTime": 3,
              "ingredients": [
                {
                  "isOptional": false,
                  "isVariable": false,
                  "linkedModifierGroupId": null,
                  "quantity": 0.04,
                  "rawMaterialId": "rm1",
                  "unit": "KILOGRAM",
                },
                {
                  "isOptional": true,
                  "isVariable": false,
                  "linkedModifierGroupId": null,
                  "quantity": 0.3,
                  "rawMaterialId": "rm2",
                  "substituteNotes": "Puede ser vegetal",
                  "unit": "LITER",
                },
              ],
              "notes": "Servir caliente",
              "portionYield": 2,
              "prepTime": 5,
            },
          },
        ],
      ]
    `)
  }, 20000)

  it('sends trimmed codes and kilogram units for weight sales', async () => {
    mount()
    await fillProduct('Nuez a granel', '320')
    await openOptional('codes')
    change(screen.getByLabelText(/^SKU/), '  NUEZ-01  ')
    change(screen.getByLabelText(/^GTIN/), '  7501234567893  ')
    await openOptional('weight')
    await userEvent.click(screen.getByRole('switch', { name: 'wizard.step1.soldByWeight' }))
    expect(await saveCreate()).toMatchInlineSnapshot(`
      [
        [
          "v1",
          {
            "inventory": {
              "useInventory": false,
            },
            "product": {
              "categoryId": "c1",
              "description": "",
              "gtin": "7501234567893",
              "modifierGroupIds": [],
              "name": "Nuez a granel",
              "price": 320,
              "printStationId": null,
              "sku": "NUEZ-01",
              "soldByWeight": true,
              "type": "REGULAR",
              "unit": "KILOGRAM",
            },
          },
        ],
      ]
    `)
  })

  it('sends description, modifier, print station and CFDI choices', async () => {
    access.cfdi = true
    mount()
    await fillProduct('Bolsa de regalo', '50')
    await openOptional('description')
    change(screen.getByPlaceholderText('wizard.step1.descriptionPlaceholder'), 'Papel reciclado')
    await openOptional('modifiers')
    await userEvent.click(screen.getByPlaceholderText('wizard.step1.selectModifierGroups'))
    await userEvent.click(await screen.findByRole('option', { name: 'Empaque de regalo' }))
    await openOptional('preparation')
    await userEvent.click(within(document.querySelector('[data-tour="print-station-field"]') as HTMLElement).getByRole('combobox'))
    await userEvent.click(await screen.findByRole('option', { name: 'Empaque' }))
    const sat = within(document.querySelector('[data-tour="product-sat-keys"]') as HTMLElement)
    await userEvent.click(sat.getAllByRole('combobox')[0])
    await userEvent.click(await screen.findByRole('option', { name: /53121603/ }))
    await userEvent.click(sat.getAllByRole('combobox')[1])
    await userEvent.click(await screen.findByRole('option', { name: /H87/ }))
    expect(await saveCreate()).toMatchInlineSnapshot(`
      [
        [
          "v1",
          {
            "inventory": {
              "useInventory": false,
            },
            "product": {
              "categoryId": "c1",
              "description": "Papel reciclado",
              "modifierGroupIds": [
                "m1",
              ],
              "name": "Bolsa de regalo",
              "price": 50,
              "printStationId": "station1",
              "satProductKey": "53121603",
              "satUnitKey": "H87",
              "soldByWeight": false,
              "type": "REGULAR",
            },
          },
        ],
      ]
    `)
  })

  it('saving without changing anything sends no product data (hz:2cf27d4c:D3)', async () => {
    access.cfdi = true
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "/api/v1/dashboard/venues/v1/products/p1",
          {
            "expectedInventoryMethod": null,
            "trackInventory": false,
          },
        ],
      ]
    `)
    expect(inventory.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
  })

  // Lecturas del saldo hechas ANTES del POST de existencias (después, el cierre refresca las consultas: eso no cuenta).
  const lecturasAntesDelEnvio = () => {
    const envio = inventory.productWizardApi.configureSimpleStock.mock.invocationCallOrder[0]
    return inventory.productWizardApi.getWizardProgress.mock.invocationCallOrder.filter(orden => orden < envio).length
  }
  const conStock = (details: Record<string, unknown> = {}) => ({
    data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 20, ...details } } },
  })

  // D7: abres con 7, se venden 2 (quedan 5) y guardas un cambio de nombre. Reenviar el 7 que se leyó al abrir regresaba las
  // existencias a 7, porque el SERVIDOR las escribe como número absoluto y anota la diferencia como ajuste.
  it('saving only the product never resends the stock it read when opening', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).toEqual({})
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).toHaveBeenCalledTimes(1)
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  // Codex r1: el asistente enseña el inventario de un producto con el método puesto y el seguimiento apagado (la app móvil lo deja así).
  // Guardar lo prende, como siempre; las existencias van las de este momento.
  it('saving a product with tracking off turns it on without sending any stock', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, trackInventory: false } } })
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    const lecturas = inventory.productWizardApi.getWizardProgress.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[1]).toEqual(['/api/v1/dashboard/venues/v1/products/p1', { inventoryMethod: 'QUANTITY', trackInventory: true }])
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).not.toHaveProperty('initialStock')
    expect(lecturasAntesDelEnvio()).toBe(lecturas) // ya no se relee el saldo antes de escribir
  })

  it('with tracking off and no cost, saving still changes only the product', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, trackInventory: false } } })
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock({ costPerUnit: 0 }))
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ description: 'wizard.step3.costPerUnitMinimum' }))
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  // Codex r2: el intento fallido de pasar a receta pudo dejar el método cambiado en el SERVIDOR; volver a «Por cantidad» debe reescribirlo.
  it('after a failed switch to recipe, going back to quantity configures it again', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    inventory.recipesApi.update.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Falló la receta' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    await userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ }))
    await addIngredient('Café molido', '0.04')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Falló la receta' })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())
    await userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.quantityTracking/ }))
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[http.put.mock.calls.length - 1]).toEqual(['/api/v1/dashboard/venues/v1/products/p1', { inventoryMethod: 'QUANTITY', trackInventory: true }])
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).not.toHaveProperty('initialStock')
  })

  // Otro aparato cambió el método con la ventana abierta y la lectura se refrescó: sin tocar nada no se le regresa, ni se borra su receta.
  it('if the method changed elsewhere while open, saving only the product does not switch it back', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ProductWizardDialog open onOpenChange={() => undefined} mode="edit" productType="REGULAR" productId="p1" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: { recipeId: 'r1' } } } })
    await act(async () => { await client.refetchQueries({ queryKey: ['product-wizard-progress', 'v1', 'p1'] }) })
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).toHaveBeenCalledTimes(1)
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  // Codex r4 (AJENO): sin saldo en la relectura se mandaban las existencias de la apertura (7) sobre las reales (5). Ya no se relee ni se
  // manda nada: el SERVIDOR deja el saldo como esté.
  it('changing only the cost never sends the stock read when opening', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '30')
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: null, details: null } } })
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).toEqual({ unit: 'UNIT', costPerUnit: 30, keepRecipe: true })
  })

  // Codex r3: tras un envío que falló, un número que el usuario escribió sigue mandando aunque coincida con el de la apertura.
  it.each([
    ['corrects back to the original number', '7', 7],
    ['retries the number it typed', '9', 9],
  ])('after a failed stock save, a user who %s gets that number', async (_caso, segundo, esperado) => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    inventory.productWizardApi.configureSimpleStock.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Sin respuesta' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    const existencias = await screen.findByDisplayValue('7')
    change(existencias, '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Sin respuesta' })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())
    change(existencias, segundo)
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock({ currentStock: esperado === 7 ? 9 : 7 })) // el SERVIDOR quedó distinto
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(2))
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[1][2]).toMatchObject({ initialStock: esperado })
  })

  // Codex r3: el PUT que apaga el inventario pudo aplicarse aunque contestara error; al volver a agregarlo hay que prenderlo de nuevo.
  it('after a failed removal of inventory, adding it back turns tracking on again', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    const seccion = () => document.querySelector('[data-tour="product-wizard-optional-inventory"]') as HTMLElement
    await userEvent.click(within(seccion()).getByRole('button', { name: 'wizard.optional.remove' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'wizard.optional.confirmRemove' }))
    http.put.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Sin respuesta' } } })
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Sin respuesta' })))
    await openOptional('inventory')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[http.put.mock.calls.length - 1]).toEqual(['/api/v1/dashboard/venues/v1/products/p1', { inventoryMethod: 'QUANTITY', trackInventory: true }])
  })

  it('typing and restoring the same stock is not a change', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    const existencias = await screen.findByDisplayValue('7')
    change(existencias, '9')
    change(existencias, '7')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  it('a stock the user typed is sent as typed through both product PUTs and the stock service', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    change(await screen.findByDisplayValue('7'), '9')
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock({ currentStock: 5 })) // lo que escribió manda
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[1]).toEqual(['/api/v1/dashboard/venues/v1/products/p1', { inventoryMethod: 'QUANTITY', trackInventory: true }])
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls).toEqual([
      ['v1', 'p1', { initialStock: 9, unit: 'UNIT', keepRecipe: true }],
    ])
  })

  // El SERVIDOR acepta mínimo y costo sin existencias: si nadie las tocó, no viajan (antes se releía el saldo y quedaban milisegundos
  // para pisar una venta). 10 es, además, el valor inicial del formulario: `dirtyFields` no vería el cambio de 3 a 10.
  it.each([
    ['minimum', /^wizard\.step3\.reorderPoint/, '10', { reorderPoint: 10 }],
    ['cost', /^wizard\.step3\.costPerUnit/, '30', { costPerUnit: 30 }],
  ])('changing only the %s sends no stock at all', async (_campo, etiqueta, valor, esperado) => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    const lecturas = inventory.productWizardApi.getWizardProgress.mock.calls.length
    change(screen.getByLabelText(etiqueta), valor)
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).toEqual({ unit: 'UNIT', keepRecipe: true, ...esperado })
    expect(lecturasAntesDelEnvio()).toBe(lecturas)
  })

  // Codex r4 #1: cada paso manda la versión que dejó el anterior; si alguien cambió el producto en medio, el SERVIDOR contesta 409.
  it('chains the product version from each step into the next one', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    http.put
      .mockResolvedValueOnce({ data: { data: { updatedAt: '2026-11-05T18:00:00.001Z' } } })
      .mockResolvedValueOnce({ data: { data: { updatedAt: '2026-11-05T18:00:00.002Z' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    change(await screen.findByDisplayValue('7'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).not.toHaveProperty('expectedUpdatedAt') // el primero no: sólo cambia datos del producto
    expect(http.put.mock.calls[1][1]).toEqual({ inventoryMethod: 'QUANTITY', trackInventory: true, expectedUpdatedAt: '2026-11-05T18:00:00.001Z' })
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).toMatchObject({ initialStock: 9, expectedUpdatedAt: '2026-11-05T18:00:00.002Z' })
    // Codex r2 de la ronda 5: lo que lleva versión no se reintenta solo (src/api.ts repite la petición si se pierde la respuesta, y la
    // repetición chocaría con su propia versión). Si falla, se avisa y la persona vuelve a guardar con una versión nueva.
    expect(http.put.mock.calls[1][2]).toEqual({ _retry: true })
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][3]).toEqual({ _retry: true })
  })

  // Codex r1 (ronda 5) #2: la receta también lleva la versión en su activación.
  it('a recipe save also chains the product version into the activation', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    inventory.recipesApi.get.mockResolvedValue({
      data: { data: { portionYield: 1, lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '1', unit: 'KILOGRAM', isOptional: false }] } },
    })
    http.put.mockResolvedValueOnce({ data: { data: { updatedAt: '2026-11-05T18:00:00.001Z' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findAllByText('Café molido', { selector: 'p' })
    change(document.getElementById('portionYield')!, '2')
    await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[1][1]).toEqual({ inventoryMethod: 'RECIPE', trackInventory: true, expectedUpdatedAt: '2026-11-05T18:00:00.001Z' })
  })

  it('a product that changed while saving shows the server message and does not offer a conversion', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    http.put.mockResolvedValueOnce({ data: { data: { updatedAt: '2026-11-05T18:00:00.001Z' } } }).mockRejectedValueOnce({
      response: { status: 409, data: { code: 'PRODUCT_CHANGED', message: 'Este producto cambió mientras se guardaba' } },
    })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    change(await screen.findByDisplayValue('7'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Este producto cambió mientras se guardaba' })))
    expect(screen.queryByText('conversion.toQuantity.title')).not.toBeInTheDocument()
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  // Existencias en blanco: antes viajaba `null` y el SERVIDOR contestaba «Expected number, received null».
  it('blank stock asks for it in the form and sends nothing', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    change(await screen.findByDisplayValue('7'), '')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByText('wizard.step3.initialStockRequired')).toBeInTheDocument()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).not.toHaveBeenCalled()
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  // Venta por peso: las existencias llevan 3 decimales. `step="0.01"` frenaba «Guardar», también en un cambio de nombre.
  it.each([
    ['already saved', async () => undefined],
    ['typed', async () => change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '2.375')],
  ])('a stock with 3 decimals %s does not stop the save', async (_caso, accion) => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock({ currentStock: 1.125 }))
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('1.125')
    await accion()
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalled())
  })

  // D8: ninguna columna guarda un umbral por producto; lo que avisa es el mínimo (cantidad) o 5 porciones (receta).
  it('does not offer a per-product low stock threshold that nothing saves', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('7')
    expect(screen.queryByLabelText('lowStockThreshold.label')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/^wizard\.step3\.reorderPoint/)).toBeInTheDocument()
  })

  // Un producto por cantidad puede no tener costo. El campo salía en 0, el mínimo del navegador frenaba «Guardar» y el servidor
  // tampoco acepta costo 0: no se podía cambiar nada del producto (D2).
  it.each([0, null])('saves a change to a product whose cost is %s without touching its stock', async costPerUnit => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit } } },
    })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    expect(screen.getByLabelText(/wizard\.step3\.costPerUnit/)).toHaveValue(null)
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).toEqual({})
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).toHaveBeenCalledTimes(1)
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  it('asks for the cost before saving a stock change on a product without one', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 0 } } },
    })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    change(await screen.findByDisplayValue('7'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).not.toHaveBeenCalled()
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'wizard.step3.costPerUnitMinimum' }))
  })

  // El SERVIDOR manda `minimumStock`: leer `reorderPoint` llenaba el campo con 10 y guardar pisaba el mínimo real (D3).
  // 0 es un mínimo válido, y un decimal (venta por peso) no debe frenar «Guardar» por el `step` del campo.
  it.each([0, 3, 2.5])('shows a saved minimum of %s and leaves it alone when saving without touching it', async minimumStock => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock, reservedStock: 0, costPerUnit: 20 } } },
    })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    expect(screen.getByLabelText(/^wizard\.step3\.reorderPoint/)).toHaveValue(minimumStock)
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
  })

  it('edits existing recipe ingredients through recipesApi.update', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    inventory.recipesApi.get.mockResolvedValue({
      data: {
        data: {
          portionYield: 2,
          prepTime: 5,
          cookTime: 3,
          notes: 'Servir caliente',
          lowStockThreshold: 6,
          lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM', isOptional: false }],
        },
      },
    })
    mount({ mode: 'edit', productType: 'FOOD_AND_BEV' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findAllByText('Café molido', { selector: 'p' })
    change(document.getElementById('portionYield')!, '3')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "/api/v1/dashboard/venues/v1/products/p1",
          {
            "expectedInventoryMethod": "RECIPE",
          },
        ],
        [
          "/api/v1/dashboard/venues/v1/products/p1",
          {
            "inventoryMethod": "RECIPE",
            "trackInventory": true,
          },
        ],
      ]
    `)
    expect(inventory.recipesApi.update.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "v1",
          "p1",
          {
            "portionYield": 3,
          },
        ],
      ]
    `)
    expect(inventory.productWizardApi.configureRecipe).not.toHaveBeenCalled()
  })

  // hz:e8fc64b1:D5: el interruptor se veía prendido y al guardar se perdía sin avisar.
  const tipoDeLeche = { id: 'm2', name: 'Tipo de leche', modifiers: [{ id: 'x1', name: 'Almendra', inventoryMode: 'SUBSTITUTION', rawMaterialId: 'rm3' }] }
  const lecheVariable = {
    rawMaterialId: 'rm2',
    rawMaterial: { name: 'Leche' },
    quantity: '0.3',
    unit: 'LITER',
    isOptional: false,
    isVariable: true,
    linkedModifierGroupId: 'm2',
    linkedModifierGroup: { id: 'm2', name: 'Tipo de leche' },
  }
  const conLecheVariable = {
    data: {
      data: {
        portionYield: 1,
        lines: [lecheVariable, { rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM', isOptional: false }],
      },
    },
  }
  const lecheComoViaja = expect.objectContaining({ rawMaterialId: 'rm2', isVariable: true, linkedModifierGroupId: 'm2' })
  const abrirReceta = async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    inventory.recipesApi.get.mockResolvedValue(conLecheVariable)
    mount({ mode: 'edit', productType: 'FOOD_AND_BEV' })
    await screen.findAllByText('Leche', { selector: 'p' })
  }

  it('🔴 «Ingrediente Variable» viaja con su grupo al dar de alta, y se ve en la lista (D5)', async () => {
    menu.getModifierGroups.mockResolvedValue([tipoDeLeche])
    mount({ productType: 'FOOD_AND_BEV' })
    await fillProduct('Café con leche', '45')
    await enableInventory()
    await userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ }))
    await addIngredient('Leche', '0.3', false, 'Tipo de leche')
    expect(screen.getByText('recipes.ingredients.variableIngredient')).toBeInTheDocument()
    const [[, body]] = await saveCreate()
    expect(body.recipe.ingredients).toEqual([lecheComoViaja])
  })

  it('🔴 quitar otro ingrediente no le quita lo variable al que ya lo tenía (D5)', async () => {
    await abrirReceta()
    expect(screen.getByText('recipes.ingredients.variableIngredient')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'delete' })[1])
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(inventory.recipesApi.update.mock.calls[0][2]).toEqual({ lines: [lecheComoViaja] })
  })

  it('volver a agregar como fijo uno que era variable lo dice, para que no se quede como estaba (D5)', async () => {
    await abrirReceta()
    await userEvent.click(screen.getAllByRole('button', { name: 'delete' })[0])
    await addIngredient('Leche', '0.3')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(inventory.recipesApi.update.mock.calls[0][2].lines[1]).toMatchObject({ rawMaterialId: 'rm2', isVariable: false, linkedModifierGroupId: null })
  })

  it('prenderlo sin elegir grupo no lo agrega y dice qué falta junto al campo (D5)', async () => {
    menu.getModifierGroups.mockResolvedValue([tipoDeLeche])
    mount({ productType: 'FOOD_AND_BEV' })
    await fillProduct('Café con leche', '45')
    await enableInventory()
    await userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ }))
    await addIngredient('Leche', '0.3', false, '').catch(() => undefined) // la ventana no se cierra
    expect(screen.getByText('recipes.ingredients.linkedModifierGroupRequired')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('switch', { name: /variableIngredient/ }))
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(screen.queryByLabelText(/^recipes\.ingredients\.quantity/)).not.toBeInTheDocument())
  })

  it('creates the existing family contract instead of a standalone product', async () => {
    mount()
    await fillProduct('Playera básica', '199')
    await openOptional('variants')
    await userEvent.click(screen.getByRole('checkbox', { name: /alta\.casilla/ }))
    change(screen.getByLabelText('opciones.nombre'), 'Talla')
    change(screen.getByLabelText('opciones.valores'), 'S, M,')
    change(screen.getByLabelText('tabla.precioTodas'), '199')
    await userEvent.click(screen.getByRole('button', { name: 'tabla.aplicarTodas' }))
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    await waitFor(() => expect(groups.createProductGroup).toHaveBeenCalledTimes(1))
    expect(groups.createProductGroup.mock.calls).toMatchInlineSnapshot(`
      [
        [
          "v1",
          {
            "categoryId": "c1",
            "modifierGroupIds": [],
            "name": "Playera básica",
            "options": [
              {
                "name": "Talla",
                "values": [
                  "S",
                  "M",
                ],
              },
            ],
            "printStationId": null,
            "trackInventory": false,
            "type": "REGULAR",
            "variants": [
              {
                "price": 199,
                "values": [
                  "S",
                ],
              },
              {
                "price": 199,
                "values": [
                  "M",
                ],
              },
            ],
          },
        ],
      ]
    `)
    expect(inventory.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
    expect(http.put).not.toHaveBeenCalled()
  })

  it.each(['APPOINTMENTS_SERVICE', 'CLASS'] as const)('preserves %s fields and excludes inventory and modifiers', async productType => {
    mount({ productType })
    await fillProduct(productType === 'CLASS' ? 'Yoga' : 'Corte', '200')
    change(screen.getByLabelText(productType === 'CLASS' ? /Cupo máximo de participantes/ : /Duración \(minutos\)/), '60')
    expect(screen.queryByRole('switch', { name: 'wizard.step2.useInventory' })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('wizard.step1.selectModifierGroups')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /alta\.casilla/ })).not.toBeInTheDocument()
    expect(await saveCreate()).toStrictEqual([
      [
        'v1',
        {
          product:
            productType === 'CLASS'
              ? {
                  name: 'Yoga',
                  description: '',
                  price: 200,
                  soldByWeight: false,
                  categoryId: 'c1',
                  maxParticipants: 60,
                  printStationId: null,
                  type: 'CLASS',
                }
              : {
                  name: 'Corte',
                  description: '',
                  price: 200,
                  soldByWeight: false,
                  categoryId: 'c1',
                  duration: 60,
                  printStationId: null,
                  type: 'APPOINTMENTS_SERVICE',
                },
          inventory: { useInventory: false },
        },
      ],
    ])
  })

  it.each(['DIGITAL', 'DONATION'] as const)('excludes category, inventory and modifiers for %s', async productType => {
    mount({ productType })
    await fillProduct(productType === 'DIGITAL' ? 'Guía digital' : 'Donativo', '100', false)
    expect(screen.queryByPlaceholderText('wizard.step1.categoryPlaceholder')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'wizard.step2.useInventory' })).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText('wizard.step1.selectModifierGroups')).not.toBeInTheDocument()
    expect(await saveCreate()).toStrictEqual([
      [
        'v1',
        {
          product:
            productType === 'DIGITAL'
              ? { name: 'Guía digital', description: '', price: 100, soldByWeight: false, printStationId: null, type: 'DIGITAL' }
              : { name: 'Donativo', description: '', price: 100, soldByWeight: false, printStationId: null, type: 'DONATION' },
          inventory: { useInventory: false },
        },
      ],
    ])
  })
})

// Los PUT de la edición no eran mutaciones: «Guardar» seguía activo mientras iban en camino y un doble clic guardaba dos veces (D4).
describe('ProductWizardDialog: un solo guardado por clic', () => {
  const diferida = () => {
    let resolve!: (value: unknown) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise((si, no) => {
      resolve = si
      reject = no
    })
    return { promise, resolve, reject }
  }
  const conStock = (costPerUnit: number) => ({
    data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit } } },
  })
  const receta = {
    data: { data: { portionYield: 1, lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '1', unit: 'KILOGRAM', isOptional: false }] } },
  }
  const stock = inventory.productWizardApi.configureSimpleStock
  const guardarBtn = () => screen.getByRole('button', { name: 'save' })
  const caminos = {
    'sin inventario': { preparar: () => undefined, listo: 'Café en grano', puts: 1, stock: 0, receta: 0 },
    'por cantidad con existencias tocadas': { preparar: () => inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock(20)), listo: '7', puts: 2, stock: 1, receta: 0 },
    'por cantidad con costo sin tocar el inventario': { preparar: () => inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock(20)), listo: '7', puts: 1, stock: 0, receta: 0 },
    'por cantidad sin costo ni tocar el inventario': { preparar: () => inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock(0)), listo: '7', puts: 1, stock: 0, receta: 0 },
    receta: {
      preparar: () => {
        inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
        inventory.recipesApi.get.mockResolvedValue(receta)
      },
      listo: 'Café en grano',
      puts: 2,
      stock: 0,
      receta: 1,
    },
    'receta sin tocarla': {
      preparar: () => {
        inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
        inventory.recipesApi.get.mockResolvedValue(receta)
      },
      listo: 'Café en grano',
      puts: 1,
      stock: 0,
      receta: 0,
    },
  }
  const abrirEdicion = async (camino: keyof typeof caminos) => {
    caminos[camino].preparar()
    mount({ mode: 'edit', productType: camino.startsWith('receta') ? 'FOOD_AND_BEV' : 'REGULAR' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue(caminos[camino].listo)
    if (camino.startsWith('receta')) await screen.findAllByText('Café molido', { selector: 'p' })
    if (camino === 'receta') change(document.getElementById('portionYield')!, '2')
    if (camino === 'por cantidad con existencias tocadas') change(screen.getByDisplayValue('7'), '8')
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
  }
  const asentar = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })

  it.each(Object.keys(caminos) as Array<keyof typeof caminos>)('%s: el doble clic guarda una sola vez', async camino => {
    await abrirEdicion(camino)
    const put = diferida()
    http.put.mockReturnValueOnce(put.promise)
    await userEvent.dblClick(guardarBtn())
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(guardarBtn()).toBeDisabled()
    await act(async () => { put.resolve({ data: {} }); await put.promise })
    await asentar()
    expect({ puts: http.put.mock.calls.length, stock: stock.mock.calls.length, receta: inventory.recipesApi.update.mock.calls.length }).toStrictEqual({
      puts: caminos[camino].puts,
      stock: caminos[camino].stock,
      receta: caminos[camino].receta,
    })
  })

  it('dos clics del mismo instante también guardan una sola vez', async () => {
    await abrirEdicion('por cantidad sin costo ni tocar el inventario')
    const put = diferida()
    http.put.mockReturnValueOnce(put.promise)
    fireEvent.click(guardarBtn())
    fireEvent.click(guardarBtn())
    await waitFor(() => expect(http.put).toHaveBeenCalled())
    await asentar()
    expect(http.put).toHaveBeenCalledTimes(1)
    await act(async () => { put.resolve({ data: {} }); await put.promise })
  })

  it.each(Object.keys(caminos) as Array<keyof typeof caminos>)('%s: tras un error se libera y se puede reintentar', async camino => {
    await abrirEdicion(camino)
    const put = diferida()
    http.put.mockReturnValueOnce(put.promise)
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(guardarBtn()).toBeDisabled())
    await act(async () => { put.reject({ response: { status: 500, data: { message: 'Falló' } } }); await put.promise.catch(() => undefined) })
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Falló', variant: 'destructive' }))
    expect(stock).not.toHaveBeenCalled()
    expect(inventory.recipesApi.update).not.toHaveBeenCalled()
    await userEvent.click(guardarBtn())
    await asentar()
    expect(http.put).toHaveBeenCalledTimes(1 + caminos[camino].puts)
    expect(stock).toHaveBeenCalledTimes(caminos[camino].stock)
    expect(inventory.recipesApi.update).toHaveBeenCalledTimes(caminos[camino].receta)
  })
})

// hz:7dc9092c:D19 — desde D1 cada venta guarda el costo del producto por unidad de venta: en uno por peso, por kilo. Pasar un producto
// de pieza a peso dejaba el costo por pieza, y la venta de 0.5 kg tomaba $40 × 0.5.
describe('D19: el costo de un producto por peso es por kilo', () => {
  const porPiezaA40 = () =>
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 40 } } },
    })
  const costo = () => document.getElementById('costPerUnit') as HTMLInputElement
  const porPeso = () => userEvent.click(screen.getByRole('switch', { name: 'wizard.step1.soldByWeight' }))
  async function abrirPorPiezaA40() {
    porPiezaA40()
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('40')
    await openOptional('weight')
  }

  it('al dar de alta un producto por peso, el costo se pide por kilo', async () => {
    mount()
    await fillProduct('Queso', '180')
    await openOptional('weight')
    await porPeso()
    await enableInventory()
    expect(screen.getByLabelText(/^wizard\.step3\.costPerKg/)).toBe(costo())
    expect(screen.getByText('wizard.step3.simpleStockInfoWeight')).toBeInTheDocument()
  })

  it('pasar de pieza a peso vacía el costo por pieza y no guarda hasta escribir el del kilo', async () => {
    await abrirPorPiezaA40()
    await porPeso()
    expect(costo()).toHaveValue(null)
    expect(screen.getByText('wizard.step3.costChanged')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'wizard.step3.costPerKgRequired' }))
    change(costo(), '120')
    expect(screen.queryByText('wizard.step3.costChanged')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(inventory.productWizardApi.configureSimpleStock).toHaveBeenCalledTimes(1))
    // hz:fadcb147:D29: el costo va ya en el primer guardado (sin él, el SERVIDOR vacía el viejo y quedaría un momento sin costo).
    expect(http.put.mock.calls[0][1]).toMatchObject({ soldByWeight: true, unit: 'KILOGRAM', cost: 120 })
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).toMatchObject({ costPerUnit: 120 })
    expect(inventory.productWizardApi.configureSimpleStock.mock.calls[0][2]).not.toHaveProperty('initialStock')
  })

  it('si regresa a pieza antes de guardar, vuelve su costo y sólo se guarda el producto', async () => {
    await abrirPorPiezaA40()
    await porPeso()
    await porPeso()
    expect(costo()).toHaveValue(40)
    expect(screen.queryByText('wizard.step3.costChanged')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(inventory.productWizardApi.configureSimpleStock).not.toHaveBeenCalled()
    expect(http.put.mock.calls[0][1]).not.toHaveProperty('cost')
  })

  // hz:fadcb147:D29 (Codex r2 #1): confirmar el MISMO número no «toca» la sección y antes sólo viajaba el producto, sin costo.
  it('pasar a peso y confirmar el mismo número: el costo viaja en el guardado del producto', async () => {
    await abrirPorPiezaA40()
    await porPeso()
    change(costo(), '40')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).toMatchObject({ soldByWeight: true, unit: 'KILOGRAM', cost: 40 })
  })
})

// hz:2cf27d4c:D3: «Guardar» mandaba la ficha completa y regresaba el precio que otra persona acababa de cambiar.
describe('ProductWizardDialog: guarda sólo lo que cambió esa persona', () => {
  const abrir = async (progreso?: Record<string, unknown>) => {
    if (progreso) inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: progreso } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('250')
  }
  const cantidad = { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 20 } }
  const guardarBtn = () => screen.getByRole('button', { name: 'save' })
  const guardar = async (veces = 1) => {
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(veces))
    return http.put.mock.calls[veces - 1][1]
  }
  const falla = (status: number, code?: string) => Object.assign(new Error('x'), { response: { status, data: { code, message: 'No' } } })

  it('🔴 cambiar el nombre no manda el precio, la categoría, los extras ni el código', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, trackInventory: false } } })
    await abrir()
    change(screen.getByDisplayValue('Café en grano'), 'Café molido')
    expect(await guardar()).toEqual({ name: 'Café molido' })
  })

  it('🔴 el precio viaja con la forma de venta con que se vio', async () => {
    await abrir(cantidad)
    change(screen.getByDisplayValue('250'), '25')
    expect(await guardar()).toEqual({ price: 25, expectedSoldByWeight: false })
  })

  it('🔴 si no se supo si entró, regresar el precio al de antes también se manda', async () => {
    http.put.mockRejectedValueOnce(falla(503, 'GUARDADO_SIN_SABER'))
    await abrir(cantidad)
    change(screen.getByDisplayValue('250'), '2500')
    await guardar(1)
    change(await screen.findByDisplayValue('2500'), '250')
    expect(await guardar(2)).toEqual({ price: 250, expectedSoldByWeight: false })
  })

  it('🔴 si otra persona lo cambió, relee el producto (al volver a abrir se ve lo de ahora) y no borra lo escrito', async () => {
    http.put.mockRejectedValueOnce(falla(409, 'PRODUCT_CHANGED'))
    await abrir(cantidad)
    const lecturas = () => http.get.mock.calls.filter(([url]) => /\/products\/[^/]+$/.test(url)).length
    change(screen.getByDisplayValue('250'), '25')
    const antes = lecturas()
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, price: 400, soldByWeight: true } } })
    await guardar(1)
    await waitFor(() => expect(lecturas()).toBeGreaterThan(antes))
    expect(screen.getByDisplayValue('25')).toBeInTheDocument()
  })

  it('un rechazo claro no deja nada en duda', async () => {
    http.put.mockRejectedValueOnce(falla(400))
    await abrir(cantidad)
    change(screen.getByDisplayValue('250'), '2500')
    await guardar(1)
    change(await screen.findByDisplayValue('2500'), '250')
    expect(await guardar(2)).toEqual({})
  })

  it('🔴 si falla el inventario, regresar el precio ya guardado también se manda', async () => {
    http.put.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(falla(500))
    await abrir(cantidad)
    change(screen.getByDisplayValue('250'), '2500')
    change(await screen.findByDisplayValue('7'), '9')
    await guardar(2)
    change(await screen.findByDisplayValue('2500'), '250')
    await guardar(4) // el producto y, otra vez, su inventario
    expect(http.put.mock.calls[2][1]).toEqual({ price: 250, expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' })
  })

  const conMetodo = (over: object) => http.get.mockResolvedValue({ data: { data: { ...existingProduct, trackInventory: true, ...over } } })
  const existencias = () => inventory.productWizardApi.configureSimpleStock.mock.calls.map(([, , cuerpo]) => cuerpo)
  const minimo = () => screen.findByLabelText(/^wizard\.step3\.reorderPoint/)

  it('🔴 cambiar sólo el mínimo no regresa el costo, ni borra la receta a la que otro lo acaba de convertir (Codex r1 #1 y #2)', async () => {
    conMetodo({ inventoryMethod: 'QUANTITY' })
    await abrir(cantidad)
    change(await minimo(), '5')
    expect(await guardar(2)).toEqual({ inventoryMethod: 'QUANTITY', trackInventory: true })
    // El SERVIDOR compara las dos cosas en la misma escritura: si ya no es así, 409 y no se toca nada.
    expect(http.put.mock.calls[0][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' })
    await waitFor(() => expect(existencias()).toEqual([{ unit: 'UNIT', reorderPoint: 5, keepRecipe: true }]))
  })

  it('si no se supo si el mínimo entró, regresarlo al de antes también se manda', async () => {
    inventory.productWizardApi.configureSimpleStock.mockRejectedValueOnce(falla(500))
    await abrir(cantidad)
    change(await minimo(), '5')
    await guardar(2)
    change(await minimo(), '3')
    await guardar(4)
    await waitFor(() => expect(existencias()[1]).toEqual({ unit: 'UNIT', reorderPoint: 3, keepRecipe: true }))
  })

  const quitarInventario = async () => {
    const seccion = document.querySelector('[data-tour="product-wizard-optional-inventory"]') as HTMLElement
    await userEvent.click(within(seccion).getByRole('button', { name: 'wizard.optional.remove' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'wizard.optional.confirmRemove' }))
  }
  const primerInventario = async () => {
    http.put.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(falla(500))
    await abrir({ inventoryMethod: null, details: null })
    await enableInventory()
    change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '4')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '20')
  }
  it('si no se supo si el método cambió, se pregunta: si sí entró, el reintento parte de ahí y no se frena solo', async () => {
    await primerInventario()
    conMetodo({ inventoryMethod: 'QUANTITY' }) // lo que contesta el SERVIDOR tras la duda: sí había entrado
    await guardar(2)
    expect(http.put.mock.calls[0][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: null })
    await guardar(4)
    expect(http.put.mock.calls[2][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' })
    await waitFor(() => expect(existencias()).toEqual([{ unit: 'UNIT', initialStock: 4, reorderPoint: 10, costPerUnit: 20, keepRecipe: true }]))
  })

  it('🔴 si en la duda otro la pasó a receta, el reintento no la borra: se compara con lo que se vio', async () => {
    await primerInventario()
    conMetodo({ inventoryMethod: 'RECIPE' })
    await guardar(2)
    await guardar(4)
    expect(http.put.mock.calls[2][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: null })
  })

  it('🔴 tras una duda al guardar sólo el mínimo, el reintento manda sólo el mínimo y sigue comparando el método (Codex r2 #1 y #2)', async () => {
    conMetodo({ inventoryMethod: 'QUANTITY' })
    http.put.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(falla(503))
    await abrir(cantidad)
    change(await minimo(), '8')
    await guardar(2)
    await guardar(4)
    expect(http.put.mock.calls[2][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' })
    await waitFor(() => expect(existencias()).toEqual([{ unit: 'UNIT', reorderPoint: 8, keepRecipe: true }]))
  })

  it('🔴 tras una duda al cambiar el nombre, el reintento no apaga el inventario que otro acaba de prender (Codex r2 #3)', async () => {
    conMetodo({ trackInventory: false })
    http.put.mockRejectedValueOnce(falla(503))
    await abrir()
    change(screen.getByDisplayValue('Café en grano'), 'Café molido')
    await guardar(1)
    expect(await guardar(2)).toEqual({ name: 'Café molido' })
  })

  it('quitar el inventario con la respuesta perdida: se pregunta y el reintento no se frena solo', async () => {
    conMetodo({ inventoryMethod: 'QUANTITY' })
    http.put.mockRejectedValueOnce(falla(503))
    await abrir(cantidad)
    await minimo()
    await quitarInventario()
    conMetodo({ trackInventory: false, inventoryMethod: null })
    expect(await guardar(1)).toEqual({ trackInventory: false, expectedInventoryMethod: 'QUANTITY' })
    expect(await guardar(2)).toEqual({ trackInventory: false, expectedInventoryMethod: null })
  })

  it('🔴 con el seguimiento apagado al abrir (ANDROID lo apaga y deja el método), lo que se vio es «sin inventario» (Codex r2 #5)', async () => {
    conMetodo({ trackInventory: false, inventoryMethod: 'QUANTITY' })
    await abrir(cantidad)
    change(await minimo(), '5')
    await guardar(2)
    expect(http.put.mock.calls[0][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: null })
  })

  it('si en medio otro la pasó a receta, el siguiente intento lo vuelve a comparar: no la borra', async () => {
    http.put.mockResolvedValueOnce({ data: { data: { updatedAt: '2026-12-29T18:00:00.001Z' } } }).mockRejectedValueOnce(falla(409, 'PRODUCT_CHANGED'))
    await abrir(cantidad)
    change(await minimo(), '5')
    await guardar(2)
    await guardar(4)
    expect(http.put.mock.calls[2][1]).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' })
  })

  it('🔴 un rechazo claro del producto no deja las existencias en duda: las que se leyeron no regresan lo vendido (Codex r1 #3)', async () => {
    http.put.mockRejectedValueOnce(falla(400))
    await abrir(cantidad)
    const saldo = await screen.findByDisplayValue('7')
    change(saldo, '12')
    change(screen.getByDisplayValue('7501234567893'), '123456789012345')
    await guardar(1)
    change(saldo, '7')
    change(screen.getByDisplayValue('123456789012345'), '7501234567800')
    expect(await guardar(2)).toEqual({ gtin: '7501234567800' })
    await new Promise(r => setTimeout(r, 0))
    expect(existencias()).toEqual([])
  })

  it('🔴 un rechazo claro sin inventario no apaga el que otro acaba de prender (Codex r1 #3)', async () => {
    conMetodo({ trackInventory: false })
    http.put.mockRejectedValueOnce(falla(400))
    await abrir()
    change(screen.getByDisplayValue('Café en grano'), 'Café molido')
    await guardar(1)
    expect(await guardar(2)).toEqual({ name: 'Café molido' })
  })

  it('🔴 cambiar o quitar las notas de una receta no manda sus ingredientes (Codex r1 #4)', async () => {
    inventory.recipesApi.get.mockResolvedValue({
      data: { data: { portionYield: 2, prepTime: 5, notes: 'Caliente', lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM' }] } },
    })
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findAllByText('Café molido', { selector: 'p' })
    await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
    change(await screen.findByDisplayValue('Caliente'), '')
    change(document.getElementById('prepTime')!, '')
    await guardar(2)
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(inventory.recipesApi.update.mock.calls[0][2]).toEqual({ notes: null, prepTime: null })
  })

  it('🔴 si otro quitó la receta mientras tanto, cambiar las notas no la regresa: lo dice (Codex r2 #4)', async () => {
    inventory.recipesApi.get.mockResolvedValue({
      data: { data: { portionYield: 2, prepTime: 5, notes: 'Caliente', lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM' }] } },
    })
    inventory.recipesApi.update.mockRejectedValue(falla(404))
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findAllByText('Café molido', { selector: 'p' })
    await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
    change(await screen.findByDisplayValue('Caliente'), 'Fría')
    await guardar(2)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'wizard.recipeRemoved', variant: 'destructive' })))
    expect(inventory.productWizardApi.configureRecipe).not.toHaveBeenCalled()
  })

  // Codex r3: lo que la ventana sabe después de un guardado a medias.
  const aReceta = () => userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ }))
  const aCantidad = () => userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.quantityTracking/ }))
  const conReceta = () =>
    inventory.recipesApi.get.mockResolvedValue({
      data: { data: { portionYield: 2, prepTime: 5, notes: 'Caliente', lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM' }] } },
    })

  it('🔴 si no se supo si pasó a receta ni se pudo preguntar, volver a cantidad no dice «guardado» sin comprobarlo (Codex r3 #2)', async () => {
    conMetodo({ inventoryMethod: 'QUANTITY' })
    http.put.mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce(falla(503))
    await abrir(cantidad)
    await minimo()
    await aReceta()
    await addIngredient('Café molido', '0.04')
    http.get.mockRejectedValue(falla(503))
    await guardar(2)
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await aCantidad()
    change(screen.getByDisplayValue('Café en grano'), 'Café molido')
    expect(await guardar(3)).toEqual({ name: 'Café molido', expectedInventoryMethod: 'QUANTITY' })
  })

  it('🔴 volver de receta a cantidad no regresa el mínimo ni el costo que otro cambió (Codex r3 #4)', async () => {
    inventory.recipesApi.update.mockRejectedValueOnce(falla(500))
    await abrir(cantidad)
    await minimo()
    await aReceta()
    await addIngredient('Café molido', '0.04')
    await guardar(2)
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await aCantidad()
    await guardar(4)
    await waitFor(() => expect(existencias()).toEqual([{ unit: 'UNIT' }]))
  })

  it('🔴 el costo por pieza que el SERVIDOR vació al pasar a kilo no reaparece como costo por kilo (Codex r3 #3)', async () => {
    inventory.recipesApi.update.mockRejectedValueOnce(falla(500))
    await abrir(cantidad)
    await minimo()
    await openOptional('weight')
    await userEvent.click(await screen.findByRole('switch', { name: /soldByWeight/ }))
    change(screen.getByDisplayValue('250'), '200')
    await aReceta()
    await addIngredient('Café molido', '0.04')
    await guardar(2)
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await aCantidad()
    await userEvent.click(screen.getByRole('switch', { name: /soldByWeight/ }))
    await userEvent.click(screen.getByRole('switch', { name: /soldByWeight/ }))
    expect(await screen.findByLabelText(/^wizard\.step3\.costPerKg/)).toHaveValue(null)
  })

  it('🔴 al prender una receta que ya existía viaja sólo lo que se tocó: el ingrediente que otro agregó se queda (Codex r3 #5)', async () => {
    conReceta()
    await abrir(cantidad)
    await minimo()
    await aReceta()
    await screen.findAllByText('Café molido', { selector: 'p' })
    await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
    change(await screen.findByDisplayValue('Caliente'), 'Fría')
    await guardar(2)
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(inventory.recipesApi.update.mock.calls[0][2]).toEqual({ notes: 'Fría' })
  })

  const deRecetaACantidadConDuda = async () => {
    conReceta()
    inventory.productWizardApi.configureSimpleStock.mockRejectedValueOnce(falla(503))
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findAllByText('Café molido', { selector: 'p' })
    await aCantidad()
    change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '4')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '20')
    await guardar(2)
    expect(existencias()[0]).not.toHaveProperty('keepRecipe')
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await aReceta()
    await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
    change(await screen.findByDisplayValue('Caliente'), 'Fría')
  }

  it('🔴 si el paso a cantidad no llegó, la receta sigue: al regresar viaja sólo lo tocado, no los ingredientes de antes (dirección D3)', async () => {
    await deRecetaACantidadConDuda()
    await guardar(4)
    await waitFor(() => expect(inventory.recipesApi.update).toHaveBeenCalledTimes(1))
    expect(inventory.recipesApi.update.mock.calls[0][2]).toEqual({ notes: 'Fría' })
  })

  it('si el paso a cantidad sí entró, el SERVIDOR ya la quitó: al regresar se crea completa', async () => {
    await deRecetaACantidadConDuda()
    inventory.recipesApi.get.mockResolvedValue({ data: { data: null } })
    await guardar(4)
    await waitFor(() => expect(inventory.productWizardApi.configureRecipe).toHaveBeenCalledTimes(1))
    expect(inventory.productWizardApi.configureRecipe.mock.calls[0][2]).toMatchObject({ portionYield: 2, notes: 'Fría', ingredients: [{ rawMaterialId: 'rm1' }] })
    expect(inventory.recipesApi.update).not.toHaveBeenCalled()
  })

  it('si no se puede preguntar si la receta sigue, no se guarda y se dice', async () => {
    await deRecetaACantidadConDuda()
    inventory.recipesApi.get.mockRejectedValue(falla(503))
    toast.mockClear()
    await guardar(4)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })))
    expect(inventory.recipesApi.update).not.toHaveBeenCalled()
    expect(inventory.productWizardApi.configureRecipe).not.toHaveBeenCalled()
  })

  it('🔴 vaciar el código de barras lo quita; vaciar el SKU lo contesta el SERVIDOR (Codex r1 #7)', async () => {
    await abrir(cantidad)
    change(await screen.findByDisplayValue('7501234567893'), ' ')
    change(screen.getByDisplayValue('CAFE-001'), '')
    expect(await guardar()).toEqual({ gtin: null, sku: '' })
  })

  it('🔴 un costo recién escrito por pieza no se queda como costo por kilo (Codex r1 #11)', async () => {
    await abrir({ inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 0 } })
    change(await screen.findByLabelText(/^wizard\.step3\.costPerUnit/), '25')
    await openOptional('weight')
    await userEvent.click(await screen.findByRole('switch', { name: /soldByWeight/ }))
    expect(await screen.findByLabelText(/^wizard\.step3\.costPerKg/)).toHaveValue(null)
  })

  const reabrirTrasConflicto = async (lectura: Promise<unknown>) => {
    http.put.mockRejectedValueOnce(falla(409, 'PRODUCT_CHANGED'))
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const ui = (open: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ProductWizardDialog open={open} onOpenChange={() => undefined} mode="edit" productType="REGULAR" productId="p1" />
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(ui(true))
    change(await screen.findByDisplayValue('250'), '25')
    http.get.mockReturnValue(lectura)
    await guardar(1)
    rerender(ui(false))
    rerender(ui(true))
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByDisplayValue('250')).not.toBeInTheDocument()
  }
  const porKilo = { data: { data: { ...existingProduct, price: 400, soldByWeight: true } } }
  it('🔴 reabrirla mientras llega lo de ahora espera, no enseña el precio de antes (Codex r1 #8)', async () => {
    let llega!: (r: unknown) => void
    await reabrirTrasConflicto(new Promise(r => (llega = r)))
    await act(async () => llega(porKilo))
    expect(await screen.findByDisplayValue('400')).toBeInTheDocument()
  })

  it('🔴 si al reabrirla la lectura falla, lo dice con «Reintentar» y nunca enseña el precio de antes (Codex r2 #6)', async () => {
    const caida = Promise.reject(falla(503))
    caida.catch(() => undefined)
    await reabrirTrasConflicto(caida)
    expect(guardarBtn()).toBeDisabled()
    http.get.mockResolvedValue(porKilo)
    await userEvent.click(await screen.findByRole('button', { name: 'retry' }))
    expect(await screen.findByDisplayValue('400')).toBeInTheDocument()
  })

  it('pasar a kilo manda el precio que esta persona vio por kilo', async () => {
    await abrir(cantidad)
    await openOptional('weight')
    await userEvent.click(await screen.findByRole('switch', { name: /soldByWeight/ }))
    change(await screen.findByLabelText(/^wizard\.step3\.costPerKg/), '90')
    expect(await guardar(2)).toBeTruthy()
    expect(http.put.mock.calls[0][1]).toEqual({ soldByWeight: true, unit: 'KILOGRAM', price: 250, cost: 90, expectedInventoryMethod: 'QUANTITY' })
  })
})
