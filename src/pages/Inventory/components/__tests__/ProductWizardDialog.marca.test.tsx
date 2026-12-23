/**
 * Asistente de producto — campo «Marca» (hz:5fad4f26:D18), junto a la categoría (datos generales). Al crear sólo se manda si trae
 * marca; al editar, sólo si cambió. Sin marcas el envío es el de siempre (lo cuidan las fotos de ProductWizardDialog.payload.test).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  getProductBrands: vi.fn(),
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
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o?.name !== undefined ? `${key}:${o.name}` : key),
    i18n: { language: 'es-MX' },
  }),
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
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } }),
}: { mode?: 'create' | 'edit'; productType?: ProductType; client?: QueryClient } = {}) {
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

describe('ProductWizardDialog: Marca', () => {
  beforeEach(() => {
    menu.getProductBrands.mockResolvedValue([{ name: 'Sabritas', products: 4 }])
  })

  it('al crear, la marca elegida viaja con el producto', async () => {
    mount()
    await fillProduct('Papas 45 g', '20')
    await userEvent.click(await screen.findByRole('combobox', { name: 'products.brand.label' }))
    await userEvent.type(await screen.findByPlaceholderText('products.brand.searchPlaceholder'), 'SABRITAS')
    await userEvent.click(await screen.findByRole('option', { name: /Sabritas/ }))
    const llamadas = await saveCreate()
    expect(llamadas[0][1].product).toMatchObject({ name: 'Papas 45 g', brand: 'Sabritas' })
  })

  it('REGRESIÓN — al crear sin marca, el producto no lleva `brand`', async () => {
    mount()
    await fillProduct()
    const llamadas = await saveCreate()
    expect(llamadas[0][1].product).not.toHaveProperty('brand')
  })

  it('al editar, cambiarla la manda; la de antes se enseña al abrir', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, brand: 'Sabritas' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    const campo = await screen.findByRole('combobox', { name: 'products.brand.label' })
    await waitFor(() => expect(campo).toHaveTextContent('Sabritas'))
    await userEvent.click(campo)
    await userEvent.type(await screen.findByPlaceholderText('products.brand.searchPlaceholder'), 'Bimbo')
    await userEvent.click(await screen.findByText('products.brand.newBrand:Bimbo'))
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).toMatchObject({ brand: 'Bimbo' })
  })

  it('REGRESIÓN — al editar sin tocarla, no se manda', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, brand: 'Sabritas' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).not.toHaveProperty('brand')
  })

  it('🔴 si OTRA persona cambió la marca mientras el asistente sigue abierto, guardar otro campo no la regresa (Codex D18 #6)', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, brand: 'Sabritas' } } })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    mount({ mode: 'edit', client })
    const nombre = await screen.findByDisplayValue('Café en grano')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'products.brand.label' })).toHaveTextContent('Sabritas'))

    // GERENTE B guarda «Bimbo»: la ficha se vuelve a leer con el asistente abierto.
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, brand: 'Bimbo' } } })
    const lecturas = http.get.mock.calls.length
    await client.invalidateQueries()
    await waitFor(() => expect(http.get.mock.calls.length).toBeGreaterThan(lecturas))

    // GERENTE A sólo cambia el nombre y guarda.
    change(nombre, 'Café en grano 1 kg')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).toMatchObject({ name: 'Café en grano 1 kg' })
    expect(http.put.mock.calls[0][1]).not.toHaveProperty('brand')
  })

  it('🔴 si el inventario falla después de guardar «Bimbo», regresar a «Sabritas» y guardar otra vez SÍ la manda (Codex D18 r2)', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, brand: 'Sabritas' } } })
    inventory.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 7, minimumStock: 3, reservedStock: 0, costPerUnit: 20 } } },
    })
    inventory.productWizardApi.configureSimpleStock.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Sin respuesta' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    const existencias = await screen.findByDisplayValue('7')
    const campo = await screen.findByRole('combobox', { name: 'products.brand.label' })
    await waitFor(() => expect(campo).toHaveTextContent('Sabritas'))
    await userEvent.click(campo)
    await userEvent.type(await screen.findByPlaceholderText('products.brand.searchPlaceholder'), 'Bimbo')
    await userEvent.click(await screen.findByText('products.brand.newBrand:Bimbo'))
    change(existencias, '9')
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Sin respuesta' })))
    expect(http.put.mock.calls[0][1]).toMatchObject({ brand: 'Bimbo' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'save' })).toBeEnabled())

    // La marca SÍ quedó «Bimbo» en el servidor; la persona regresa a «Sabritas» y guarda otra vez.
    const llamadas = http.put.mock.calls.length
    await userEvent.click(screen.getByRole('combobox', { name: 'products.brand.label' }))
    await userEvent.click(await screen.findByRole('option', { name: /Sabritas/ }))
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put.mock.calls.length).toBeGreaterThan(llamadas))
    expect(http.put.mock.calls[llamadas][1]).toMatchObject({ brand: 'Sabritas' })
  })

  it('elegir la misma marca que se cargó al abrir no la manda', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, brand: 'Sabritas' } } })
    mount({ mode: 'edit' })
    await screen.findByDisplayValue('Café en grano')
    const campo = await screen.findByRole('combobox', { name: 'products.brand.label' })
    await waitFor(() => expect(campo).toHaveTextContent('Sabritas'))
    await userEvent.click(campo)
    await userEvent.click(await screen.findByRole('option', { name: /Sabritas/ }))
    await userEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    expect(http.put.mock.calls[0][1]).not.toHaveProperty('brand')
  })
})
