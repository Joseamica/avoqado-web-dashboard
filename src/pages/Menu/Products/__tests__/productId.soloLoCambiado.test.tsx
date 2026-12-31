/**
 * Ficha del producto (hz:2cf27d4c:D3): «Guardar» manda sólo lo que esa persona cambió. Antes mandaba la ficha completa y regresaba el
 * precio que otra persona acababa de cambiar; y cada recarga borraba lo que se estaba escribiendo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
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
const giro = vi.hoisted(() => ({ type: 'RESTAURANT' }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-tienda', venue: { id: 'v1', organizationId: 'o1', type: giro.type } }),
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
    t: (k: string, o?: Record<string, unknown>) => (o?.valor !== undefined ? `${k}:${o.valor}` : k),
    i18n: { language: 'es-MX' },
  }),
}))

import ProductId from '../productId'

const producto = (over = {}) => ({
  id: 'p1',
  venueId: 'v1',
  name: 'Café en grano',
  sku: 'CAFE-001',
  gtin: '',
  description: '',
  price: 250,
  cost: 40,
  type: 'REGULAR',
  imageUrl: null,
  categoryId: 'c1',
  category: { id: 'c1', name: 'Café' },
  modifierGroups: [{ groupId: 'g1', group: { id: 'g1', name: 'Molido' } }],
  trackInventory: true,
  inventoryMethod: 'QUANTITY',
  unit: 'UNIT',
  soldByWeight: false,
  inventory: { currentStock: 10, minimumStock: 2 },
  allergens: ['leche'],
  tags: [],
  ivaTratamiento: 'IVA_16',
  ...over,
})

function IrAlSegundo() {
  const ir = useNavigate()
  return (
    <>
      <button onClick={() => ir('/menumaker/products/p2')}>segundo</button>
      <button onClick={() => ir('/menumaker/products/p1#details')}>datos</button>
    </>
  )
}

function renderFicha(ruta = '/menumaker/products/p1') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[ruta]}>
        <IrAlSegundo />
        <Routes>
          <Route path="/menumaker/products/:productId" element={<ProductId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

const guardarBtn = () => screen.getByRole('button', { name: 'modifiers.forms.save' })
const guardar = async (veces = 1) => {
  await waitFor(() => expect(guardarBtn()).toBeEnabled())
  await userEvent.click(guardarBtn())
  await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(veces))
  return svc.updateProduct.mock.calls[veces - 1][2]
}
const escribir = async (campo: HTMLElement, texto: string) => {
  await userEvent.clear(campo)
  await userEvent.type(campo, texto)
}
const releer = (qc: QueryClient, over: object) => {
  svc.getProduct.mockResolvedValue(producto(over))
  return act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
}
const interruptor = (cual: string) => screen.findByRole('switch', { name: cual })

beforeEach(() => {
  svc.getMenuCategories.mockResolvedValue([
    { id: 'c1', name: 'Café' },
    { id: 'c2', name: 'Té' },
  ])
  svc.getModifierGroups.mockResolvedValue([{ id: 'g1', name: 'Molido' }])
  svc.getIvaPorProducto.mockResolvedValue({ encendido: true, contabilidad: false, bloqueos: [], avisos: [], facturasSinSello: [] })
  svc.getProductBrands.mockResolvedValue([])
  svc.getProduct.mockResolvedValue(producto())
  svc.updateProduct.mockResolvedValue({})
})

describe('la ficha guarda sólo lo que cambió esa persona (hz:2cf27d4c:D3)', () => {
  it('🔴 quitar un alérgeno no manda el precio, el nombre ni nada más: el que otro acaba de cambiar se queda', async () => {
    renderFicha()
    await userEvent.click(await screen.findByRole('button', { name: 'products.listas.quitar:leche' }))
    expect(await guardar()).toEqual({ allergens: [] })
  })

  it('🔴 al abrir, la ficha aparece ya llena: nunca vacía ni con «Guardar» prendido (hz:8095744c:D13)', async () => {
    const vistas = new Set<string>()
    const mira = new MutationObserver(() => {
      const boton = screen.queryByRole<HTMLButtonElement>('button', { name: 'modifiers.forms.save' })
      const nombre = screen.queryByPlaceholderText<HTMLInputElement>('products.create.namePlaceholder')
      if (boton && nombre) vistas.add(`${nombre.value ? 'llena' : 'vacía'} · ${boton.disabled ? 'apagado' : 'prendido'}`)
    })
    mira.observe(document.body, { subtree: true, childList: true, attributes: true })
    renderFicha()
    await waitFor(() => expect(screen.getByPlaceholderText('products.create.namePlaceholder')).toHaveValue('Café en grano'))
    await act(() => new Promise(r => setTimeout(r, 30)))
    mira.disconnect()
    expect([...vistas]).toEqual(['llena · apagado'])
  })

  it('cambiar sólo el precio manda el precio (y con qué forma de venta lo vio), y el mismo precio escrito de otra forma no es un cambio', async () => {
    renderFicha()
    const precio = await screen.findByDisplayValue('250')
    await escribir(precio, '250.00')
    expect(guardarBtn()).toBeDisabled()
    await escribir(precio, '275.5')
    expect(await guardar()).toEqual({ price: 275.5, expectedSoldByWeight: false })
  })

  it('🔴 si la ficha se relee mientras escriben, lo escrito se queda, lo demás se pone al día y no se manda', async () => {
    const qc = renderFicha()
    await escribir(await screen.findByDisplayValue('Café en grano'), 'Café molido')
    await releer(qc, { price: 300, sku: 'CAFE-002' })
    expect(await screen.findByDisplayValue('300')).toBeInTheDocument()
    expect(screen.getByDisplayValue('CAFE-002')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Café molido')).toBeInTheDocument()
    expect(await guardar()).toEqual({ name: 'Café molido' })
  })

  it('si otro le puso una categoría recién creada, que este panel todavía no tiene en su lista, guardar lo demás no se la quita', async () => {
    const qc = renderFicha()
    await screen.findByDisplayValue('250')
    await releer(qc, { categoryId: 'c9', category: { id: 'c9', name: 'Nueva' } })
    await new Promise(r => setTimeout(r, 30))
    expect(guardarBtn()).toBeDisabled()
    await escribir(screen.getByDisplayValue('250'), '260')
    expect(await guardar()).toEqual({ price: 260, expectedSoldByWeight: false })
  })

  it('🔴 corregir un precio recién guardado antes de que llegue la recarga vuelve a prender «Guardar»', async () => {
    renderFicha()
    const precio = await screen.findByDisplayValue('250')
    svc.getProduct.mockReturnValue(new Promise(() => undefined)) // la recarga no llega
    await escribir(precio, '2500')
    expect((await guardar(1)).price).toBe(2500)
    await waitFor(() => expect(guardarBtn()).toBeDisabled())
    await escribir(precio, '250')
    expect(await guardar(2)).toEqual({ price: 250, expectedSoldByWeight: false })
  })

  it('lo que se escribe mientras dice «Guardando…» sigue pendiente, y lo que otro cambió en medio no se deshace', async () => {
    const qc = renderFicha()
    let contesta: (v: unknown) => void = () => undefined
    svc.updateProduct.mockReturnValueOnce(new Promise(r => (contesta = r)))
    await escribir(await screen.findByDisplayValue('250'), '260')
    await guardar(1)
    await escribir(screen.getByDisplayValue('CAFE-001'), 'CAFE-9')
    await releer(qc, { name: 'Nombre de otro' }) // lectura de antes de que entrara el guardado
    await act(async () => contesta({}))
    await waitFor(() => expect(svc.getProduct).toHaveBeenCalledTimes(3))
    expect(screen.getByDisplayValue('Nombre de otro')).toBeInTheDocument()
    expect(await guardar(2)).toEqual({ sku: 'CAFE-9' })
  })

  it('🔴 corregir el precio mientras dice «Guardando…» no se pierde si llega una lectura con el que se está guardando (Codex plan r1 #1)', async () => {
    const qc = renderFicha()
    let contesta: (v: unknown) => void = () => undefined
    svc.updateProduct.mockReturnValueOnce(new Promise(r => (contesta = r)))
    const precio = await screen.findByDisplayValue('250')
    await escribir(precio, '2500')
    await guardar(1)
    await escribir(precio, '250') // se arrepiente: es justo el de antes
    await releer(qc, { price: 2500 }) // el SERVIDOR ya lo guardó y su respuesta todavía no llega
    expect(precio).toHaveValue('250')
    await act(async () => contesta({}))
    expect(precio).toHaveValue('250')
    expect(await guardar(2)).toMatchObject({ price: 250 })
  })

  it('🔴 si no se supo en qué quedó, la corrección sí se manda; y tras releer deja de contar como cambio (Codex plan r1 #3)', async () => {
    renderFicha()
    const sinSaber = Object.assign(new Error('x'), { response: { status: 503, data: { code: 'GUARDADO_SIN_SABER' } } })
    svc.updateProduct.mockRejectedValueOnce(sinSaber)
    svc.getProduct.mockResolvedValue(producto({ price: 2500 })) // sí había entrado
    const precio = await screen.findByDisplayValue('250')
    await escribir(precio, '2500')
    await guardar(1)
    await waitFor(() => expect(svc.getProduct).toHaveBeenCalledTimes(2)) // se vuelve a leer sola
    await waitFor(() => expect(guardarBtn()).toBeDisabled()) // ya se sabe que entró: no hay nada pendiente
    await escribir(precio, '250')
    expect(await guardar(2)).toMatchObject({ price: 250 })
  })

  it('🔴 lo que quedó en duda sigue en duda aunque el siguiente intento se rechace claro (Codex r1 #5)', async () => {
    renderFicha()
    const precio = await screen.findByDisplayValue('250')
    svc.getProduct.mockReturnValue(new Promise(() => undefined)) // la relectura no llega
    svc.updateProduct
      .mockRejectedValueOnce(new Error('sin respuesta')) // el 2,500 sí había entrado
      .mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 400, data: { message: 'No' } } }))
    await escribir(precio, '2500')
    await guardar(1)
    await escribir(precio, '250')
    await escribir(screen.getByDisplayValue('CAFE-001'), 'CAFE 9')
    await guardar(2)
    await escribir(await screen.findByDisplayValue('CAFE 9'), 'CAFE-9')
    expect(await guardar(3)).toEqual({ price: 250, sku: 'CAFE-9', expectedSoldByWeight: false })
  })

  it('un rechazo claro no deja nada en duda: regresar al precio de antes apaga «Guardar»', async () => {
    renderFicha()
    svc.updateProduct.mockRejectedValueOnce(Object.assign(new Error('x'), { response: { status: 400, data: { message: 'No' } } }))
    const precio = await screen.findByDisplayValue('250')
    await escribir(precio, '260')
    await guardar(1)
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    await escribir(precio, '250')
    expect(guardarBtn()).toBeDisabled()
  })

  it('una lectura que no cambió el precio no toca el «250.00» que se está escribiendo', async () => {
    const qc = renderFicha()
    const precio = (await screen.findByDisplayValue('250')) as HTMLInputElement
    await escribir(precio, '250.00')
    await releer(qc, { sku: 'CAFE-002' })
    expect(await screen.findByDisplayValue('CAFE-002')).toBeInTheDocument()
    expect(precio.value).toBe('250.00')
  })

  it('si el guardado falla, lo cambiado sigue pendiente y se vuelve a mandar igual', async () => {
    renderFicha()
    svc.updateProduct.mockRejectedValueOnce(new Error('sin red'))
    await escribir(await screen.findByDisplayValue('250'), '260')
    await guardar(1)
    expect(await guardar(2)).toEqual({ price: 260, expectedSoldByWeight: false })
  })

  it('🔴 pasar a otro producto con cambios sin guardar no se los pone al segundo', async () => {
    svc.getProduct.mockImplementation(async (_v: string, id: string) =>
      id === 'p1' ? producto() : producto({ id: 'p2', name: 'Té verde', sku: 'TE-1', price: 90, allergens: [] }),
    )
    renderFicha()
    await escribir(await screen.findByDisplayValue('250'), '999')
    await userEvent.click(await screen.findByRole('combobox', { name: 'iva.label' })) // el IVA elegido sí se pasaba al segundo
    await userEvent.click(await screen.findByRole('option', { name: 'iva.opciones.IVA_0' }))
    await userEvent.click(screen.getByRole('button', { name: 'segundo' }))
    expect(await screen.findByDisplayValue('Té verde')).toBeInTheDocument()
    expect(screen.getByDisplayValue('90')).toBeInTheDocument()
    expect(guardarBtn()).toBeDisabled()
  })

  it('con el aviso del IVA en medio, lo que otro cambió antes de «Continuar» no se deshace', async () => {
    svc.getIvaPorProducto.mockResolvedValue({ encendido: false, contabilidad: false, bloqueos: [], avisos: [], facturasSinSello: [] })
    const qc = renderFicha()
    await userEvent.click(await screen.findByRole('combobox', { name: 'iva.label' }))
    await userEvent.click(await screen.findByRole('option', { name: 'iva.opciones.IVA_0' }))
    await userEvent.click(guardarBtn())
    const continuar = await screen.findByRole('button', { name: 'iva.confirmar.continuar' })
    await releer(qc, { price: 300 })
    await userEvent.click(continuar)
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).toEqual({ ivaTratamiento: 'IVA_0' })
  })

  it('cambiar el IVA, guardarlo y regresarlo antes de la recarga también se manda', async () => {
    renderFicha()
    const elegir = async (cual: string) => {
      await userEvent.click(await screen.findByRole('combobox', { name: 'iva.label' }))
      await userEvent.click(await screen.findByRole('option', { name: `iva.opciones.${cual}` }))
    }
    await elegir('IVA_0')
    svc.getProduct.mockReturnValue(new Promise(() => undefined))
    expect(await guardar(1)).toEqual({ ivaTratamiento: 'IVA_0' })
    await waitFor(() => expect(guardarBtn()).toBeDisabled())
    await elegir('IVA_16')
    expect(await guardar(2)).toEqual({ ivaTratamiento: 'IVA_16' })
  })
})

describe('los datos que van juntos', () => {
  it('el control de existencias viaja completo: si se lleva y cómo', async () => {
    renderFicha('/menumaker/products/p1#inventory')
    await userEvent.click(await screen.findByRole('radio', { name: /trackByRecipe\b/ }))
    expect(await guardar(1)).toEqual({ trackInventory: true, inventoryMethod: 'RECIPE' })
    await userEvent.click(await screen.findByRole('radio', { name: /noTracking\b/ }))
    expect(await guardar(2)).toEqual({ trackInventory: false, inventoryMethod: null })
  })

  it('elegir otro control y regresar al que tenía no es un cambio', async () => {
    renderFicha('/menumaker/products/p1#inventory')
    await userEvent.click(await screen.findByRole('radio', { name: /trackByRecipe\b/ }))
    expect(guardarBtn()).toBeEnabled()
    await userEvent.click(await screen.findByRole('radio', { name: /trackByQuantity\b/ }))
    expect(guardarBtn()).toBeDisabled()
  })

  it('pasar a peso manda también la unidad y el costo por kilo, aunque sea el mismo número', async () => {
    renderFicha()
    await userEvent.click(await interruptor('products.detail.soldByWeight'))
    await userEvent.click(guardarBtn()) // pide el costo por kilo
    await userEvent.type(await screen.findByLabelText('products.detail.inventory.costPerKg'), '40')
    expect(await guardar()).toEqual({ soldByWeight: true, unit: 'KILOGRAM', cost: 40, price: 250, expectedSoldByWeight: false })
  })

  it('🔴 el precio y el costo viajan con su forma de venta: $25 por pieza no se vuelve $25 por kilo (Codex plan r1 #2)', async () => {
    renderFicha()
    await escribir(await screen.findByDisplayValue('250'), '25')
    expect(await guardar()).toEqual({ price: 25, expectedSoldByWeight: false })
  })

  it('🔴 si otro lo pasó a kilo mientras escriben el precio por pieza, manda el de kilo, a la vista', async () => {
    const qc = renderFicha()
    const precio = await screen.findByDisplayValue('250')
    await escribir(precio, '25')
    await releer(qc, { price: 400, soldByWeight: true, unit: 'KILOGRAM', cost: 90 })
    await waitFor(() => expect(precio).toHaveValue('400'))
    expect(screen.getByText('forms.pricePerKg')).toBeInTheDocument()
    expect(guardarBtn()).toBeDisabled()
  })

  it('🔴 si yo lo pasé a kilo y otro cambió el precio por pieza, se queda el que yo vi por kilo', async () => {
    const qc = renderFicha('/menumaker/products/p1')
    await userEvent.click(await interruptor('products.detail.soldByWeight'))
    await releer(qc, { price: 30 })
    expect(screen.getByDisplayValue('250')).toBeInTheDocument()
    await userEvent.click(guardarBtn())
    await userEvent.type(await screen.findByLabelText('products.detail.inventory.costPerKg'), '90')
    expect(await guardar()).toEqual({ soldByWeight: true, unit: 'KILOGRAM', cost: 90, price: 250, expectedSoldByWeight: false })
  })

  it('🔴 si el SERVIDOR contesta que ya no se vende así, se relee sola y enseña el precio por kilo', async () => {
    renderFicha()
    const precio = await screen.findByDisplayValue('250')
    await escribir(precio, '25')
    svc.getProduct.mockResolvedValue(producto({ price: 400, soldByWeight: true, unit: 'KILOGRAM', cost: 90 }))
    svc.updateProduct.mockRejectedValueOnce(
      Object.assign(new Error('x'), { response: { status: 409, data: { code: 'PRODUCT_CHANGED', message: 'Este producto cambió' } } }),
    )
    await guardar(1)
    await waitFor(() => expect(precio).toHaveValue('400'))
    expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ description: 'Este producto cambió' }))
    expect(guardarBtn()).toBeDisabled()
  })

  it('si los dos lo pasan a kilo, el precio y el costo por kilo son los que ya están guardados', async () => {
    const qc = renderFicha()
    await userEvent.click(await interruptor('products.detail.soldByWeight'))
    await releer(qc, { price: 400, soldByWeight: true, unit: 'KILOGRAM', cost: 90 })
    expect(await screen.findByDisplayValue('400')).toBeInTheDocument()
    expect(guardarBtn()).toBeDisabled()
  })

  it('pasar a peso y regresar deja el costo de antes y «Guardar» apagado', async () => {
    renderFicha()
    const peso = await interruptor('products.detail.soldByWeight')
    await userEvent.click(peso)
    expect(guardarBtn()).toBeEnabled()
    await userEvent.click(peso)
    expect(guardarBtn()).toBeDisabled()
  })

  it('el costo y la unidad viajan solos si sólo ellos cambiaron; vaciar el costo lo quita', async () => {
    renderFicha('/menumaker/products/p1#inventory')
    const costo = await screen.findByLabelText('products.detail.inventory.costPerUnit')
    await waitFor(() => expect(costo).toHaveValue(40))
    await escribir(costo, '45.5')
    expect(await guardar(1)).toEqual({ cost: 45.5, expectedSoldByWeight: false })
    await escribir(await screen.findByLabelText('products.detail.inventory.unit'), 'GRAM')
    await userEvent.clear(costo)
    expect(await guardar(2)).toEqual({ unit: 'GRAM', cost: null, expectedSoldByWeight: false })
  })

  it('🔴 un costo negativo no borra el que tenía: viaja y el SERVIDOR lo rechaza (Codex r1 #9)', async () => {
    renderFicha('/menumaker/products/p1#inventory')
    const costo = await screen.findByLabelText('products.detail.inventory.costPerUnit')
    await waitFor(() => expect(costo).toHaveValue(40))
    await escribir(costo, '-2')
    expect(await guardar()).toEqual({ cost: -2, expectedSoldByWeight: false })
  })

  it('🔴 la unidad también viaja con su forma de venta: «GRAM» no cae en lo que otro ya vende por kilo (Codex r1 #10)', async () => {
    renderFicha('/menumaker/products/p1#inventory')
    await escribir(await screen.findByLabelText('products.detail.inventory.unit'), 'GRAM')
    expect(await guardar()).toEqual({ unit: 'GRAM', expectedSoldByWeight: false })
  })

  it('🔴 si otro lo pasó a kilo, la unidad que yo escribía tampoco se queda: por peso siempre es kilo y no se edita (Codex r2 #7)', async () => {
    const qc = renderFicha('/menumaker/products/p1#inventory')
    const unidad = await screen.findByLabelText('products.detail.inventory.unit')
    await escribir(unidad, 'GRAM')
    await releer(qc, { price: 400, soldByWeight: true, unit: 'KILOGRAM', cost: 90 })
    await waitFor(() => expect(unidad).toHaveValue('KILOGRAM'))
    expect(unidad).toBeDisabled()
    expect(guardarBtn()).toBeDisabled()
  })

  it('🔴 un costo recién escrito por pieza no se queda como costo por kilo (Codex r1 #11)', async () => {
    svc.getProduct.mockResolvedValue(producto({ cost: null }))
    renderFicha('/menumaker/products/p1#inventory')
    await userEvent.type(await screen.findByLabelText('products.detail.inventory.costPerUnit'), '25')
    await userEvent.click(screen.getByRole('button', { name: 'datos' }))
    await userEvent.click(await interruptor('products.detail.soldByWeight'))
    expect(await guardar()).toEqual({ soldByWeight: true, unit: 'KILOGRAM', price: 250, expectedSoldByWeight: false })
  })

  it('un grupo de modificadores ya borrado no prende «Guardar» ni se manda', async () => {
    svc.getProduct.mockResolvedValue(
      producto({ modifierGroups: [{ groupId: 'g1', group: { id: 'g1', name: 'Molido' } }, { groupId: 'viejo' }] }),
    )
    renderFicha()
    const precio = await screen.findByDisplayValue('250')
    expect(guardarBtn()).toBeDisabled()
    await escribir(precio, '260')
    expect(await guardar()).toEqual({ price: 260, expectedSoldByWeight: false })
  })

  it('si otro lo volvió talla de una familia, el nombre es el de la familia y el precio escrito se queda', async () => {
    const qc = renderFicha()
    await escribir(await screen.findByDisplayValue('Café en grano'), 'Mi nombre')
    await escribir(screen.getByDisplayValue('250'), '260')
    await releer(qc, { productGroupId: 'fam', name: 'Café · 1 kg' })
    expect(await screen.findByDisplayValue('Café · 1 kg')).toBeDisabled()
    expect(await guardar()).toEqual({ price: 260, expectedSoldByWeight: false })
  })
})
