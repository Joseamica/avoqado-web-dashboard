/**
 * Ficha del producto — «Alérgenos» y «Etiquetas» (hz:2cf27d4c:D1): antes sólo entraban o salían importando el menú con un archivo.
 * La ficha sólo MANDA la lista que el dueño cambió, completa: vacía = se quitan todos.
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
const campo = (cual: 'allergens' | 'tags') => screen.findByRole('textbox', { name: `products.${cual}.label` })
const guardado = async () => {
  await userEvent.click(guardarBtn())
  await waitFor(() => expect(svc.updateProduct).toHaveBeenCalled())
  return svc.updateProduct.mock.calls[0][2]
}

beforeEach(() => {
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Botanas' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.getIvaPorProducto.mockResolvedValue(estado())
  svc.getProductBrands.mockResolvedValue([])
  giro.type = 'RESTAURANT'
  svc.updateProduct.mockResolvedValue({})
})

describe('ficha de producto: alérgenos y etiquetas', () => {
  it('enseña los guardados y, si no se tocan, no los manda', async () => {
    svc.getProduct.mockResolvedValue(producto({ allergens: ['leche', 'nuez'], tags: ['popular'] }))
    renderFicha()
    for (const v of ['leche', 'nuez', 'popular']) expect(await screen.findByText(v)).toBeInTheDocument()
    await userEvent.type(await screen.findByDisplayValue('250'), '0') // «Guardar» se prende con cualquier otro cambio
    const payload = await guardado()
    expect(payload).not.toHaveProperty('allergens')
    expect(payload).not.toHaveProperty('tags')
  })

  it('agrega con Enter, con coma y también lo que quedó escrito al tocar «Guardar»', async () => {
    svc.getProduct.mockResolvedValue(producto({ allergens: ['leche'], tags: [] }))
    renderFicha()
    await screen.findByText('leche')
    await userEvent.type(await campo('allergens'), '  nuez {Enter}huevo,soya')
    expect(svc.updateProduct).not.toHaveBeenCalled() // Enter agrega, no guarda la ficha
    expect(await guardado()).toMatchObject({ allergens: ['leche', 'nuez', 'huevo', 'soya'] })
  })

  it('«Guardar» se prende al escribir, y un solo toque guarda lo que quedó sin Enter', async () => {
    svc.getProduct.mockResolvedValue(producto({ allergens: [], tags: [] }))
    renderFicha()
    const etiquetas = await campo('tags')
    expect(guardarBtn()).toBeDisabled()
    await userEvent.type(etiquetas, 'temporada')
    expect(guardarBtn()).toBeEnabled()
    expect((await guardado()).tags).toEqual(['temporada'])
  })

  it('no repite uno que ya está, con otras mayúsculas o acentos, y separa lo que trae «|»', async () => {
    svc.getProduct.mockResolvedValue(producto({ allergens: [], tags: ['Orgánico'] }))
    renderFicha()
    await screen.findByText('Orgánico')
    await userEvent.type(await campo('tags'), 'organico{Enter}nuevo|vegano{Enter}')
    expect((await guardado()).tags).toEqual(['Orgánico', 'nuevo', 'vegano'])
  })

  it('quitar el último manda la lista vacía', async () => {
    svc.getProduct.mockResolvedValue(producto({ allergens: ['leche'], tags: ['popular'] }))
    renderFicha()
    await userEvent.click(await screen.findByRole('button', { name: 'products.listas.quitar:leche' }))
    const payload = await guardado()
    expect(payload.allergens).toEqual([])
    expect(payload).not.toHaveProperty('tags')
  })

  it('🔴 quitar uno, guardar y volver a ponerlo antes de que recargue la ficha: el segundo guardado sí lo manda', async () => {
    svc.getProduct.mockResolvedValueOnce(producto({ allergens: ['leche'], tags: ['popular'] }))
    renderFicha()
    await screen.findByText('leche')
    svc.getProduct.mockReturnValue(new Promise(() => undefined)) // la recarga tras guardar no llega
    await userEvent.click(screen.getByRole('button', { name: 'products.listas.quitar:leche' }))
    expect((await guardado()).allergens).toEqual([])
    svc.updateProduct.mockClear()
    await userEvent.type(await campo('allergens'), 'leche{Enter}') // nada más: «Guardar» se prende sólo con esto
    const segundo = await guardado()
    expect(segundo.allergens).toEqual(['leche'])
    expect(segundo).not.toHaveProperty('tags')
  })

  it('🔴 precio mal escrito y un alérgeno en el mismo guardado: corregir el precio antes de la recarga sí se manda', async () => {
    svc.getProduct.mockResolvedValueOnce(producto({ allergens: ['leche'], tags: [] }))
    renderFicha()
    await screen.findByText('leche')
    svc.getProduct.mockReturnValue(new Promise(() => undefined))
    let responde: (v: unknown) => void = () => undefined
    svc.updateProduct.mockReturnValueOnce(new Promise(r => (responde = r)))
    await userEvent.click(screen.getByRole('button', { name: 'products.listas.quitar:leche' }))
    const precio = screen.getByDisplayValue('250')
    await userEvent.type(precio, '0')
    expect((await guardado()).price).toBe(2500)
    await userEvent.type(precio, '{Backspace}') // lo corrige mientras dice «Guardando...»
    responde({})
    await waitFor(() => expect(guardarBtn()).toBeEnabled())
    svc.updateProduct.mockClear()
    const segundo = await guardado()
    expect(segundo.price).toBe(250)
    expect(segundo).not.toHaveProperty('allergens')
  })

  it('🔴 lo escrito no se borra cuando llegan los modificadores, que llenaban la ficha otra vez', async () => {
    let llegan: (v: unknown[]) => void = () => undefined
    svc.getModifierGroups.mockReturnValue(new Promise(r => (llegan = r)))
    svc.getProduct.mockResolvedValue(
      producto({
        allergens: ['leche'],
        tags: [],
        modifierGroups: [{ groupId: 'g1', group: { id: 'g1', name: 'Leches' } }, { groupId: 'g2' }],
      }),
    )
    renderFicha()
    await userEvent.type(await campo('allergens'), 'nuez{Enter}')
    await userEvent.type(screen.getByDisplayValue('250'), '0')
    llegan([{ id: 'g1', name: 'Leches' }])
    await new Promise(r => setTimeout(r, 50))
    expect(await guardado()).toMatchObject({ allergens: ['leche', 'nuez'], price: 2500, modifierGroupIds: ['g1'] })
  })

  it('una talla o color también los puede cambiar: son suyos, no del padre', async () => {
    svc.getProduct.mockResolvedValue(producto({ productGroupId: 'g1', allergens: [], tags: [] }))
    renderFicha()
    await userEvent.type(await campo('tags'), 'nuevo{Enter}')
    expect((await guardado()).tags).toEqual(['nuevo'])
  })

  it('en un giro que no es de comida «Alérgenos» sólo sale si el producto es comida o ya trae alguno', async () => {
    giro.type = 'SALON'
    svc.getProduct.mockResolvedValue(producto({ allergens: [], tags: [] }))
    const { unmount } = renderFicha()
    await campo('tags')
    expect(screen.queryByRole('textbox', { name: 'products.allergens.label' })).not.toBeInTheDocument()
    unmount()
    svc.getProduct.mockResolvedValue(producto({ allergens: ['nuez'], tags: [] }))
    renderFicha()
    expect(await campo('allergens')).toBeInTheDocument()
  })

  it('los textos existen en español y en inglés', () => {
    for (const menu of [esMenu, enMenu] as any[]) {
      for (const cual of ['allergens', 'tags'])
        for (const k of ['label', 'help', 'placeholder']) expect(menu.products[cual][k]).toBeTruthy()
      expect(menu.products.listas.quitar).toContain('{{valor}}')
    }
  })
})
