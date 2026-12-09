/**
 * Ficha del producto — campo «Marca» (hz:5fad4f26:D18), en los datos generales.
 *
 * La marca es opcional y sólo para reportes. Se ELIGE de las que ya usa el negocio o se crea ahí mismo; si lo escrito es una que ya
 * existe con otras mayúsculas o acentos, se ofrece la existente y no una nueva («sabritas» → «Sabritas»). La ficha sólo MANDA la
 * marca si el dueño la cambió: quien no usa marcas guarda exactamente lo de siempre.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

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
  getIvaPorProducto: vi.fn(),
  getProductBrands: vi.fn(),
  // Función plana (no vi.fn): la clave de la consulta del estado del IVA.
  IVA_QUERY_KEY: (venueId: string) => ['iva-por-producto', venueId] as const,
}))
vi.mock('@/services/menu.service', () => svc)
vi.mock('@/services/inventory.service', () => ({ recipesApi: { get: vi.fn() } }))
vi.mock('@/api', () => ({ default: { patch: vi.fn(), get: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-tienda', venue: { id: 'v1', organizationId: 'o1' } }),
}))
const toastMock = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
// Funciones ESTABLES, como las del contexto real: el efecto que llena el formulario depende de ellas.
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
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o?.name !== undefined ? `${k}:${o.name}` : k),
    i18n: { language: 'es-MX' },
  }),
}))

import ProductId from '../productId'
import esMenu from '@/locales/es/menu.json'
import enMenu from '@/locales/en/menu.json'

const estado = (over = {}) => ({
  encendido: false,
  habilitadoAt: null,
  contabilidad: false,
  bloqueos: [],
  avisos: [],
  facturasSinSello: [],
  ...over,
})
const producto = (over = {}) => ({
  id: 'p1',
  venueId: 'v1',
  name: 'Café en grano',
  sku: 'CAFE-001',
  gtin: '',
  description: '',
  price: 250,
  type: 'REGULAR',
  imageUrl: null,
  categoryId: 'c1',
  category: { id: 'c1', name: 'Café' },
  modifierGroups: [],
  trackInventory: false,
  inventoryMethod: null,
  ivaTratamiento: 'IVA_16',
  ...over,
})

function renderFicha() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/menumaker/products/p1']}>
        <Routes>
          <Route path="/menumaker/products/:productId" element={<ProductId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const guardarBtn = () => screen.getByRole('button', { name: /save|guardar/i })
const campoMarca = () => screen.findByRole('combobox', { name: 'products.brand.label' })

beforeEach(() => {
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Botanas' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.getIvaPorProducto.mockResolvedValue(estado())
  svc.getProductBrands.mockResolvedValue([
    { name: 'Peñafiel', products: 3 },
    { name: 'Sabritas', products: 12 },
  ])
  svc.updateProduct.mockResolvedValue({})
})

describe('ficha de producto: Marca', () => {
  it('enseña la marca guardada, y «Sin marca» si no tiene', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: 'Sabritas' }))
    renderFicha()
    // El campo se pinta antes de que el efecto llene el formulario con el producto: se espera el texto, no el campo.
    const campo = await campoMarca()
    await waitFor(() => expect(campo).toHaveTextContent('Sabritas'))
  })

  it('elegir una marca del negocio la manda al guardar', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: null }))
    renderFicha()
    const campo = await campoMarca()
    expect(campo).toHaveTextContent('products.brand.none')
    await userEvent.click(campo)
    await userEvent.click(await screen.findByRole('option', { name: /Peñafiel/ }))
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalled())
    expect(svc.updateProduct.mock.calls[0][2]).toMatchObject({ brand: 'Peñafiel' })
  })

  it('🔴 escribir «sabritas» ofrece la que ya existe («Sabritas») y NO una nueva', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: null }))
    renderFicha()
    await userEvent.click(await campoMarca())
    await userEvent.type(await screen.findByPlaceholderText('products.brand.searchPlaceholder'), 'sabritas')
    expect(await screen.findByRole('option', { name: /Sabritas/ })).toBeInTheDocument()
    expect(screen.queryByText(/products\.brand\.newBrand/)).not.toBeInTheDocument()
  })

  it('una marca que no existe se crea ahí mismo, ya limpia', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: null }))
    renderFicha()
    await userEvent.click(await campoMarca())
    await userEvent.type(await screen.findByPlaceholderText('products.brand.searchPlaceholder'), '  Bimbo  ')
    await userEvent.click(await screen.findByText('products.brand.newBrand:Bimbo'))
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalled())
    expect(svc.updateProduct.mock.calls[0][2]).toMatchObject({ brand: 'Bimbo' })
  })

  it('quitarla («Sin marca») manda null', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: 'Sabritas' }))
    renderFicha()
    const campo = await campoMarca()
    await waitFor(() => expect(campo).toHaveTextContent('Sabritas')) // ya se llenó el formulario: «quitarla» sí es un cambio
    await userEvent.click(campo)
    await userEvent.click(await screen.findByRole('option', { name: 'products.brand.none' }))
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalled())
    expect(svc.updateProduct.mock.calls[0][2]).toMatchObject({ brand: null })
  })

  it('REGRESIÓN — sin tocar la marca, el guardado NO la manda', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: 'Sabritas' }))
    renderFicha()
    await campoMarca()
    const precio = await screen.findByDisplayValue('250')
    await userEvent.clear(precio)
    await userEvent.type(precio, '260')
    await userEvent.click(guardarBtn())
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalled())
    expect(svc.updateProduct.mock.calls[0][2]).toMatchObject({ price: 260 })
    expect(svc.updateProduct.mock.calls[0][2]).not.toHaveProperty('brand')
  })

  it('🔴 la etiqueta «Marca» va ARRIBA del selector (como «Nombre» y «Precio») y el desplegable mide lo mismo que el selector', async () => {
    svc.getProduct.mockResolvedValue(producto({ brand: null }))
    renderFicha()
    const campo = await campoMarca()
    // Una columna: la etiqueta, el selector y la ayuda, uno debajo del otro (antes la etiqueta, en línea, quedaba a la izquierda).
    const bloque = campo.closest('[data-tour="product-brand"]') as HTMLElement
    expect(bloque.className).toMatch(/\bgrid\b|\bflex-col\b/)
    await userEvent.click(campo)
    const desplegable = (await screen.findByPlaceholderText('products.brand.searchPlaceholder')).closest(
      '[data-radix-popper-content-wrapper] > *',
    ) as HTMLElement
    // Tailwind 4: `w-[--var]` no genera nada; el ancho del selector va con `var(...)`, y sin un mínimo que lo haga más ancho.
    expect(desplegable.className).toContain('w-[var(--radix-popover-trigger-width)]')
    expect(desplegable.className).not.toMatch(/min-w-/)
  })

  it('los textos existen en español y en inglés', () => {
    for (const json of [esMenu, enMenu] as Array<{ products: { brand?: Record<string, string> } }>) {
      for (const k of ['label', 'help', 'none', 'searchPlaceholder', 'existingHeading', 'newBrand', 'loading', 'loadError', 'tooLong'])
        expect(json.products.brand?.[k], k).toBeTruthy()
    }
    expect(esMenu.products.brand.label).toBe('Marca')
  })
})
