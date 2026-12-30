/**
 * W1 (full-testing del conector Shopify, 10-oct-2026): la ficha de edición de producto no conocía el tipo canónico
 * `REGULAR` (ni los demás de Square que usa el asistente de alta). Todo producto regular —el que crea el asistente y el
 * que importa Shopify— se veía mal y no se podía guardar sin elegir un tipo viejo («Retail» ⇒ RETAIL, deprecado).
 * La ficha debe mostrar y conservar el tipo real del producto, ofrecer los tipos del asistente y seguir mostrando los
 * tipos viejos de los productos que ya los tienen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Radix Select usa pointer capture, que jsdom no trae. Funciones planas, NO vi.fn() (mockReset: true las vaciaría).
Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

const svc = vi.hoisted(() => ({
  getProduct: vi.fn(),
  updateProduct: vi.fn(),
  getMenuCategories: vi.fn(),
  getModifierGroups: vi.fn(),
  deleteProduct: vi.fn(),
  // IVA por producto (6b): la ficha ahora lee el estado del IVA; la clave es una función plana (no vi.fn).
  getIvaPorProducto: vi.fn(),
  IVA_QUERY_KEY: (venueId: string) => ['iva-por-producto', venueId] as const,
}))
vi.mock('@/services/menu.service', () => svc)
vi.mock('@/services/inventory.service', () => ({ recipesApi: { get: vi.fn() } }))
vi.mock('@/api', () => ({ default: { patch: vi.fn(), get: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-tienda', venue: { id: 'v1', organizationId: 'o1' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
// Funciones ESTABLES, como las del contexto real: el efecto que llena el formulario depende de ellas y, si cambiaran en
// cada render, el formulario se reiniciaría a cada tecla.
const migas = vi.hoisted(() => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
vi.mock('@/hooks/use-image-uploader', () => ({
  useImageUploader: () => ({
    uploading: false,
    imageUrl: null,
    imageForCrop: null,
    crop: { x: 0, y: 0 },
    zoom: 1,
    onCropComplete: () => undefined,
    handleFileUpload: () => undefined,
    handleCropConfirm: () => undefined,
    handleFileRemove: () => undefined,
    setImageForCrop: () => undefined,
    setCrop: () => undefined,
    setZoom: () => undefined,
  }),
}))
vi.mock('@/pages/Inventory/components/ProductWizardDialog', () => ({ ProductWizardDialog: () => null }))
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
// La llave tal cual (los tipos viejos se ven por su llave de i18n); el idioma, español, como la mayoría de los negocios.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es-MX' } }),
}))

import ProductId from '../productId'
import { recipesApi } from '@/services/inventory.service'

const producto = (type: string) => ({
  id: 'p1',
  venueId: 'v1',
  name: 'Camiseta lino',
  sku: 'CAM-001',
  gtin: '',
  description: '',
  price: 499,
  type,
  imageUrl: null,
  categoryId: 'c1',
  category: { id: 'c1', name: 'Ropa' },
  modifierGroups: [],
  trackInventory: true,
  inventoryMethod: 'QUANTITY',
  unit: 'UNIT',
  soldByWeight: false,
  inventory: { currentStock: 10, minimumStock: 2 },
})

function pintar(ruta = '/menumaker/products/p1') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/menumaker/products/:productId" element={<ProductId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Cambia el precio (el botón de guardar sólo se prende con un cambio) y guarda, sin tocar el tipo. */
async function guardarSinTocarElTipo() {
  const precio = await screen.findByDisplayValue('499')
  await userEvent.clear(precio)
  await userEvent.type(precio, '520')
  await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
}

beforeEach(() => {
  svc.getIvaPorProducto.mockResolvedValue({
    encendido: false,
    habilitadoAt: null,
    contabilidad: false,
    bloqueos: [],
    avisos: [],
    facturasSinSello: [],
  })
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Ropa' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.updateProduct.mockResolvedValue({})
})

describe('ficha de producto: el tipo (W1)', () => {
  it('un producto REGULAR se ve como «Producto regular» y se guarda sin error conservando REGULAR (no lo manda)', async () => {
    svc.getProduct.mockResolvedValue(producto('REGULAR'))
    pintar()
    expect(await screen.findByRole('combobox', { name: 'products.create.type' })).toHaveTextContent('Producto regular')
    await guardarSinTocarElTipo()
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toEqual({ price: 520, expectedSoldByWeight: false })
    expect(screen.queryByText('products.create.typeRequired')).not.toBeInTheDocument()
  })

  it('ofrece los tipos alineados con Square, sin la lista vieja y SIN servicio con cita ni clase (los maneja «Servicios»)', async () => {
    svc.getProduct.mockResolvedValue(producto('REGULAR'))
    pintar()
    const tipo = await screen.findByRole('combobox', { name: 'products.create.type' })
    await waitFor(() => expect(tipo).toHaveTextContent('Producto regular'))
    await userEvent.click(tipo)
    const opciones = (await screen.findAllByRole('option')).map(o => o.textContent)
    expect(opciones).toEqual(['Producto regular', 'Bebidas y alimentos preparados', 'Evento', 'Producto digital', 'Donación', 'Otro'])
  })

  it.each([
    ['CLASS', true],
    ['APPOINTMENTS_SERVICE', true],
    ['REGULAR', false],
  ])('hz:99e19f75:D2 — %s en $0: ¿se guarda? %s', async (codigo, seGuarda) => {
    svc.getProduct.mockResolvedValue({ ...producto(codigo), trackInventory: false, inventoryMethod: null })
    pintar()
    const precio = await screen.findByDisplayValue('499')
    await userEvent.clear(precio)
    await userEvent.type(precio, '0')
    await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
    if (seGuarda) {
      await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
      expect(svc.updateProduct.mock.calls[0][2]).toEqual({ price: 0, expectedSoldByWeight: false })
    } else {
      expect(await screen.findByText('products.create.pricePositive')).toBeInTheDocument()
      expect(svc.updateProduct).not.toHaveBeenCalled()
    }
  })

  it.each([
    ['APPOINTMENTS_SERVICE', 'Servicio con cita'],
    ['CLASS', 'Clase / Taller'],
    ['EVENT', 'Evento'],
    ['SERVICE', 'products.create.types.service'],
  ])('hz:3b3000c9:D4 — un %s muestra su tipo en gris, dice por qué y lo conserva al guardar lo demás', async (codigo, nombre) => {
    svc.getProduct.mockResolvedValue({ ...producto(codigo), trackInventory: false, inventoryMethod: null })
    pintar()
    const tipo = await screen.findByRole('combobox', { name: 'products.create.type' })
    await waitFor(() => expect(tipo).toHaveTextContent(nombre))
    expect(tipo).toBeDisabled()
    expect(screen.getByText('products.detail.tipoFijo')).toBeInTheDocument()
    await guardarSinTocarElTipo()
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toEqual({ price: 520, expectedSoldByWeight: false })
  })

  it('un producto que no se agenda sí cambia de tipo, y no sale la explicación', async () => {
    svc.getProduct.mockResolvedValue(producto('REGULAR'))
    pintar()
    expect(await screen.findByRole('combobox', { name: 'products.create.type' })).toBeEnabled()
    expect(screen.queryByText('products.detail.tipoFijo')).toBeNull()
  })

  it('un producto con un tipo VIEJO (RETAIL) lo sigue mostrando y, sin tocarlo, lo conserva al guardar', async () => {
    svc.getProduct.mockResolvedValue(producto('RETAIL'))
    pintar()
    const tipo = await screen.findByRole('combobox', { name: 'products.create.type' })
    await waitFor(() => expect(tipo).toHaveTextContent('products.create.types.retail'))
    await guardarSinTocarElTipo()
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toEqual({ price: 520, expectedSoldByWeight: false })
  })

  it('los demás tipos viejos también se ven con su nombre (FOOD ⇒ Comida)', async () => {
    svc.getProduct.mockResolvedValue(producto('FOOD'))
    pintar()
    const tipo = await screen.findByRole('combobox', { name: 'products.create.type' })
    await waitFor(() => expect(tipo).toHaveTextContent('products.create.types.food'))
  })
})

describe('la receta del producto si falla su lectura', () => {
  const conReceta = () => {
    svc.getProduct.mockResolvedValue({ ...producto('REGULAR'), inventoryMethod: 'RECIPE' })
    return vi.mocked(recipesApi.get)
  }

  it('un fallo avisa, y no dice que no tiene ingredientes', async () => {
    conReceta().mockRejectedValue(Object.assign(new Error('500'), { response: { status: 500 } }))
    pintar('/menumaker/products/p1#inventory')
    await screen.findByRole('alert')
    expect(screen.queryByText('products.detail.inventory.noIngredients')).toBeNull()
    expect(screen.queryByRole('button', { name: 'products.detail.inventory.addIngredient' })).toBeNull()
  })

  it('un 404 sí es un producto sin receta, y ofrece agregarla sin avisar', async () => {
    conReceta().mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }))
    pintar('/menumaker/products/p1#inventory')
    await screen.findByRole('button', { name: 'products.detail.inventory.addIngredient' })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('las listas de la ficha si falla su lectura', () => {
  const conModificadores = () =>
    svc.getProduct.mockResolvedValue({ ...producto('REGULAR'), modifierGroups: [{ groupId: 'mg1', group: { id: 'mg1', name: 'Extras' } }] })
  afterEach(() => onlineManager.setOnline(true))

  it('🔴 falla sólo la lista de modificadores: avisa y guardar no le borra los que tiene', async () => {
    conModificadores()
    svc.getModifierGroups.mockRejectedValue(new Error('500'))
    pintar()
    await guardarSinTocarElTipo()
    await new Promise(r => setTimeout(r, 30))
    expect(svc.updateProduct).not.toHaveBeenCalled()
    expect(screen.getByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'modifiers.forms.save' })).toBeDisabled()
  })

  it('con la lista sana se guarda, y los modificadores que no tocó no viajan', async () => {
    conModificadores()
    svc.getModifierGroups.mockResolvedValue([{ id: 'mg1', name: 'Extras' }])
    pintar()
    await guardarSinTocarElTipo()
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toEqual({ price: 520, expectedSoldByWeight: false })
    expect(screen.queryByText('loadFailure.empty')).toBeNull()
  })

  it('falla sólo la lista de categorías: avisa en vez de enseñar la ficha en blanco', async () => {
    conModificadores()
    svc.getMenuCategories.mockRejectedValue(new Error('500'))
    pintar()
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'products.create.sku' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'modifiers.forms.save' })).toBeNull()
  })

  it('sin internet avisa, no dice que el producto no existe', async () => {
    conModificadores()
    onlineManager.setOnline(false)
    pintar()
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.queryByText('products.detail.notFound')).toBeNull()
  })

  it('un producto que de verdad no existe sigue diciéndolo', async () => {
    svc.getProduct.mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } }))
    pintar()
    expect(await screen.findByText('products.detail.notFound')).toBeInTheDocument()
    expect(screen.queryByText('loadFailure.empty')).toBeNull()
  })
})

// hz:7dc9092c:D19 — la venta guarda el costo del producto por unidad de venta (D1): al pasar a peso, el costo por pieza ya no sirve.
describe('ficha de producto: el costo al cambiar a venta por peso (D19)', () => {
  it('pasar a peso pide el costo por kilo y lo guarda con el producto', async () => {
    svc.getProduct.mockResolvedValue({ ...producto('REGULAR'), cost: 40 })
    pintar()
    await userEvent.click(await screen.findByRole('switch', { name: 'products.detail.soldByWeight' }))
    await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
    const costo = await screen.findByLabelText('products.detail.inventory.costPerKg')
    expect(costo).toHaveValue(null)
    expect(screen.getByText('products.detail.inventory.costChanged')).toBeInTheDocument()
    expect(svc.updateProduct).not.toHaveBeenCalled()
    await userEvent.type(costo, '120')
    await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toMatchObject({ soldByWeight: true, unit: 'KILOGRAM', cost: 120 })
  })

  it('sin costo guardado, pasar a peso no pide nada de más', async () => {
    svc.getProduct.mockResolvedValue({ ...producto('REGULAR'), cost: null })
    pintar()
    await userEvent.click(await screen.findByRole('switch', { name: 'products.detail.soldByWeight' }))
    await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).not.toHaveProperty('cost')
  })

  // hz:fadcb147:D29: el SERVIDOR vacía el costo si cambia la forma de venta y el costo no viaja; confirmar el MISMO número debe viajar.
  it('pasar a peso y confirmar el mismo número: el costo viaja igual', async () => {
    svc.getProduct.mockResolvedValue({ ...producto('REGULAR'), cost: 40 })
    pintar()
    await userEvent.click(await screen.findByRole('switch', { name: 'products.detail.soldByWeight' }))
    await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' })) // D19: lleva al costo por kilo
    await userEvent.type(await screen.findByLabelText('products.detail.inventory.costPerKg'), '40')
    await userEvent.click(screen.getByRole('button', { name: 'modifiers.forms.save' }))
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toMatchObject({ soldByWeight: true, unit: 'KILOGRAM', cost: 40 })
  })

  it('REGRESIÓN — sin cambiar la forma de venta, el mismo costo no viaja', async () => {
    svc.getProduct.mockResolvedValue({ ...producto('REGULAR'), cost: 40 })
    pintar()
    await guardarSinTocarElTipo()
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).not.toHaveProperty('cost')
  })
})
