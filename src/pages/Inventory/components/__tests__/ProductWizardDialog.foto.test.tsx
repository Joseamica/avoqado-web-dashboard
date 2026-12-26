/** La foto al editar un producto: no se pierde al guardar antes de tiempo ni se borra antes de guardar (hz:15ec4b14:D1). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
// El cargador es el de verdad; sólo se simulan Firebase y el recorte.
const nube = vi.hoisted(() => ({
  subidas: [] as Array<{ error: (e: Error) => void; complete: () => Promise<void> }>,
  deleteObject: vi.fn(),
}))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/utils/cropImage', () => ({ getCroppedImg: async () => 'blob:recortada' }))
vi.mock('firebase/storage', () => ({
  ref: () => ({}),
  getDownloadURL: async () => 'https://cdn.example.com/nueva.jpg',
  deleteObject: nube.deleteObject,
  uploadBytesResumable: () => ({
    snapshot: { ref: {} },
    on: (_e: string, _p: unknown, error: (e: Error) => void, complete: () => Promise<void>) => nube.subidas.push({ error, complete }),
  }),
}))
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react')
  return {
    default: function Recorte({ onCropComplete }: { onCropComplete: (a: unknown, b: unknown) => void }) {
      useEffect(() => onCropComplete(null, { x: 0, y: 0, width: 400, height: 400 }), []) // eslint-disable-line react-hooks/exhaustive-deps
      return null
    },
  }
})
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es-MX' } }),
}))

import { ProductWizardDialog } from '../ProductWizardDialog'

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
function abrir() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ProductWizardDialog open onOpenChange={() => undefined} mode="edit" productId="p1" productType="REGULAR" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const guardar = () => screen.getByRole('button', { name: 'save' })
const foto = () => screen.queryByAltText('wizard.step1.imageUrl')

/** «Sustituir» o «Examinar» abre el selector del navegador con un input suelto: se atrapa y se le da el archivo. */
async function elegirFoto(boton: string) {
  const crear = document.createElement.bind(document)
  let input: HTMLInputElement | undefined
  const espia = vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
    const el = crear(tag, o)
    if (tag === 'input') input = el as HTMLInputElement
    return el
  }) as typeof document.createElement)
  fireEvent.click(screen.getByRole('button', { name: boton }))
  espia.mockRestore()
  act(() => input!.onchange!({ target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } } as unknown as Event))
  await screen.findByRole('button', { name: 'wizard.step1.confirm' })
}
async function guardado() {
  fireEvent.click(guardar())
  await waitFor(() => expect(http.put).toHaveBeenCalled())
  return http.put.mock.calls[0][1]
}

// Suben, recortan y releen de verdad: en una máquina cargada un segundo de espera no alcanza.
configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  nube.subidas.length = 0
  access.cfdi = false
  global.fetch = vi.fn(async () => ({ blob: async () => new Blob(['x']) })) as unknown as typeof fetch
  menu.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'General' }])
  menu.getModifierGroups.mockResolvedValue([])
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
  inventory.rawMaterialsApi.getAll.mockResolvedValue({ data: { data: [] } })
  inventory.recipesApi.get.mockResolvedValue({ data: { data: null } })
  groups.listOptionLibrary.mockResolvedValue([])
  http.get.mockResolvedValue({ data: { data: existingProduct } })
  http.put.mockResolvedValue({ data: {} })
})

describe('ProductWizardDialog: la foto al editar (hz:15ec4b14:D1)', () => {
  it('«Guardar» espera a que la foto termine de subir, y entonces la manda', async () => {
    abrir()
    await waitFor(() => expect(foto()).toHaveAttribute('src', existingProduct.imageUrl))
    await elegirFoto('wizard.step1.replace')
    expect(guardar()).toBeDisabled() // elegida, sin recortar
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.confirm' }))
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    expect(guardar()).toBeDisabled() // subiendo
    await act(() => nube.subidas[0].complete())
    expect(foto()).toHaveAttribute('src', 'https://cdn.example.com/nueva.jpg')
    expect(await guardado()).toMatchObject({ imageUrl: 'https://cdn.example.com/nueva.jpg' })
  })

  it('si la subida falla y la persona se arrepiente, el producto conserva la foto que tenía', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    abrir()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await elegirFoto('wizard.step1.replace')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.confirm' }))
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    act(() => nube.subidas[0].error(new Error('sin red')))
    const recorte = screen.getByRole('button', { name: 'wizard.step1.confirm' }).parentElement as HTMLElement
    fireEvent.click(within(recorte).getByRole('button', { name: 'cancel' }))
    expect(foto()).toHaveAttribute('src', existingProduct.imageUrl)
    expect(await guardado()).not.toHaveProperty('imageUrl') // sin cambio no viaja: no deshace la que otro le puso mientras tanto
  })

  it('«Eliminar» no borra nada hasta «Guardar», que manda la foto en `null`', async () => {
    abrir()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.delete' }))
    expect(foto()).not.toBeInTheDocument()
    expect(http.put).not.toHaveBeenCalled()
    expect(nube.deleteObject).not.toHaveBeenCalled()
    expect((await guardado()).imageUrl).toBeNull()
  })

  it.each([
    [
      'el inventario falla después',
      () => inventory.productWizardApi.configureSimpleStock.mockRejectedValueOnce(new Error('sin red')),
      true,
    ],
    ['se pierde la respuesta', () => http.put.mockRejectedValueOnce(new Error('sin red')), false],
  ])('%s: si la persona quita la foto recién guardada, el segundo intento sí la quita', async (_caso, fallar, conInventario) => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, imageUrl: null } } })
    if (conInventario) {
      const details = { currentStock: 7, costPerUnit: 120, reorderPoint: 5 }
      inventory.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'QUANTITY', details } } })
    }
    abrir()
    await waitFor(() => expect(guardar()).toBeEnabled())
    if (conInventario) fireEvent.change(await screen.findByDisplayValue('7'), { target: { value: '9' } })
    await elegirFoto('wizard.step1.browseFile')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.confirm' }))
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    fallar()
    expect((await guardado()).imageUrl).toBe('https://cdn.example.com/nueva.jpg')
    await waitFor(() => expect(toast).toHaveBeenCalled())
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.delete' }))
    http.put.mockClear() // con inventario, el primer guardado mandó dos
    expect((await guardado()).imageUrl).toBeNull()
  })

  it('una foto subida y eliminada antes de guardar deja el producto como estaba: el campo no viaja', async () => {
    http.get.mockResolvedValue({ data: { data: { ...existingProduct, imageUrl: null } } })
    abrir()
    await waitFor(() => expect(guardar()).toBeEnabled())
    await elegirFoto('wizard.step1.browseFile')
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.confirm' }))
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    fireEvent.click(screen.getByRole('button', { name: 'wizard.step1.delete' }))
    expect(await guardado()).not.toHaveProperty('imageUrl')
  })
})
