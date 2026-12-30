import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'

// Radix Select usa pointer capture, que jsdom no trae. Funciones planas, NO vi.fn() (mockReset: true las vaciaría).
Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

const svc = vi.hoisted(() => ({
  getMenuCategories: vi.fn(),
  getModifierGroups: vi.fn(),
  getIvaPorProducto: vi.fn(),
  // Función plana (no vi.fn): la clave de la consulta del estado del IVA.
  IVA_QUERY_KEY: (venueId: string) => ['iva-por-producto', venueId] as const,
}))
vi.mock('@/services/menu.service', () => svc)

const inv = vi.hoisted(() => ({
  productWizardApi: {
    shouldUseInventory: vi.fn(),
    getWizardProgress: vi.fn(),
    createProductWithInventory: vi.fn(),
    editProduct: vi.fn(),
  },
  rawMaterialsApi: { getAll: vi.fn() },
  recipesApi: { get: vi.fn(), update: vi.fn(), create: vi.fn() },
}))
vi.mock('@/services/inventory.service', () => inv)

const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }))
vi.mock('@/api', () => ({ default: http }))
const grupos = vi.hoisted(() => ({ createProductGroup: vi.fn(), listOptionLibrary: vi.fn() }))
vi.mock('@/services/productGroups.service', () => grupos)

const contexto = vi.hoisted(() => ({ venueId: 'v1' }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: contexto.venueId,
    venueSlug: 'mi-tienda',
    fullBasePath: '/venues/mi-tienda',
    venue: { id: contexto.venueId, organizationId: 'o1' },
  }),
}))
const permisos = vi.hoisted(() => ({ con: ['menu:create', 'inventory:update'] }))
// Sólo se deciden aquí los dos permisos del alta; lo demás contesta el hook real.
vi.mock('@/hooks/use-access', async importOriginal => {
  const real = await importOriginal<typeof import('@/hooks/use-access')>()
  const useAccess = () => {
    const acceso = real.useAccess()
    const can = (p: string) => (['menu:create', 'inventory:update'].includes(p) ? permisos.con.includes(p) : acceso.can(p))
    return { ...acceso, can }
  }
  return { ...real, useAccess }
})
const toastMock = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
const plan = vi.hoisted(() => ({ hasAccess: false, isResolved: true }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useVenueTier: () => ({}), useTierFeatureAccess: () => plan }))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/utils/cropImage', () => ({ getCroppedImg: async () => 'blob:foto-A' }))
vi.mock('firebase/storage', () => ({
  ref: () => ({}),
  getDownloadURL: async () => 'https://storage/foto-A.jpg',
  deleteObject: vi.fn(),
  uploadBytesResumable: () => ({
    snapshot: { ref: {} },
    on: (_event: string, _progress: unknown, _error: unknown, complete: () => void) => complete(),
  }),
}))
vi.mock('react-easy-crop', async () => {
  const { useEffect } = await import('react')
  return {
    default: function CropperMock({ onCropComplete }: any) {
      useEffect(() => {
        onCropComplete(null, { x: 0, y: 0, width: 400, height: 400 })
      }, [onCropComplete])
      return null
    },
  }
})
vi.mock('@/hooks/use-print-stations', () => ({ usePrintStations: () => ({ data: [], isLoading: false }) }))
vi.mock('@/components/PrintStationField', () => ({ PrintStationField: () => null }))
vi.mock('@/features/master-catalog/use-master-catalog-error', () => ({ useMasterCatalogError: () => () => false }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es-MX' } }),
}))

import { ProductWizardDialog } from '../ProductWizardDialog'
import { CreateRecipeWizard } from '../CreateRecipeWizard'

import { deleteObject } from 'firebase/storage'

const diferida = () => {
  let resolve!: (value: any) => void
  let reject!: (reason: any) => void
  const promise = new Promise<any>((si, no) => {
    resolve = si
    reject = no
  })
  return { promise, resolve, reject }
}
const producto = (id: string) => ({
  id,
  name: `Producto ${id}`,
  description: '',
  price: 250,
  type: 'REGULAR',
  categoryId: 'c1',
  imageUrl: '',
  sku: id,
  gtin: '',
  modifierGroups: [],
  ivaTratamiento: 'IVA_16',
})
const bloqueoA = {
  response: {
    status: 409,
    data: {
      code: 'IVA_ENCENDIDO_BLOQUEADO',
      details: {
        bloqueos: [{ codigo: 'APARATO_VIEJO', mensaje: 'Bloqueo de A', comoArreglar: 'Actualizar A' }],
      },
    },
  },
}
function montar(mode: 'create' | 'edit' = 'edit') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
  const onOpenChange = vi.fn()
  const onSuccess = vi.fn()
  const ui = (open: boolean, id: string, renderMode = mode, consumer = onSuccess) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ProductWizardDialog
          open={open}
          onOpenChange={onOpenChange}
          onSuccess={consumer}
          mode={renderMode}
          productId={renderMode === 'edit' ? id : undefined}
          productType="REGULAR"
        />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(ui(true, 'a'))
  return { qc, onOpenChange, onSuccess, abrir: (open: boolean, id = 'a', renderMode = mode, consumer = onSuccess) => rerender(ui(open, id, renderMode, consumer)) }
}
const guardar = () => userEvent.click(screen.getByRole('button', { name: 'save' }))
async function escribirB() {
  const nombre = await screen.findByDisplayValue('Producto b')
  fireEvent.change(nombre, { target: { value: 'B sin perder' } })
}

beforeEach(() => {
  contexto.venueId = 'v1'
  plan.hasAccess = false
  grupos.listOptionLibrary.mockResolvedValue([])
  grupos.createProductGroup.mockResolvedValue({ groupId: 'familia-nueva', productIds: ['variante-s', 'variante-m'], categoryId: 'c1' })
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Categoría' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.getIvaPorProducto.mockResolvedValue({ encendido: true, bloqueos: [], avisos: [], facturasSinSello: [] })
  inv.productWizardApi.shouldUseInventory.mockResolvedValue({ data: { data: {} } })
  inv.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: null, details: null } } })
  inv.productWizardApi.editProduct.mockResolvedValue({ data: {} })
  inv.productWizardApi.createProductWithInventory.mockResolvedValue({ data: { data: { productId: 'nuevo' } } })
  inv.recipesApi.get.mockResolvedValue({ data: { data: null } })
  http.get.mockImplementation(async (url: string) => ({ data: { data: producto(url.endsWith('/b') ? 'b' : 'a') } }))
  http.put.mockResolvedValue({ data: {} })
  global.fetch = vi.fn(async () => ({ blob: async () => new Blob(['foto']) })) as any
})

afterEach(() => { onlineManager.setOnline(true) })

describe('asistente — respuestas y fotos entre aperturas', () => {
  async function llenarAlta(nombre = 'Producto nuevo') {
    fireEvent.change(await screen.findByPlaceholderText('wizard.step1.namePlaceholder'), { target: { value: nombre } })
    await userEvent.click(screen.getByPlaceholderText('wizard.step1.categoryPlaceholder'))
    await userEvent.click(await screen.findByRole('option', { name: 'Categoría' }))
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '35' } })
  }

  it('alta actual entrega al consumidor exactamente el ID devuelto antes de cerrar', async () => {
    inv.productWizardApi.createProductWithInventory.mockResolvedValueOnce({ data: { data: { productId: 'producto-devuelto' } } })
    const vista = montar('create')
    await llenarAlta()
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    await waitFor(() => expect(vista.onOpenChange).toHaveBeenCalledWith(false))
    expect(vista.onSuccess).toHaveBeenCalledExactlyOnceWith('producto-devuelto')
    expect(vista.onSuccess.mock.invocationCallOrder[0]).toBeLessThan(vista.onOpenChange.mock.invocationCallOrder[0])
  })

  it('alta A termina después de reabrir B: no notifica al consumidor ni borra B', async () => {
    const pendiente = diferida()
    inv.productWizardApi.createProductWithInventory.mockReturnValueOnce(pendiente.promise)
    const vista = montar('create')
    await llenarAlta('Alta A')
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    await waitFor(() => expect(inv.productWizardApi.createProductWithInventory).toHaveBeenCalledTimes(1))
    vista.abrir(false)
    const consumidorB = vi.fn()
    vista.abrir(true, 'b', 'create', consumidorB)
    await llenarAlta('Alta B')
    vista.onOpenChange.mockClear()
    await act(async () => { pendiente.resolve({ data: { data: { productId: 'producto-A' } } }); await pendiente.promise })
    expect(vista.onSuccess).not.toHaveBeenCalled()
    expect(consumidorB).not.toHaveBeenCalled()
    expect(vista.onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('Alta B')).toBeInTheDocument()
  })

  it('crear familia cierra sin entregar groupId como si fuera un productId', async () => {
    plan.hasAccess = true
    // Premium según el SERVIDOR: la receta la decide su respuesta (na1d52b5, Codex r4 #6), no el cálculo del panel.
    inv.productWizardApi.shouldUseInventory.mockResolvedValue({ data: { data: { hasInventoryFeature: true } } })
    const vista = montar('create')
    await llenarAlta('Familia')
    await userEvent.click(document.querySelector<HTMLButtonElement>('[data-tour="product-wizard-add-variants"]')!)
    await userEvent.click(await screen.findByRole('checkbox', { name: /alta\.casilla/ }))
    fireEvent.change(screen.getByLabelText('opciones.nombre'), { target: { value: 'Talla' } })
    fireEvent.change(screen.getByLabelText('opciones.valores'), { target: { value: 'S, M,' } })
    fireEvent.change(screen.getByLabelText('tabla.precioTodas'), { target: { value: '35' } })
    fireEvent.click(screen.getByRole('button', { name: 'tabla.aplicarTodas' }))
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    await waitFor(() => expect(vista.onOpenChange).toHaveBeenCalledWith(false))
    expect(grupos.createProductGroup).toHaveBeenCalledTimes(1)
    expect(inv.productWizardApi.createProductWithInventory).not.toHaveBeenCalled()
    expect(vista.onSuccess).not.toHaveBeenCalled()
  })

  function montarRecetas() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    const onClose = vi.fn()
    const ui = (open: boolean) => (
      <QueryClientProvider client={qc}>
        <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <CreateRecipeWizard open={open} onClose={onClose} />
        </MemoryRouter>
      </QueryClientProvider>
    )
    const { rerender } = render(ui(true))
    return { invalidate, abrir: (open: boolean) => rerender(ui(open)), cambiarSucursal: (venueId: string) => { contexto.venueId = venueId; rerender(ui(true)) } }
  }

  async function crearDesdeRecetas() {
    await userEvent.click(await screen.findByPlaceholderText('recipeWizard.step1.searchPlaceholder'))
    await userEvent.click(await screen.findByRole('button', { name: 'recipeWizard.step1.createProduct' }))
    await llenarAlta('Producto de recetas')
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
  }

  it.each([
    [[], false],
    [['menu:create'], true],
    [['inventory:update'], true],
  ])('Recetas con %j: ofrece «Crear … como nuevo producto»: %s (hz:nube0000:na678329)', async (con, sale) => {
    permisos.con = con
    montarRecetas()
    fireEvent.change(await screen.findByPlaceholderText('recipeWizard.step1.searchPlaceholder'), { target: { value: 'Café' } })
    await waitFor(() => expect(screen.getByPlaceholderText('recipeWizard.step1.searchPlaceholder')).toHaveAttribute('aria-expanded', 'true'))
    expect(screen.queryByRole('button', { name: 'recipeWizard.step1.createProduct' }) !== null).toBe(sale)
    permisos.con = ['menu:create', 'inventory:update']
  })

  it('Recetas real recibe el ID devuelto, selecciona el producto y refresca products-without-recipes', async () => {
    const nuevo = { ...producto('producto-receta'), name: 'Producto seleccionado', category: { id: 'c1', name: 'Categoría' } }
    http.get.mockImplementation(async (url: string) => ({ data: { data: url.endsWith('/producto-receta') ? nuevo : [] } }))
    inv.productWizardApi.createProductWithInventory.mockResolvedValueOnce({ data: { data: { productId: 'producto-receta' } } })
    const vista = montarRecetas()
    await crearDesdeRecetas()
    expect(await screen.findByText('Producto seleccionado')).toBeInTheDocument()
    expect(http.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/products/producto-receta', { params: { includeRecipe: true } })
    expect(screen.getByRole('button', { name: 'next' })).toBeEnabled()
    expect(vista.invalidate).toHaveBeenCalledWith({ queryKey: ['products-without-recipes', 'v1'] })
    await waitFor(() => expect(http.get.mock.calls.filter(([url]) => url === '/api/v1/dashboard/venues/v1/products').length).toBeGreaterThan(1))
  })

  it('Recetas reabierta no selecciona el producto del GET de la apertura anterior', async () => {
    const detalle = diferida()
    http.get.mockImplementation((url: string) => url.endsWith('/producto-receta') ? detalle.promise : Promise.resolve({ data: { data: [] } }))
    inv.productWizardApi.createProductWithInventory.mockResolvedValueOnce({ data: { data: { productId: 'producto-receta' } } })
    const vista = montarRecetas()
    await crearDesdeRecetas()
    await waitFor(() => expect(http.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/products/producto-receta', { params: { includeRecipe: true } }))
    vista.abrir(false)
    vista.abrir(true)
    await act(async () => {
      detalle.resolve({ data: { data: { ...producto('producto-receta'), name: 'Producto de otra apertura', category: { id: 'c1', name: 'Categoría' } } } })
      await detalle.promise
    })
    expect(screen.queryByText('Producto de otra apertura')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'next' })).toBeDisabled()
    expect(vista.invalidate).toHaveBeenCalledWith({ queryKey: ['products-without-recipes', 'v1'] })
  })

  function prepararDetallesPendientes() {
    const detalleA = diferida()
    const detalleB = diferida()
    const conCategoria = (id: string, name: string) => ({ ...producto(id), name, active: true, category: { id: 'c1', name: 'Categoría' } })
    const manualB = conCategoria('manual-B', 'Producto B')
    const altaA = conCategoria('alta-A', 'Alta A tardía')
    const altaB = conCategoria('alta-B', 'Alta B vigente')
    http.get.mockImplementation((url: string) => {
      if (url.endsWith('/alta-A')) return detalleA.promise
      if (url.endsWith('/alta-B')) return detalleB.promise
      return Promise.resolve({ data: { data: [manualB] } })
    })
    inv.productWizardApi.createProductWithInventory
      .mockResolvedValueOnce({ data: { data: { productId: 'alta-A' } } })
      .mockResolvedValueOnce({ data: { data: { productId: 'alta-B' } } })
    const resolver = async (detalle: ReturnType<typeof diferida>, producto: typeof altaA) => {
      await act(async () => { detalle.resolve({ data: { data: producto } }); await detalle.promise })
    }
    return { detalleA, detalleB, altaA, altaB, resolver }
  }

  async function seleccionarB() {
    await userEvent.click(await screen.findByPlaceholderText('recipeWizard.step1.searchPlaceholder'))
    await userEvent.click(await screen.findByRole('option', { name: /Producto B/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'next' })).toBeEnabled())
  }

  async function altaConDetallePendiente(id = 'alta-A') {
    await crearDesdeRecetas()
    await waitFor(() => expect(http.get).toHaveBeenCalledWith(`/api/v1/dashboard/venues/v1/products/${id}`, { params: { includeRecipe: true } }))
    await waitFor(() => expect(screen.queryByPlaceholderText('wizard.step1.namePlaceholder')).not.toBeInTheDocument())
  }

  it('selección posterior B conserva el destino al avanzar a ingredientes y guardar aunque llegue detalle A', async () => {
    const carrera = prepararDetallesPendientes()
    inv.rawMaterialsApi.getAll.mockResolvedValue({ data: { data: [{ id: 'insumo-1', venueId: 'v1', name: 'Insumo de B', sku: 'INS-1',
      category: 'OTHER', currentStock: 10, unit: 'UNIT', minimumStock: 0, reorderPoint: 0, costPerUnit: 2,
      avgCostPerUnit: 2, perishable: false, notifyOnLowStock: false, active: true, createdAt: '2026-10-22', updatedAt: '2026-10-22' }] } })
    inv.recipesApi.create.mockResolvedValue({ data: {} })
    montarRecetas()
    await altaConDetallePendiente()
    await seleccionarB()
    await userEvent.click(screen.getByRole('button', { name: 'next' }))
    expect(await screen.findByRole('heading', { name: 'Producto B' })).toBeInTheDocument()
    await carrera.resolver(carrera.detalleA, carrera.altaA)
    expect(screen.getByRole('heading', { name: 'Producto B' })).toBeInTheDocument()
    await userEvent.click(screen.getByPlaceholderText('recipeWizard.step2.searchIngredientPlaceholder'))
    await userEvent.click(await screen.findByRole('option', { name: /Insumo de B/ }))
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '2' } })
    await userEvent.click(screen.getByRole('button', { name: 'recipeWizard.step2.addToRecipe' }))
    await userEvent.click(screen.getByRole('button', { name: 'next' }))
    await userEvent.click(screen.getByRole('button', { name: 'recipeWizard.createRecipe' }))
    await waitFor(() => expect(inv.recipesApi.create).toHaveBeenCalledExactlyOnceWith('v1', 'manual-B', expect.objectContaining({
      portionYield: 1, lines: [expect.objectContaining({ rawMaterialId: 'insumo-1', quantity: 2, unit: 'UNIT' })],
    })))
  })

  it('quitar B después de crear A conserva la selección vacía cuando llega detalle A', async () => {
    const carrera = prepararDetallesPendientes()
    montarRecetas()
    await seleccionarB()
    await altaConDetallePendiente()
    const tarjeta = screen.getByText('Producto B').parentElement!.parentElement!
    await userEvent.click(within(tarjeta).getByRole('button'))
    await carrera.resolver(carrera.detalleA, carrera.altaA)
    expect(screen.queryByText('Alta A tardía')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'next' })).toBeDisabled()
  })

  it.each(['éxito', 'error'])('una búsqueda posterior conserva su texto y selección vacía al recibir %s del detalle A', async resultado => {
    const carrera = prepararDetallesPendientes()
    const vista = montarRecetas()
    await altaConDetallePendiente()
    fireEvent.change(screen.getByPlaceholderText('recipeWizard.step1.searchPlaceholder'), { target: { value: 'Otro producto' } })
    if (resultado === 'éxito') await carrera.resolver(carrera.detalleA, carrera.altaA)
    else await act(async () => { carrera.detalleA.reject(new Error('Detalle no disponible')); await carrera.detalleA.promise.catch(() => undefined) })
    expect(screen.getByPlaceholderText('recipeWizard.step1.searchPlaceholder')).toHaveValue('Otro producto')
    expect(screen.queryByText('Alta A tardía')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'next' })).toBeDisabled()
    expect(vista.invalidate).toHaveBeenCalledWith({ queryKey: ['products-without-recipes', 'v1'] })
  })

  it('abrir y cancelar una segunda alta invalida el detalle pendiente de la primera', async () => {
    const carrera = prepararDetallesPendientes()
    montarRecetas()
    await altaConDetallePendiente()
    await userEvent.click(screen.getByPlaceholderText('recipeWizard.step1.searchPlaceholder'))
    await userEvent.click(await screen.findByRole('button', { name: 'recipeWizard.step1.createProduct' }))
    await userEvent.click(await screen.findByRole('button', { name: 'cancel' }))
    await carrera.resolver(carrera.detalleA, carrera.altaA)
    expect(screen.queryByText('Alta A tardía')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'next' })).toBeDisabled()
  })

  it.each(['A primero', 'B primero'])('dos altas reales, detalles fuera de orden (%s): sólo la segunda puede seleccionar', async orden => {
    const carrera = prepararDetallesPendientes()
    montarRecetas()
    await altaConDetallePendiente()
    await altaConDetallePendiente('alta-B')
    if (orden === 'A primero') {
      await carrera.resolver(carrera.detalleA, carrera.altaA)
      expect(screen.queryByText('Alta A tardía')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'next' })).toBeDisabled()
      await carrera.resolver(carrera.detalleB, carrera.altaB)
    } else {
      await carrera.resolver(carrera.detalleB, carrera.altaB)
      await carrera.resolver(carrera.detalleA, carrera.altaA)
    }
    expect(screen.getByText('Alta B vigente')).toBeInTheDocument()
    expect(screen.queryByText('Alta A tardía')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'next' })).toBeEnabled()
  })

  it('cambiar sucursal no selecciona detalle viejo y sólo invalida el catálogo original', async () => {
    const carrera = prepararDetallesPendientes()
    const vista = montarRecetas()
    await altaConDetallePendiente()
    vista.cambiarSucursal('v2')
    vista.invalidate.mockClear()
    await carrera.resolver(carrera.detalleA, carrera.altaA)
    expect(screen.queryByText('Alta A tardía')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'next' })).toBeDisabled()
    expect(vista.invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['products-without-recipes', 'v1'] })
  })

  it.each([false, true])('edición actual con inventario=%s conserva su callback con el ID editado', async inventario => {
    if (inventario)
      inv.productWizardApi.getWizardProgress.mockResolvedValue({
        data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 5, minimumStock: 3, reservedStock: 0, costPerUnit: 2 } } },
      })
    const vista = montar()
    await screen.findByDisplayValue('Producto a')
    await guardar()
    await waitFor(() => expect(vista.onOpenChange).toHaveBeenCalledWith(false))
    expect(vista.onSuccess).toHaveBeenCalledExactlyOnceWith('a')
  })

  it.each([
    [false, 'éxito'],
    [false, 'error'],
    [true, 'éxito'],
    [true, 'error'],
  ])('edición con inventario=%s: %s tardío de A no afecta B', async (inventario, resultado) => {
    if (inventario)
      inv.productWizardApi.getWizardProgress.mockResolvedValue({
        data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 5, minimumStock: 3, reservedStock: 0, costPerUnit: 2 } } },
      })
    const pendiente = diferida()
    http.put.mockReturnValueOnce(pendiente.promise)
    const vista = montar()
    await screen.findByDisplayValue('Producto a')
    await guardar()
    await waitFor(() => expect(http.put).toHaveBeenCalledTimes(1))
    vista.abrir(false)
    vista.abrir(true, 'b')
    await escribirB()
    vista.onOpenChange.mockClear()
    toastMock.mockClear()
    await act(async () => {
      if (resultado === 'éxito') pendiente.resolve({ data: {} })
      else pendiente.reject(bloqueoA)
      await pendiente.promise.catch(() => undefined)
    })
    expect(screen.getByDisplayValue('B sin perder')).toBeInTheDocument()
    expect(vista.onOpenChange).not.toHaveBeenCalled()
    expect(vista.onSuccess).not.toHaveBeenCalled()
    expect(screen.queryByText('Bloqueo de A')).not.toBeInTheDocument()
    expect(toastMock).toHaveBeenCalledTimes(1) // cómo acabó A se dice, sin tocar B
    expect(http.put).toHaveBeenCalledTimes(1)
  })

  it.each(['guardar', 'descartar'])('foto A confirmada → %s → abrir B sin foto no hereda la URL de A', async salida => {
    const vista = montar('create')
    fireEvent.change(await screen.findByPlaceholderText('wizard.step1.namePlaceholder'), { target: { value: 'Producto A' } })
    await userEvent.click(screen.getByPlaceholderText('wizard.step1.categoryPlaceholder'))
    await userEvent.click(await screen.findByRole('option', { name: 'Categoría' }))
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '25' } })
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      if (this.type === 'file') {
        Object.defineProperty(this, 'files', { value: [new File(['a'], 'a.jpg', { type: 'image/jpeg' })] })
        this.dispatchEvent(new Event('change'))
      }
    })
    await userEvent.click(screen.getByText('wizard.step1.browseFile'))
    await userEvent.click(await screen.findByRole('button', { name: 'wizard.step1.confirm' }))
    expect(await screen.findByRole('img', { name: 'wizard.step1.imageUrl' })).toHaveAttribute('src', 'https://storage/foto-A.jpg')
    if (salida === 'guardar') {
      await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
      await waitFor(() => expect(inv.productWizardApi.createProductWithInventory).toHaveBeenCalledTimes(1))
      expect(inv.productWizardApi.createProductWithInventory.mock.calls[0][1].product.imageUrl).toBe('https://storage/foto-A.jpg')
      await waitFor(() => expect(vista.onOpenChange).toHaveBeenCalledWith(false))
    } else {
      await userEvent.click(screen.getByRole('button', { name: 'cancel' }))
    }
    vista.abrir(false)
    vista.abrir(true)
    fireEvent.change(await screen.findByPlaceholderText('wizard.step1.namePlaceholder'), { target: { value: 'Producto B' } })
    await userEvent.click(screen.getByPlaceholderText('wizard.step1.categoryPlaceholder'))
    await userEvent.click(await screen.findByRole('option', { name: 'Categoría' }))
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '35' } })
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    await waitFor(() => expect(inv.productWizardApi.createProductWithInventory).toHaveBeenCalledTimes(salida === 'guardar' ? 2 : 1))
    expect(inv.productWizardApi.createProductWithInventory.mock.calls[inv.productWizardApi.createProductWithInventory.mock.calls.length - 1]?.[1].product).not.toHaveProperty('imageUrl')
    expect(deleteObject).not.toHaveBeenCalled()
  })

  const conExistencias = () =>
    inv.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 5, minimumStock: 3, reservedStock: 0, costPerUnit: 2 } } },
    })
  const cerrarBtn = () => screen.getByRole('button', { name: /^(Cerrar|common:close)$/ })

  // hz:2cf27d4c:D3: el guardado es uno solo y la ventana espera su respuesta; antes se podía cerrar a la mitad y quedaba el producto sin su inventario.
  it.each([
    ['sólo el producto', false],
    ['con existencias', true],
  ])('🔴 mientras guarda (%s) no se cierra ni se edita; si falla, lo escrito sigue ahí', async (_caso, conInventario) => {
    conExistencias()
    const pendiente = diferida()
    const envio = conInventario ? inv.productWizardApi.editProduct : http.put
    envio.mockReturnValueOnce(pendiente.promise)
    const vista = montar()
    fireEvent.change(await screen.findByDisplayValue('Producto a'), { target: { value: 'A corregido' } })
    if (conInventario) fireEvent.change(await screen.findByDisplayValue('5'), { target: { value: '33' } })
    await guardar()
    await waitFor(() => expect(envio).toHaveBeenCalledTimes(1))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(cerrarBtn()).catch(() => undefined)
    expect(screen.getByRole('button', { name: 'cancel' })).toBeDisabled()
    expect(screen.getByDisplayValue('A corregido')).toBeDisabled()
    expect(vista.onOpenChange).not.toHaveBeenCalled()
    await act(async () => { pendiente.reject({ response: { status: 400, data: { message: 'No se pudo' } } }); await pendiente.promise.catch(() => undefined) })
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ description: 'No se pudo', variant: 'destructive' }))
    await waitFor(() => expect(screen.getByDisplayValue('A corregido')).toBeEnabled())
    // Como no se guardó, cerrar pregunta antes de tirarlo (hz:e8fc64b1:D6).
    await userEvent.click(cerrarBtn())
    expect(vista.onOpenChange).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByRole('button', { name: 'wizard.discard.confirm' }))
    expect(vista.onOpenChange).toHaveBeenCalledWith(false)
  })

  it('🔴 sin internet no manda nada, lo dice y conserva lo escrito', async () => {
    conExistencias()
    const vista = montar()
    fireEvent.change(await screen.findByDisplayValue('Producto a'), { target: { value: 'A corregido' } })
    fireEvent.change(await screen.findByDisplayValue('5'), { target: { value: '33' } })
    const red = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await guardar()
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'wizard.offline.title', variant: 'destructive' }))
    expect(inv.productWizardApi.editProduct).not.toHaveBeenCalled()
    expect(vista.onOpenChange).not.toHaveBeenCalled()
    red.mockReturnValue(true)
    await guardar()
    await waitFor(() => expect(inv.productWizardApi.editProduct).toHaveBeenCalledTimes(1))
    expect(inv.productWizardApi.editProduct.mock.calls[0][2]).toMatchObject({ product: { name: 'A corregido' }, inventory: { initialStock: 33 } })
  })

  it.each([
    ['no llegó', { response: { status: 424, data: { code: 'GUARDADO_NO_LLEGO', message: 'No se guardó' } } }, false],
    ['no se sabe', { response: { status: 503, data: { code: 'GUARDADO_SIN_SABER', message: 'No sabemos' } } }, true],
    ['contestó un intermediario, no el SERVIDOR (Codex un envío r2 #3)', { response: { status: 504, data: '<html>Gateway Timeout</html>' } }, true],
    ['contestó un intermediario, con su propio mensaje (Codex un envío r3 #2)', { response: { status: 504, data: { message: 'Gateway Timeout' } } }, true],
    ['el SERVIDOR no pudo ver la sesión: no llegó a guardar (Codex dirección r2 #3)', { response: { status: 503, data: { error: 'ServiceUnavailable', message: 'No se guardó' }, headers: { 'x-envio-unico': '1' } } }, false],
    ['el SERVIDOR contestó que no pudo', { response: { status: 500, data: { message: 'No se guardó' }, headers: { 'x-envio-unico': '1' } } }, false],
    ['se perdió la respuesta', new Error('Network Error'), true],
  ])('🔴 respuesta perdida, %s: sólo se queda abierta si es seguro reintentar', async (_caso, error, seCierra) => {
    conExistencias()
    inv.productWizardApi.editProduct.mockRejectedValueOnce(error)
    const vista = montar()
    await screen.findByDisplayValue('Producto a')
    fireEvent.change(await screen.findByDisplayValue('5'), { target: { value: '33' } })
    const lecturas = inv.productWizardApi.getWizardProgress.mock.calls.length
    await guardar()
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1))
    if (seCierra) {
      expect(toastMock.mock.calls[0][0]).toMatchObject({ title: 'wizard.saveUnknown.title', variant: 'destructive' })
      expect(vista.onOpenChange).toHaveBeenCalledWith(false)
      await waitFor(() => expect(inv.productWizardApi.getWizardProgress.mock.calls.length).toBeGreaterThan(lecturas)) // al reabrir se ve cómo quedó
    } else {
      expect(toastMock.mock.calls[0][0]).toMatchObject({ description: 'No se guardó', variant: 'destructive' })
      expect(vista.onOpenChange).not.toHaveBeenCalled()
      expect(screen.getByDisplayValue('33')).toBeEnabled()
    }
  })

  // Estas lecturas llenan el formulario una sola vez al abrir: con la copia de antes del guardado, volver a guardar sin tocar nada
  // devolvía el mínimo, las existencias y el precio a como estaban.
  it('reabrir sin recargar muestra lo recién guardado por cantidad, no la copia de antes', async () => {
    inv.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 5, minimumStock: 3, reservedStock: 0, costPerUnit: 2 } } },
    })
    const vista = montar()
    await screen.findByDisplayValue('Producto a')
    await screen.findByDisplayValue('5')
    inv.productWizardApi.getWizardProgress.mockResolvedValue({
      data: { data: { inventoryMethod: 'QUANTITY', details: { currentStock: 9, minimumStock: 7, reservedStock: 0, costPerUnit: 2 } } },
    })
    http.get.mockImplementation(async () => ({ data: { data: { ...producto('a'), name: 'Nombre nuevo' } } }))
    await guardar()
    await waitFor(() => expect(vista.onOpenChange).toHaveBeenCalledWith(false))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    vista.abrir(false)
    vista.abrir(true, 'a')
    await screen.findByDisplayValue('Nombre nuevo')
    await screen.findByDisplayValue('9')
    expect(screen.getByLabelText(/^wizard\.step3\.reorderPoint/)).toHaveValue(7)
  })

  it('reabrir sin recargar muestra la receta recién guardada, no la copia de antes', async () => {
    const receta = (nombre: string, id: string) => ({
      data: { data: { portionYield: 1, lines: [{ rawMaterialId: id, rawMaterial: { name: nombre }, quantity: '1', unit: 'KILOGRAM', isOptional: false }] } },
    })
    plan.hasAccess = true
    // Premium según el SERVIDOR: la receta la decide su respuesta (na1d52b5, Codex r4 #6), no el cálculo del panel.
    inv.productWizardApi.shouldUseInventory.mockResolvedValue({ data: { data: { hasInventoryFeature: true } } })
    inv.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    inv.recipesApi.get.mockResolvedValue(receta('Insumo viejo', 'rm1'))
    inv.recipesApi.update.mockResolvedValue({})
    inv.rawMaterialsApi.getAll.mockResolvedValue({ data: { data: [] } })
    const vista = montar()
    await screen.findByDisplayValue('Producto a')
    await screen.findAllByText('Insumo viejo', { selector: 'p' })
    inv.recipesApi.get.mockResolvedValue(receta('Insumo nuevo', 'rm2'))
    await guardar()
    await waitFor(() => expect(vista.onOpenChange).toHaveBeenCalledWith(false))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    vista.abrir(false)
    vista.abrir(true, 'a')
    await screen.findAllByText('Insumo nuevo', { selector: 'p' })
    expect(screen.queryByText('Insumo viejo')).not.toBeInTheDocument()
  })

  it('🔴 mientras llega la receta no se escribe en ella: al llegar borraría lo escrito (Codex un envío r1 #4)', async () => {
    plan.hasAccess = true
    inv.productWizardApi.shouldUseInventory.mockResolvedValue({ data: { data: { hasInventoryFeature: true } } })
    inv.productWizardApi.getWizardProgress.mockResolvedValue({ data: { data: { inventoryMethod: 'RECIPE', details: {} } } })
    inv.rawMaterialsApi.getAll.mockResolvedValue({ data: { data: [] } })
    const lectura = diferida()
    inv.recipesApi.get.mockReturnValue(lectura.promise)
    montar()
    const porciones = await screen.findByLabelText(/^recipes\.fields\.portionYield/)
    await userEvent.click(screen.getByRole('button', { name: /advancedOptions|Opciones avanzadas/ }))
    const campos = [porciones, ...['prepTime', 'cookTime', 'notes'].map(c => screen.getByLabelText(`recipes.fields.${c}`))]
    campos.forEach(c => expect(c).toBeDisabled())
    await act(async () => { lectura.resolve({ data: { data: { id: 'r', portionYield: 6, notes: 'Batir', lines: [] } } }); await lectura.promise })
    await waitFor(() => campos.forEach(c => expect(c).toBeEnabled()))
    expect(porciones).toHaveValue(6)
    expect(screen.getByLabelText('recipes.fields.notes')).toHaveValue('Batir')
  })

  // Un alta sí se puede cerrar mientras se guarda: sigue hasta el final y avisa.
  it('cerrar un alta que se está guardando no pregunta si descartar', async () => {
    const guardado = diferida()
    inv.productWizardApi.createProductWithInventory.mockReturnValueOnce(guardado.promise)
    const vista = montar('create')
    await llenarAlta()
    await userEvent.click(screen.getByRole('button', { name: 'wizard.finish' }))
    await waitFor(() => expect(inv.productWizardApi.createProductWithInventory).toHaveBeenCalledTimes(1))
    await userEvent.click(cerrarBtn())
    expect(vista.onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.queryByText('wizard.discard.title')).not.toBeInTheDocument()
    await act(async () => { guardado.resolve({ data: { data: { productId: 'nuevo-B' } } }); await guardado.promise })
  })
})
