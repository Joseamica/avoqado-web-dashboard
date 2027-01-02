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
    editProduct: vi.fn(),
  },
  rawMaterialsApi: { getAll: vi.fn() },
  recipesApi: { get: vi.fn() },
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
const access = vi.hoisted(() => ({ cfdi: false, role: 'OWNER' as string | null, permisos: ['menu:update'] }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: access.role, can: (p: string) => access.permisos.includes(p) }) }))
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

function mount({
  mode = 'create',
  productType = 'REGULAR',
  onOpenChange = () => undefined,
}: { mode?: 'create' | 'edit'; productType?: ProductType; onOpenChange?: (open: boolean) => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ProductWizardDialog
          open
          onOpenChange={onOpenChange}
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
const { editProduct } = inventory.productWizardApi // el guardado en un solo envío: producto + existencias o receta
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
  access.role = 'OWNER'
  access.permisos = ['menu:update']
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
  inventory.productWizardApi.editProduct.mockResolvedValue({ data: {} })
  inventory.rawMaterialsApi.getAll.mockResolvedValue({ data: { data: rawMaterials } })
  inventory.recipesApi.get.mockResolvedValue({ data: { data: null } })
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
          {
            "soloConNumero": true,
          },
        ],
      ]
    `)
    expect(inventory.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
  })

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
    expect(editProduct).not.toHaveBeenCalled()
  })

  // Codex r1: el asistente enseña el inventario de un producto con el método puesto y el seguimiento apagado (la app móvil lo deja así).
  // Guardar lo prende, como siempre, sin mandar existencias: el SERVIDOR deja las que haya.
  it('saving a product with tracking off turns it on without sending any stock', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, trackInventory: false } } })
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0]).toEqual([
      'v1',
      'p1',
      { product: { expectedSoldByWeight: false, expectedInventoryMethod: null }, inventory: { method: 'QUANTITY' }, expectedRecipe: null },
    ])
    expect(http.put).not.toHaveBeenCalled()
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
    expect(editProduct).not.toHaveBeenCalled()
  })

  // Una sola petición (hz:2cf27d4c:D3): si no se guardó la receta, tampoco cambió el método. Volver a «Por cantidad» no tiene qué corregir.
  it('after a failed switch to recipe nothing was saved, so going back to quantity only saves the product', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    editProduct.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Falló la receta' }, headers: { 'x-envio-unico': '1' } } })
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
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).toEqual({})
    expect(editProduct).toHaveBeenCalledTimes(1)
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
    expect(editProduct).not.toHaveBeenCalled()
  })

  // Un fallo claro no guardó nada: lo que manda es lo que quede escrito.
  it('after a failed stock save, the number typed last is the one that counts', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    editProduct.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Falló' }, headers: { 'x-envio-unico': '1' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    const existencias = await screen.findByDisplayValue('7')
    change(existencias, '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Falló' })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())
    expect(existencias).toHaveValue(9)
    change(existencias, '11')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(2))
    expect(editProduct.mock.calls[1][2].inventory).toEqual({ method: 'QUANTITY', initialStock: 11 })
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
    expect(editProduct).not.toHaveBeenCalled()
  })

  it('🔴 a stock the user typed travels with the product in ONE request (hz:2cf27d4c:D3)', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    change(await screen.findByDisplayValue('Café en grano'), 'Café molido')
    change(await screen.findByDisplayValue('7'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0]).toEqual([
      'v1',
      'p1',
      {
        product: { name: 'Café molido', expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' },
        inventory: { method: 'QUANTITY', initialStock: 9 },
        expectedRecipe: null,
      },
    ])
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(http.put).not.toHaveBeenCalled()
  })

  // El SERVIDOR acepta mínimo y costo sin existencias: si nadie las tocó, no viajan (antes se releía el saldo y quedaban milisegundos
  // para pisar una venta). 10 es, además, el valor inicial del formulario: `dirtyFields` no vería el cambio de 3 a 10.
  it.each([
    ['minimum', /^wizard\.step3\.reorderPoint/, '10', {}, { reorderPoint: 10 }],
    ['cost', /^wizard\.step3\.costPerUnit/, '30', { cost: 30 }, {}],
  ])('changing only the %s sends no stock at all', async (_campo, etiqueta, valor, product, existencias) => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    change(screen.getByLabelText(etiqueta), valor)
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0][2]).toMatchObject({ product, inventory: { method: 'QUANTITY', ...existencias } })
    expect(editProduct.mock.calls[0][2].inventory).toEqual({ method: 'QUANTITY', ...existencias })
  })

  it('a product that changed while saving shows the server message and keeps what was typed', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    editProduct.mockRejectedValueOnce({
      response: { status: 409, data: { code: 'PRODUCT_CHANGED', message: 'Este producto cambió mientras lo editabas' } },
    })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    change(await screen.findByDisplayValue('7'), '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Este producto cambió mientras lo editabas' })))
    expect(screen.getByDisplayValue('9')).toBeInTheDocument()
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
    expect(editProduct).not.toHaveBeenCalled()
  })

  // Mínimo borrado: viajaba `null` y el SERVIDOR contestaba «Se esperaba un número y llegó vacío», sin decir cuál (hz:nube0000:naa073cf).
  const minimo = () => screen.getByLabelText(/^wizard\.step3\.reorderPoint/)
  it('🔴 en el alta, un mínimo en blanco se pide junto a su campo y no manda nada; con 0 sí guarda', async () => {
    mount()
    await fillProduct('Vaso', '55')
    await enableInventory()
    change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '12')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '12.5')
    change(minimo(), '')
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    expect(await screen.findByText('wizard.step3.reorderPointRequired')).toBeInTheDocument()
    expect(inventory.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
    change(minimo(), '0')
    expect(screen.queryByText('wizard.step3.reorderPointRequired')).not.toBeInTheDocument()
    await saveCreate()
    expect(inventory.productWizardApi.createProductWithInventory.mock.calls[0][1].simpleStock.reorderPoint).toBe(0)
  })

  it('🔴 al editar, un mínimo en blanco también se pide junto a su campo y no manda nada', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock())
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findByDisplayValue('7')
    change(minimo(), '')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByText('wizard.step3.reorderPointRequired')).toBeInTheDocument()
    expect(http.put).not.toHaveBeenCalled()
    expect(editProduct).not.toHaveBeenCalled()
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
    await waitFor(() => expect([...http.put.mock.calls, ...editProduct.mock.calls]).toHaveLength(1))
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
    expect(editProduct).not.toHaveBeenCalled()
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
    expect(editProduct).not.toHaveBeenCalled()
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
    expect(editProduct).not.toHaveBeenCalled()
  })

  const recetaGuardada = {
    id: 'r1',
    portionYield: 2,
    prepTime: 5,
    cookTime: 3,
    notes: 'Servir caliente',
    lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM', isOptional: false }],
  }
  it('🔴 a recipe travels with only what changed, and with the whole recipe that was shown', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    inventory.recipesApi.get.mockResolvedValue({ data: { data: recetaGuardada } })
    mount({ mode: 'edit', productType: 'FOOD_AND_BEV' })
    await screen.findByDisplayValue('Café en grano')
    await screen.findAllByText('Café molido', { selector: 'p' })
    change(document.getElementById('portionYield')!, '3')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0][2]).toEqual({
      product: { expectedInventoryMethod: 'RECIPE' },
      inventory: { method: 'RECIPE', recipe: { portionYield: 3 } },
      expectedRecipe: {
        id: 'r1',
        portionYield: 2,
        prepTime: 5,
        cookTime: 3,
        notes: 'Servir caliente',
        lines: [
          { rawMaterialId: 'rm1', quantity: 0.04, unit: 'KILOGRAM', isOptional: false, substituteNotes: null, isVariable: false, linkedModifierGroupId: null },
        ],
      },
    })
    expect(http.put).not.toHaveBeenCalled()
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
        id: 'r1',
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
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0][2].inventory.recipe).toEqual({ lines: [lecheComoViaja] })
  })

  it('volver a agregar como fijo uno que era variable lo dice, para que no se quede como estaba (D5)', async () => {
    await abrirReceta()
    await userEvent.click(screen.getAllByRole('button', { name: 'delete' })[0])
    await addIngredient('Leche', '0.3')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0][2].inventory.recipe.lines[1]).toMatchObject({ rawMaterialId: 'rm2', isVariable: false, linkedModifierGroupId: null })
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
    data: { data: { id: 'r1', portionYield: 1, lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '1', unit: 'KILOGRAM', isOptional: false }] } },
  }
  const guardarBtn = () => screen.getByRole('button', { name: 'save' })
  const caminos = {
    'sin inventario': { preparar: () => undefined, listo: 'Café en grano', envio: http.put },
    'por cantidad con existencias tocadas': { preparar: () => inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock(20)), listo: '7', envio: editProduct },
    'por cantidad con costo sin tocar el inventario': { preparar: () => inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock(20)), listo: '7', envio: http.put },
    'por cantidad sin costo ni tocar el inventario': { preparar: () => inventory.productWizardApi.getWizardProgress.mockResolvedValue(conStock(0)), listo: '7', envio: http.put },
    receta: {
      preparar: () => {
        inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
        inventory.recipesApi.get.mockResolvedValue(receta)
      },
      listo: 'Café en grano',
      envio: editProduct,
    },
    'receta sin tocarla': {
      preparar: () => {
        inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
        inventory.recipesApi.get.mockResolvedValue(receta)
      },
      listo: 'Café en grano',
      envio: http.put,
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

  const envios = () => http.put.mock.calls.length + editProduct.mock.calls.length
  it.each(Object.keys(caminos) as Array<keyof typeof caminos>)('%s: el doble clic guarda una sola vez', async camino => {
    await abrirEdicion(camino)
    const put = diferida()
    caminos[camino].envio.mockReturnValueOnce(put.promise)
    await userEvent.dblClick(guardarBtn())
    await waitFor(() => expect(caminos[camino].envio).toHaveBeenCalledTimes(1))
    expect(guardarBtn()).toBeDisabled()
    await act(async () => { put.resolve({ data: {} }); await put.promise })
    await asentar()
    expect(envios()).toBe(1)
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

  it.each(Object.keys(caminos) as Array<keyof typeof caminos>)('%s: tras un error se libera y el reintento manda lo mismo', async camino => {
    await abrirEdicion(camino)
    const { envio } = caminos[camino]
    const put = diferida()
    envio.mockReturnValueOnce(put.promise)
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(guardarBtn()).toBeDisabled())
    await act(async () => { put.reject({ response: { status: 500, data: { message: 'Falló' }, headers: { 'x-envio-unico': '1' } } }); await put.promise.catch(() => undefined) })
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Falló', variant: 'destructive' }))
    await userEvent.click(guardarBtn())
    await asentar()
    expect(envios()).toBe(2)
    expect(envio.mock.calls[1]).toEqual(envio.mock.calls[0])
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

  describe('en el alta (hz:e8fc64b1:D13)', () => {
    const existencias = () => document.getElementById('initialStock') as HTMLInputElement
    const altaConCosto = async (conPeso: boolean, valor: string) => {
      mount()
      await fillProduct('Queso', '180')
      await openOptional('weight')
      if (conPeso) await porPeso()
      await enableInventory()
      change(existencias(), '7')
      change(costo(), valor)
    }
    const AVISO = 'wizard.step3.costCleared'

    it.each([
      ['de peso a pieza', true],
      ['de pieza a peso', false],
    ])('🔴 %s: el costo se vacía, se dice y se vuelve a pedir; las existencias se quedan', async (_caso, conPeso) => {
      await altaConCosto(conPeso, '120')
      expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
      await porPeso()
      expect(costo()).toHaveValue(null)
      expect(existencias()).toHaveValue(7)
      expect(screen.getByText(AVISO)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(inventory.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
      change(costo(), '40')
      await waitFor(() => expect(screen.queryByText(AVISO)).not.toBeInTheDocument())
    })

    it('🔴 «Quitar» en «Se vende por peso» también lo vacía', async () => {
      await altaConCosto(true, '120')
      await userEvent.click(within(document.querySelector('[data-tour="product-wizard-optional-weight"]') as HTMLElement).getByRole('button', { name: 'wizard.optional.remove' }))
      await userEvent.click(await screen.findByRole('button', { name: 'wizard.optional.confirmRemove' }))
      expect(costo()).toHaveValue(null)
      expect(existencias()).toHaveValue(7)
      expect(screen.getByText(AVISO)).toBeInTheDocument()
    })

    it('«Quitar» sin haberla prendido no toca el costo', async () => {
      await altaConCosto(false, '40')
      await userEvent.click(within(document.querySelector('[data-tour="product-wizard-optional-weight"]') as HTMLElement).getByRole('button', { name: 'wizard.optional.remove' }))
      expect(costo()).toHaveValue(40)
      expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    })

    it('sin costo escrito, cambiar la forma de venta no avisa nada', async () => {
      await altaConCosto(false, '')
      await porPeso()
      expect(screen.queryByText(AVISO)).not.toBeInTheDocument()
    })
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
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    // hz:fadcb147:D29: sin el costo, el SERVIDOR vacía el viejo.
    expect(editProduct.mock.calls[0][2].product).toMatchObject({ soldByWeight: true, unit: 'KILOGRAM', cost: 120 })
    expect(editProduct.mock.calls[0][2].inventory).toEqual({ method: 'QUANTITY' })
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
    expect(editProduct).not.toHaveBeenCalled()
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
  /** Toca «Guardar» y devuelve lo que viajó: el cuerpo entero del guardado en un solo envío, o el producto si nada más viajó él. */
  const guardar = async (veces = 1) => {
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await userEvent.click(guardarBtn())
    const envios = () => [...http.put.mock.calls.map(([, cuerpo]) => cuerpo), ...editProduct.mock.calls.map(([, , cuerpo]) => cuerpo)]
    await waitFor(() => expect(envios()).toHaveLength(veces))
    const [ultimo] = [http.put, editProduct].sort(
      (a, b) => Math.max(0, ...b.mock.invocationCallOrder) - Math.max(0, ...a.mock.invocationCallOrder),
    )
    const llamada = ultimo.mock.calls[ultimo.mock.calls.length - 1]
    return llamada[ultimo === http.put ? 1 : 2]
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

  const conMetodo = (over: object) => http.get.mockResolvedValue({ data: { data: { ...existingProduct, trackInventory: true, ...over } } })
  const minimo = () => screen.findByLabelText(/^wizard\.step3\.reorderPoint/)

  it('🔴 cambiar sólo el mínimo no regresa el costo, ni borra la receta a la que otro lo acaba de convertir (Codex r1 #1 y #2)', async () => {
    conMetodo({ inventoryMethod: 'QUANTITY' })
    await abrir(cantidad)
    change(await minimo(), '5')
    // El SERVIDOR compara las dos cosas en la misma escritura: si ya no es así, 409 y no se toca nada.
    expect(await guardar()).toEqual({
      product: { expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' },
      inventory: { method: 'QUANTITY', reorderPoint: 5 },
      expectedRecipe: null,
    })
  })

  it('un producto sin inventario se prende con todo lo que la ventana enseñó, también el mínimo', async () => {
    await abrir({ inventoryMethod: null, details: null })
    await enableInventory()
    change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '4')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '20')
    expect(await guardar()).toEqual({
      product: { cost: 20, expectedSoldByWeight: false, expectedInventoryMethod: null },
      inventory: { method: 'QUANTITY', initialStock: 4, reorderPoint: 10 },
      expectedRecipe: null,
    })
  })

  it('🔴 con el seguimiento apagado al abrir (ANDROID lo apaga y deja el método), lo que se vio es «sin inventario» (Codex r2 #5)', async () => {
    conMetodo({ trackInventory: false, inventoryMethod: 'QUANTITY' })
    await abrir(cantidad)
    change(await minimo(), '5')
    expect((await guardar()).product).toEqual({ expectedSoldByWeight: false, expectedInventoryMethod: null })
  })

  it('quitar el inventario viaja con el método que se vio', async () => {
    conMetodo({ inventoryMethod: 'QUANTITY' })
    await abrir(cantidad)
    await minimo()
    const seccion = document.querySelector('[data-tour="product-wizard-optional-inventory"]') as HTMLElement
    await userEvent.click(within(seccion).getByRole('button', { name: 'wizard.optional.remove' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'wizard.optional.confirmRemove' }))
    expect(await guardar()).toEqual({ trackInventory: false, expectedInventoryMethod: 'QUANTITY' })
  })

  it('🔴 un rechazo claro del producto no deja las existencias en duda: las que se leyeron no regresan lo vendido (Codex r1 #3)', async () => {
    editProduct.mockRejectedValueOnce(falla(400))
    await abrir(cantidad)
    const saldo = await screen.findByDisplayValue('7')
    change(saldo, '12')
    change(screen.getByDisplayValue('7501234567893'), '123456789012345')
    await guardar(1)
    change(saldo, '7')
    change(screen.getByDisplayValue('123456789012345'), '7501234567800')
    expect(await guardar(2)).toEqual({ gtin: '7501234567800' })
  })

  it('🔴 un rechazo claro sin inventario no apaga el que otro acaba de prender (Codex r1 #3)', async () => {
    conMetodo({ trackInventory: false })
    http.put.mockRejectedValueOnce(falla(400))
    await abrir()
    change(screen.getByDisplayValue('Café en grano'), 'Café molido')
    await guardar(1)
    expect(await guardar(2)).toEqual({ name: 'Café molido' })
  })

  const aReceta = () => userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ }))
  const aCantidad = () => userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.quantityTracking/ }))
  const lineas = [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM' }]
  const conReceta = (over: object = {}) =>
    inventory.recipesApi.get.mockResolvedValue({ data: { data: { id: 'r1', portionYield: 2, prepTime: 5, notes: 'Caliente', lines: lineas, ...over } } })
  const avanzadas = () => userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))

  it('una cantidad de milésimas se lee completa, no «0.00» (Codex un envío r10)', async () => {
    conReceta({ lines: [{ ...lineas[0], quantity: '0.002' }] })
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    expect(await screen.findByText(/^0\.002 /)).toBeInTheDocument()
  })

  it('🔴 cambiar o quitar las notas de una receta no manda sus ingredientes (Codex r1 #4)', async () => {
    conReceta()
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findAllByText('Café molido', { selector: 'p' })
    await avanzadas()
    change(await screen.findByDisplayValue('Caliente'), '')
    change(document.getElementById('prepTime')!, '')
    expect(await guardar()).toMatchObject({ inventory: { method: 'RECIPE', recipe: { notes: null, prepTime: null } }, expectedRecipe: { id: 'r1', notes: 'Caliente' } })
    expect(editProduct.mock.calls[0][2].inventory.recipe).not.toHaveProperty('lines')
  })

  it.each(['-5', '2.5'])('🔴 unos minutos mal escritos (%s) no se dan por vacíos al plegar «Opciones avanzadas» (Codex un envío r6 #3)', async minutos => {
    conReceta()
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findAllByText('Café molido', { selector: 'p' })
    await avanzadas()
    const campo = () => document.getElementById('prepTime') as HTMLInputElement
    change(campo(), minutos)
    await avanzadas() // se pliega
    change(screen.getByDisplayValue('250'), '105')
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(campo()).toBeVisible()) // se abre sola para enseñar cuál es
    expect(http.put).not.toHaveBeenCalled()
    expect(editProduct).not.toHaveBeenCalled()
    change(campo(), '')
    await avanzadas()
    expect(await guardar()).toMatchObject({ product: { price: 105 }, inventory: { recipe: { prepTime: null } } })
  })

  it('🔴 al prender una receta que ya existía viaja sólo lo que se tocó: el ingrediente que otro agregó se queda (Codex r3 #5)', async () => {
    conReceta()
    await abrir(cantidad)
    await minimo()
    await aReceta()
    await screen.findAllByText('Café molido', { selector: 'p' })
    await avanzadas()
    change(await screen.findByDisplayValue('Caliente'), 'Fría')
    expect(await guardar()).toMatchObject({
      product: { expectedInventoryMethod: 'QUANTITY' },
      inventory: { method: 'RECIPE', recipe: { notes: 'Fría' } },
      expectedRecipe: { id: 'r1' },
    })
    expect(editProduct.mock.calls[0][2].inventory.recipe).toEqual({ notes: 'Fría' })
  })

  it('un producto sin receta la manda completa y dice que no vio ninguna', async () => {
    await abrir(cantidad)
    await minimo()
    await aReceta()
    await addIngredient('Café molido', '0.04')
    const { inventory: enviado, expectedRecipe } = await guardar()
    expect(enviado).toMatchObject({ method: 'RECIPE', recipe: { portionYield: 1, lines: [{ rawMaterialId: 'rm1', quantity: 0.04 }] } })
    expect(expectedRecipe).toBeNull()
  })

  it('🔴 si alguien le crea una receta mientras armas otra, lo tuyo se queda y el SERVIDOR lo rechaza (Codex un envío r2 #2)', async () => {
    editProduct.mockRejectedValueOnce(falla(409, 'PRODUCT_CHANGED'))
    await abrir(cantidad)
    await minimo()
    await aReceta()
    await addIngredient('Leche', '0.3')
    await avanzadas()
    change(document.getElementById('notes')!, 'Mía')
    conReceta({ notes: 'De otra persona' })
    await guardar() // el rechazo relee la receta: ya existe la de la otra persona
    await waitFor(() => expect(inventory.recipesApi.get.mock.calls.length).toBeGreaterThan(1))
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    expect(document.getElementById('notes')).toHaveValue('Mía')
    expect(await guardar(2)).toMatchObject({ inventory: { recipe: { notes: 'Mía', lines: [{ rawMaterialId: 'rm2' }] } }, expectedRecipe: null })
  })

  it('🔴 con existencias en negativo se puede cambiar lo demás: la sección que no se tocó no frena', async () => {
    await abrir({ ...cantidad, details: { ...cantidad.details, currentStock: -8 } })
    const existencias = await screen.findByDisplayValue('-8')
    expect(existencias).toBeValid()
    change(screen.getByDisplayValue('250'), '25')
    expect(await guardar()).toEqual({ price: 25, expectedSoldByWeight: false })
  })

  it('🔴 «con receta» pero sin receta: se puede cambiar lo demás; si se empezó a armar una, pide el ingrediente', async () => {
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findByRole('button', { name: 'recipes.addIngredient' })
    await avanzadas()
    change(screen.getByDisplayValue('250'), '25')
    change(document.getElementById('notes')!, 'Batir')
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await userEvent.click(guardarBtn())
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'recipes.messages.noRecipe' }))
    change(document.getElementById('notes')!, '')
    expect(await guardar()).toEqual({ price: 25, expectedSoldByWeight: false })
  })

  it('🔴 una receta sin ingredientes también es una receta: agregarle uno no la da por nueva (Codex plan r1 #1)', async () => {
    conReceta({ lines: [] })
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findByDisplayValue('2') // sus porciones
    await addIngredient('Café molido', '0.04')
    const { inventory: enviado, expectedRecipe } = await guardar()
    expect(enviado.recipe).toEqual({ lines: [expect.objectContaining({ rawMaterialId: 'rm1' })] })
    expect(expectedRecipe).toMatchObject({ id: 'r1', portionYield: 2, notes: 'Caliente', lines: [] })
  })

  it('🔴 si la receta se relee con la ventana abierta, no pisa lo escrito ni cambia lo que se dice haber visto', async () => {
    conReceta()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ProductWizardDialog open onOpenChange={() => undefined} mode="edit" productType="FOOD_AND_BEV" productId="p1" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findAllByText('Café molido', { selector: 'p' })
    await userEvent.click(screen.getAllByRole('button', { name: 'delete' })[0])
    conReceta({ id: 'r2', notes: 'De otra persona' })
    await act(async () => { await client.refetchQueries({ queryKey: ['product-recipe', 'v1', 'p1'] }) })
    await addIngredient('Leche', '0.3')
    expect(await guardar()).toMatchObject({ inventory: { recipe: { lines: [{ rawMaterialId: 'rm2' }] } }, expectedRecipe: { id: 'r1', notes: 'Caliente' } })
  })

  it('🔴 pasar de receta a cantidad borra la receta: lo pregunta antes, y «Cancelar» no guarda nada', async () => {
    conReceta()
    await abrir({ inventoryMethod: 'RECIPE', details: {} })
    await screen.findAllByText('Café molido', { selector: 'p' })
    await aCantidad()
    change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '4')
    change(screen.getByLabelText(/^wizard\.step3\.costPerUnit/), '20')
    await userEvent.click(guardarBtn())
    await userEvent.click(await screen.findByRole('button', { name: 'conversion.toQuantity.cancel' }))
    expect(editProduct).not.toHaveBeenCalled()
    await userEvent.click(guardarBtn())
    await userEvent.click(await screen.findByRole('button', { name: 'conversion.toQuantity.confirm' }))
    await waitFor(() => expect(editProduct).toHaveBeenCalledTimes(1))
    expect(editProduct.mock.calls[0][2]).toMatchObject({
      product: { cost: 20, expectedInventoryMethod: 'RECIPE' },
      inventory: { method: 'QUANTITY', initialStock: 4, reorderPoint: 10 },
      expectedRecipe: { id: 'r1', notes: 'Caliente', lines: [{ rawMaterialId: 'rm1', quantity: 0.04 }] },
    })
  })

  it('🔴 vaciar el código de barras lo quita', async () => {
    await abrir(cantidad)
    change(await screen.findByDisplayValue('7501234567893'), ' ')
    expect(await guardar()).toEqual({ gtin: null })
  })

  it('🔴 vaciar el SKU al editar marca el campo y no manda nada: ahí ya no se genera solo (hz:e8fc64b1:D3)', async () => {
    await abrir(cantidad)
    const sku = await screen.findByDisplayValue('CAFE-001')
    expect(sku).toHaveAttribute('placeholder', 'wizard.step1.skuPlaceholderEdit')
    change(sku, ' ')
    await userEvent.click(guardarBtn())
    expect(await screen.findByText('wizard.step1.skuRequired')).toBeInTheDocument()
    expect(sku).toHaveAttribute('aria-invalid', 'true')
    expect(http.put).not.toHaveBeenCalled()
    change(sku, 'CAFE-002')
    expect(await guardar()).toEqual({ sku: 'CAFE-002' })
  })

  it('🔴 un costo recién escrito por pieza no se queda como costo por kilo (Codex r1 #11)', async () => {
    await abrir({ inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 0 } })
    change(await screen.findByLabelText(/^wizard\.step3\.costPerUnit/), '25')
    await openOptional('weight')
    await userEvent.click(await screen.findByRole('switch', { name: /soldByWeight/ }))
    expect(await screen.findByLabelText(/^wizard\.step3\.costPerKg/)).toHaveValue(null)
  })

  /** La ventana montada y su gemela cerrada, con la misma memoria de lecturas. */
  const conVentana = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const ventana = (open: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ProductWizardDialog open={open} onOpenChange={() => undefined} mode="edit" productType="REGULAR" productId="p1" />
        </MemoryRouter>
      </QueryClientProvider>
    )
    return { ventana, ...render(ventana(true)) }
  }
  const reabrirTrasConflicto = async (lectura: Promise<unknown>) => {
    http.put.mockRejectedValueOnce(falla(409, 'PRODUCT_CHANGED'))
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
    const { ventana, rerender } = conVentana()
    change(await screen.findByDisplayValue('250'), '25')
    http.get.mockReturnValue(lectura)
    await guardar(1)
    rerender(ventana(false))
    rerender(ventana(true))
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

  it('🔴 al volver a abrirla no enseña lo que recordaba de la vez pasada: espera lo de ahora (Codex un envío r6 #2)', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
    const { ventana, rerender } = conVentana()
    expect(await screen.findByDisplayValue('250')).toBeInTheDocument()
    rerender(ventana(false))
    let llega!: (r: unknown) => void
    http.get.mockReturnValue(new Promise(r => (llega = r))) // mientras tanto cambió en la ficha, en otra computadora o en la tablet
    rerender(ventana(true))
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByDisplayValue('250')).not.toBeInTheDocument()
    await act(async () => llega({ data: { data: { ...existingProduct, price: 300 } } }))
    change(await screen.findByDisplayValue('300'), '250')
    expect(await guardar()).toMatchObject({ price: 250 })
  })

  it('🔴 mientras falta la receta, «Guardar» dice que está cargando: ese producto no tiene sección que lo enseñe (Codex un envío r8 #5)', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
    let llega!: (r: unknown) => void
    inventory.recipesApi.get.mockReturnValue(new Promise(r => (llega = r)))
    conVentana()
    expect(await screen.findByDisplayValue('250')).toBeInTheDocument()
    const boton = screen.getByRole('button', { name: 'save' })
    expect(boton).toBeDisabled()
    expect(boton.querySelector('.animate-spin')).toBeInTheDocument()
    await act(async () => llega({ data: { data: null } }))
    await waitFor(() => expect(boton).toBeEnabled())
    expect(boton.querySelector('.animate-spin')).toBeNull()
  })

  // Codex un envío r7 #4: la lectura que salió antes de cerrar llegaba después, y la nueva apertura la tomaba como suya.
  it('🔴 una lectura que venía en camino de otra apertura no llena la de ahora', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
    let deAntes!: (r: unknown) => void
    http.get.mockReturnValue(new Promise(r => (deAntes = r)))
    const { ventana, rerender } = conVentana()
    await waitFor(() => expect(http.get).toHaveBeenCalled())
    rerender(ventana(false))
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, price: 300 } } })
    rerender(ventana(true))
    await act(async () => deAntes({ data: { data: existingProduct } }))
    change(await screen.findByDisplayValue('300'), '250')
    expect(await guardar()).toMatchObject({ price: 250 })
  })

  it('🔴 si la vez pasada contestó «sin permiso», al reabrir tampoco enseña lo de antes', async () => {
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
    const { ventana, rerender } = conVentana()
    expect(await screen.findByDisplayValue('250')).toBeInTheDocument()
    rerender(ventana(false))
    http.get.mockRejectedValue(falla(403))
    rerender(ventana(true))
    await new Promise(r => setTimeout(r, 20))
    rerender(ventana(false))
    let llega!: (r: unknown) => void
    http.get.mockReturnValue(new Promise(r => (llega = r)))
    rerender(ventana(true))
    await new Promise(r => setTimeout(r, 20))
    expect(screen.queryByDisplayValue('250')).not.toBeInTheDocument()
    await act(async () => llega({ data: { data: { ...existingProduct, price: 300 } } }))
    expect(await screen.findByDisplayValue('300')).toBeInTheDocument()
  })

  it('🔴 pasar a kilo manda el precio que esta persona vio por kilo, y que lo vio por pieza: si otro ya lo pasó, no lo pisa', async () => {
    await abrir(cantidad)
    await openOptional('weight')
    await userEvent.click(await screen.findByRole('switch', { name: /soldByWeight/ }))
    change(await screen.findByLabelText(/^wizard\.step3\.costPerKg/), '90')
    expect((await guardar()).product).toEqual({
      ...{ soldByWeight: true, unit: 'KILOGRAM', price: 250, cost: 90 },
      ...{ expectedSoldByWeight: false, expectedInventoryMethod: 'QUANTITY' },
    })
  })
})

describe('ProductWizardDialog: ver sin permiso, nombre en blanco y cerrar con cambios (hz:e8fc64b1:D6)', () => {
  const cierra = vi.fn()
  const abrir = async (progreso?: Record<string, unknown>, producto: Record<string, unknown> = {}) => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, ...producto } } })
    if (progreso) inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: progreso } })
    mount({ mode: 'edit', productType: (producto.type as ProductType) ?? 'REGULAR', onOpenChange: cierra })
    await screen.findByDisplayValue('250')
    await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())
    // «Guardar» se prende al llegar lo leído; su sección se abre un instante después, y en una máquina lenta se tocaba antes de que saliera.
    if (progreso) await screen.findByRole('radio', { name: /wizard\.step2\.quantityTracking/ })
  }
  const cantidad = { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 20 } }
  const receta = { inventoryMethod: 'RECIPE', details: {} }
  const conReceta = () =>
    inventory.recipesApi.get.mockResolvedValue({
      data: {
        data: {
          id: 'r1',
          portionYield: 2,
          prepTime: 5,
          notes: 'Caliente',
          lines: [{ rawMaterialId: 'rm1', rawMaterial: { name: 'Café molido' }, quantity: '0.04', unit: 'KILOGRAM' }],
        },
      },
    })
  const cancelar = () => userEvent.click(screen.getByRole('button', { name: 'cancel' }))
  const nombre = () => screen.getByPlaceholderText('wizard.step1.namePlaceholder')
  const pregunta = () => screen.queryByText('wizard.discard.title')

  describe('cerrar', () => {
    it.each<[string, Record<string, unknown> | undefined, Record<string, unknown>]>([
      ['sin inventario', undefined, {}],
      ['por cantidad', cantidad, {}],
      ['por cantidad y sin costo', { ...cantidad, details: { ...cantidad.details, costPerUnit: 0 } }, {}],
      ['con receta', receta, {}],
      ['con receta marcada pero sin receta', { inventoryMethod: 'RECIPE', details: null }, {}],
      ['una cita sin duración', undefined, { type: 'APPOINTMENTS_SERVICE' }],
      ['una clase sin cupo', undefined, { type: 'CLASS' }],
      ['sin descripción, códigos ni foto', undefined, { description: null, sku: null, gtin: null, imageUrl: null, printStationId: null, modifierGroups: [] }],
      ['una variante', undefined, { productGroupId: 'g1', productGroupName: 'Café' }],
    ])('%s: sin tocar nada cierra directo', async (caso, progreso, producto) => {
      if (caso === 'con receta') conReceta()
      await abrir(progreso, producto)
      if (caso === 'con receta') await screen.findAllByText('Café molido', { selector: 'p' })
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 con el nombre cambiado pregunta; «Seguir editando» no pierde nada y «Descartar» cierra', async () => {
      await abrir()
      change(nombre(), 'Café molido')
      await userEvent.keyboard('{Escape}')
      expect(await screen.findByText('wizard.discard.editDescription')).toBeInTheDocument()
      expect(cierra).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('button', { name: 'wizard.discard.keepEditing' }))
      expect(nombre()).toHaveValue('Café molido')
      await cancelar()
      await userEvent.click(await screen.findByRole('button', { name: 'wizard.discard.confirm' }))
      expect(cierra).toHaveBeenCalledWith(false)
      expect(http.put).not.toHaveBeenCalled()
    })

    it('escribir y regresarlo a como estaba no cuenta como cambio', async () => {
      await abrir(cantidad)
      change(nombre(), 'Otro')
      change(nombre(), 'Café en grano')
      change(await screen.findByLabelText(/^wizard\.step3\.reorderPoint/), '9')
      change(screen.getByLabelText(/^wizard\.step3\.reorderPoint/), '3')
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    // Los dos quedan en el valor con que nace el formulario vacío: `dirtyFields` no los vería.
    it.each<[string, () => Promise<unknown>, Record<string, unknown> | undefined]>([
      ['vaciar la descripción', async () => change(screen.getByDisplayValue('Tueste medio'), ''), undefined],
      ['subir el mínimo de 3 a 10', async () => change(await screen.findByLabelText(/^wizard\.step3\.reorderPoint/), '10'), cantidad],
      ['vaciar el precio', async () => change(screen.getByDisplayValue('250'), ''), undefined],
      ['prender el inventario', () => enableInventory(), undefined],
      ['pasar de cantidad a receta', () => userEvent.click(screen.getByRole('radio', { name: /wizard\.step2\.recipeBased/ })), cantidad],
    ])('🔴 %s pregunta', async (_caso, tocar, progreso) => {
      await abrir(progreso)
      await tocar()
      await cancelar()
      expect(pregunta()).toBeInTheDocument()
      expect(cierra).not.toHaveBeenCalled()
    })

    // Codex r1: la comparación usaba lo que viaja, y ahí unos minutos mal escritos ya no están; y sólo miraba el método a la vista.
    it('🔴 unos minutos mal escritos también son algo escrito', async () => {
      await abrir(receta)
      change(document.getElementById('prepTime')!, '-5')
      await cancelar()
      expect(pregunta()).toBeInTheDocument()
    })

    const metodo = (cual: 'quantityTracking' | 'recipeBased') => userEvent.click(screen.getByRole('radio', { name: new RegExp(`wizard\\.step2\\.${cual}`) }))
    it('🔴 una receta a medio armar pregunta aunque se regrese a cantidad', async () => {
      await abrir(cantidad)
      await metodo('recipeBased')
      change(document.getElementById('notes')!, 'Moler fino')
      await metodo('quantityTracking')
      await cancelar()
      expect(pregunta()).toBeInTheDocument()
    })

    it('🔴 y unas existencias escritas, aunque se regrese a receta', async () => {
      await abrir(receta)
      await metodo('quantityTracking')
      change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '12')
      await metodo('recipeBased')
      await cancelar()
      expect(pregunta()).toBeInTheDocument()
    })

    it.each([
      ['sin receta guardada', false],
      ['con una receta guardada', true],
    ])('ver la receta y regresar a cantidad sin escribir nada cierra directo: %s', async (_caso, guardada) => {
      if (guardada) conReceta()
      await abrir(cantidad)
      await metodo('recipeBased')
      if (guardada) await screen.findAllByText('Café molido', { selector: 'p' })
      await metodo('quantityTracking')
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 lo que la persona ya confirmó que se quitara no se vuelve a preguntar (Codex r2)', async () => {
      await abrir()
      await enableInventory()
      change(screen.getByLabelText(/^wizard\.step3\.initialStock/), '12')
      const seccion = document.querySelector('[data-tour="product-wizard-optional-inventory"]') as HTMLElement
      await userEvent.click(within(seccion).getByRole('button', { name: 'wizard.optional.remove' }))
      await userEvent.click(await screen.findByRole('button', { name: 'wizard.optional.confirmRemove' }))
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    // Codex r3: «Quitar» sólo escondía lo escrito; al volver a abrir la sección seguía ahí y hasta viajaba al guardar.
    const quitarInventario = async () => {
      const seccion = document.querySelector('[data-tour="product-wizard-optional-inventory"]') as HTMLElement
      await userEvent.click(within(seccion).getByRole('button', { name: 'wizard.optional.remove' }))
      await userEvent.click(await screen.findByRole('button', { name: 'wizard.optional.confirmRemove' }))
    }
    it('🔴 «Quitar» y volver a abrir el inventario: están las existencias de siempre, no lo que se quitó', async () => {
      await abrir(cantidad)
      change(await screen.findByLabelText(/^wizard\.step3\.initialStock/), '12')
      await metodo('recipeBased')
      change(document.getElementById('notes')!, 'Moler fino')
      await quitarInventario()
      await enableInventory()
      expect(await screen.findByLabelText(/^wizard\.step3\.initialStock/)).toHaveValue(7)
      expect(screen.getByLabelText(/^wizard\.step3\.costPerUnit/)).toHaveValue(20)
      expect(screen.getByLabelText(/^wizard\.step3\.reorderPoint/)).toHaveValue(3)
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 y la receta guardada vuelve como estaba, con sus ingredientes', async () => {
      conReceta()
      await abrir(receta)
      await screen.findAllByText('Café molido', { selector: 'p' })
      await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
      change(await screen.findByDisplayValue('Caliente'), 'Tibio')
      await quitarInventario()
      await enableInventory()
      await metodo('recipeBased')
      expect((await screen.findAllByText('Café molido', { selector: 'p' })).length).toBeGreaterThan(0)
      expect(document.getElementById('notes')).toHaveValue('Caliente')
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 si ya pasó a venderse por kilo, al volver a abrirlo no regresa el costo por pieza', async () => {
      await abrir(cantidad)
      await openOptional('weight')
      await userEvent.click(await screen.findByRole('switch', { name: /soldByWeight/ }))
      await quitarInventario()
      await enableInventory()
      expect(await screen.findByLabelText(/^wizard\.step3\.costPerKg/)).toHaveValue(null)
      expect(screen.getByLabelText(/^wizard\.step3\.initialStock/)).toHaveValue(7)
    })

    it('🔴 el siguiente producto no hereda lo que «Quitar» regresó', async () => {
      const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const ventana = (open: boolean, productId: string) => (
        <QueryClientProvider client={cliente}>
          <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ProductWizardDialog open={open} onOpenChange={cierra} mode="edit" productType="REGULAR" productId={productId} />
          </MemoryRouter>
        </QueryClientProvider>
      )
      http.get.mockResolvedValue({ data: { data: existingProduct } })
      inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: cantidad } })
      const { rerender } = render(ventana(true, 'p1'))
      await screen.findByLabelText(/^wizard\.step3\.initialStock/)
      await quitarInventario()
      rerender(ventana(false, 'p1'))
      inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: null, details: null } } })
      rerender(ventana(true, 'p2'))
      await screen.findByDisplayValue('250')
      await enableInventory()
      expect(await screen.findByLabelText(/^wizard\.step3\.initialStock/)).toHaveValue(null)
      expect(screen.getByLabelText(/^wizard\.step3\.costPerUnit/)).toHaveValue(null)
    })

    it('🔴 quitar un grupo de extras y volver a elegirlo no cuenta, aunque otra persona lo haya renombrado (Codex r5)', async () => {
      menu.getModifierGroups.mockResolvedValue([{ id: 'm1', name: 'Empaque nuevo', modifiers: [] }])
      await abrir()
      const grupo = (await screen.findByText('Empaque de regalo')).closest('.items-start') as HTMLElement
      await userEvent.click(within(grupo).getAllByRole('button').pop()!)
      await waitFor(() => expect(screen.queryByText('Empaque de regalo')).not.toBeInTheDocument())
      await userEvent.click(screen.getByPlaceholderText('wizard.step1.selectModifierGroups'))
      await userEvent.click(await screen.findByRole('option', { name: 'Empaque nuevo' }))
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 pasar por una descripción importada de Windows (saltos CRLF) sin escribir nada tampoco (Codex r5)', async () => {
      await abrir(undefined, { description: 'Tueste medio\r\nDe Chiapas' })
      const campo = document.querySelector('textarea[name="description"]') as HTMLTextAreaElement
      fireEvent.focus(campo)
      fireEvent.blur(campo) // el navegador guarda el texto con saltos LF
      expect(campo.value).toBe('Tueste medio\nDe Chiapas')
      await cancelar()
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 cambiar las notas de la receta pregunta', async () => {
      conReceta()
      await abrir(receta)
      await screen.findAllByText('Café molido', { selector: 'p' })
      await userEvent.click(screen.getByRole('button', { name: 'common:advancedOptions' }))
      change(await screen.findByDisplayValue('Caliente'), 'Tibio')
      await cancelar()
      expect(pregunta()).toBeInTheDocument()
    })

    it('🔴 «Abrir» la familia de una variante con algo escrito también pregunta', async () => {
      await abrir(undefined, { productGroupId: 'g1', productGroupName: 'Café' })
      change(screen.getByDisplayValue('250'), '260')
      await userEvent.click(document.querySelector('[data-tour="product-variant-open-family"]')!)
      expect(pregunta()).toBeInTheDocument()
      expect(cierra).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('button', { name: 'wizard.discard.confirm' }))
      expect(cierra).toHaveBeenCalledWith(false)
    })
  })

  it.each(['   ', ''])('🔴 un nombre en blanco (%j) no se guarda y el campo lo dice', async enBlanco => {
    await abrir()
    change(nombre(), enBlanco)
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByText('wizard.step1.nameRequired')).toBeInTheDocument()
    expect(http.put).not.toHaveBeenCalled()
  })

  // Codex r4: la comparación usaba lo que viaja, y las claves del SAT no viajan mientras el plan se vuelve a consultar.
  it.each(['alta', 'edición'])('🔴 la clave del SAT elegida cuenta aunque el plan deje de contestar (%s)', async caso => {
    access.cfdi = true
    const alta = caso === 'alta'
    http.get.mockResolvedValue({ data: { data: existingProduct } })
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const ventana = () => (
      <QueryClientProvider client={cliente}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ProductWizardDialog open onOpenChange={cierra} mode={alta ? 'create' : 'edit'} productType="REGULAR" productId={alta ? undefined : 'p1'} />
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(ventana())
    if (!alta) {
      await screen.findByDisplayValue('250')
      await openOptional('fiscal')
    }
    const sat = within((await waitFor(() => document.querySelector('[data-tour="product-sat-keys"]') ?? Promise.reject())) as HTMLElement)
    await userEvent.click(sat.getAllByRole('combobox')[0])
    await userEvent.click(await screen.findByRole('option', { name: /53121603/ }))
    access.cfdi = false
    rerender(ventana())
    await userEvent.click(screen.getByRole('button', { name: 'cancel' }))
    expect(pregunta()).toBeInTheDocument()
    expect(cierra).not.toHaveBeenCalled()
  })

  it('🔴 en el alta tampoco', async () => {
    mount()
    await fillProduct('   ')
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    expect(await screen.findByText('wizard.step1.nameRequired')).toBeInTheDocument()
    expect(inventory.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
  })

  describe('sin permiso para cambiar el menú', () => {
    const ver = async (progreso?: Record<string, unknown>, producto: Record<string, unknown> = {}) => {
      http.get.mockResolvedValue({ data: { data: { ...existingProduct, ...producto } } })
      if (progreso) inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: progreso } })
      mount({ mode: 'edit', onOpenChange: cierra })
      await screen.findByDisplayValue('250')
    }

    it('🔴 se abre para ver: lo dice, nada se puede cambiar y no hay «Guardar»', async () => {
      access.role = 'WAITER'
      access.permisos = ['menu:read']
      await ver(cantidad)
      expect(await screen.findByText('products.soloVer')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'save' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'cancel' })).not.toBeInTheDocument()
      expect(await screen.findByLabelText(/^wizard\.step3\.reorderPoint/)).toBeDisabled()
      expect(screen.getByRole('radiogroup')).toHaveAttribute('tabindex', '-1') // el teclado no se detiene en un grupo apagado
      for (const campo of document.querySelectorAll('form input, form textarea, form button')) expect(campo).toBeDisabled()
      // Sólo lo que el producto trae: ofrecerle «Agregar…» apagados no le sirve.
      expect(document.querySelector('[data-tour^="product-wizard-add-"]')).toBeNull()
      expect(screen.queryByRole('button', { name: 'wizard.optional.remove' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'common:close' }))
      expect(pregunta()).not.toBeInTheDocument()
      expect(cierra).toHaveBeenCalledWith(false)
    })

    it('🔴 los tiempos y las notas de la receta se ven sin tener que desplegarlos: el botón está apagado', async () => {
      access.role = 'KITCHEN'
      access.permisos = ['menu:read', 'inventory:read']
      conReceta()
      await ver(receta)
      expect((await screen.findByDisplayValue('Caliente')).closest('[data-state]')).toHaveAttribute('data-state', 'open')
    })

    it('🔴 no le recomienda cómo llevar el inventario: decía «no tienes acceso» junto a las existencias que sí ve', async () => {
      access.role = 'WAITER'
      access.permisos = ['menu:read']
      await ver(cantidad)
      expect(await screen.findByLabelText(/^wizard\.step3\.reorderPoint/)).toBeDisabled()
      expect(screen.queryByText(/wizard\.step2\.recommendation/)).not.toBeInTheDocument()
    })

    it('🔴 la clave del SAT tampoco se quita con el teclado: su botón no es un `button` y el `fieldset` no lo apaga (Codex r2)', async () => {
      access.cfdi = true
      access.role = 'WAITER'
      access.permisos = ['menu:read']
      await ver(undefined, { satProductKey: '53121603', satUnitKey: 'H87' })
      const sat = await waitFor(() => document.querySelector('[data-tour="product-sat-keys"]') as HTMLElement)
      expect(within(sat).getByText(/H87/)).toBeInTheDocument()
      expect(sat.querySelectorAll('[role="button"]')).toHaveLength(0)
    })

    it('🔴 sin foto, el recuadro para subirla no responde', async () => {
      access.role = 'WAITER'
      access.permisos = ['menu:read']
      await ver(undefined, { imageUrl: null })
      expect(screen.getByRole('button', { name: 'wizard.step1.browseFile' })).toHaveAttribute('aria-disabled', 'true')
    })

    it('mientras no se sabe su puesto (no ha llegado o falló) no se le apaga: decide el SERVIDOR', async () => {
      access.role = null
      access.permisos = []
      await ver()
      expect(screen.queryByText('products.soloVer')).not.toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())
    })
  })
})

// El 12 % de los productos trae todavía un tipo viejo y el recuadro salía sin nada escrito.
it.each([
  ['BEVERAGE', 'products.create.types.beverage'],
  ['REGULAR', 'Producto regular'],
])('🔴 «Tipo de producto» dice el nombre también con los tipos viejos: %s', async (type, nombre) => {
  http.get.mockResolvedValue({ data: { data: { ...existingProduct, type } } })
  mount({ mode: 'edit', productType: type as ProductType })
  await screen.findByDisplayValue('250')
  expect(screen.getByText(nombre)).toBeInTheDocument()
})
