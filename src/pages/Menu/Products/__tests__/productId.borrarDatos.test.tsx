/**
 * Ficha del producto — borrar la descripción o el código de barras (hz:e8c8a280:D1): vacío viaja como `null`
 * (`undefined` no viaja en el JSON y el SERVIDOR conservaba el dato de antes).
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
const foto = vi.hoisted(() => ({ subiendo: false }))
vi.mock('@/hooks/use-image-uploader', () => ({
  useImageUploader: () => ({
    uploading: foto.subiendo,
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

beforeEach(() => {
  foto.subiendo = false
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Botanas' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.getIvaPorProducto.mockResolvedValue(estado())
  svc.getProductBrands.mockResolvedValue([])
  svc.getProduct.mockResolvedValue(producto({ description: 'Tueste medio', gtin: '7501000000001' }))
  svc.updateProduct.mockResolvedValue({})
})

async function guardar() {
  await userEvent.click(screen.getByRole('button', { name: /save|guardar/i }))
  await waitFor(() => expect(svc.updateProduct).toHaveBeenCalled())
  return svc.updateProduct.mock.calls[0][2]
}

describe('ficha de producto: borrar descripción y código de barras', () => {
  it('vaciarlos manda null', async () => {
    renderFicha()
    await userEvent.clear(await screen.findByDisplayValue('Tueste medio'))
    await userEvent.clear(screen.getByDisplayValue('7501000000001'))
    expect(await guardar()).toMatchObject({ description: null, gtin: null })
  })

  it('con texto manda el texto', async () => {
    renderFicha()
    const descripcion = await screen.findByDisplayValue('Tueste medio')
    await userEvent.clear(descripcion)
    await userEvent.type(descripcion, 'Tueste oscuro')
    expect(await guardar()).toMatchObject({ description: 'Tueste oscuro', gtin: '7501000000001' })
  })

  it('mientras sube una foto no deja guardar: se guardaría sin ella (hz:15ec4b14:D1)', async () => {
    foto.subiendo = true
    renderFicha()
    await userEvent.type(await screen.findByDisplayValue('Tueste medio'), ' oscuro')
    expect(screen.getByRole('button', { name: /save|guardar/i })).toBeDisabled()
  })
})
