/** La foto en la página del producto: se guarda la que se ve y sólo si cambió (hz:15ec4b14:D1). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
const api = vi.hoisted(() => ({ patch: vi.fn(), get: vi.fn() }))
vi.mock('@/api', () => ({ default: api }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-tienda', venue: { id: 'v1', organizationId: 'o1' } }),
}))
const toastMock = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }))
// Funciones ESTABLES, como las del contexto real: el efecto que llena el formulario depende de ellas.
const migas = vi.hoisted(() => ({ setCustomSegment: () => undefined, clearCustomSegment: () => undefined }))
vi.mock('@/context/BreadcrumbContext', () => ({ useBreadcrumb: () => migas }))
// El cargador es el de verdad; sólo se simulan Firebase y el recorte.
const nube = vi.hoisted(() => ({
  subidas: [] as Array<{ error: (e: Error) => void; complete: () => Promise<void> }>,
  deleteObject: vi.fn(),
}))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/utils/cropImage', () => ({ getCroppedImg: async () => 'blob:recortada' }))
vi.mock('firebase/storage', () => ({
  ref: () => ({}),
  getDownloadURL: async () => `https://cdn.example.com/nueva-${nube.subidas.length}.jpg`,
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
      // Como el de verdad: avisa su área un instante después de pintarse.
      useEffect(() => void setTimeout(() => onCropComplete(null, { x: 0, y: 0, width: 400, height: 400 }), 80), []) // eslint-disable-line react-hooks/exhaustive-deps
      return null
    },
  }
})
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
const A = 'https://cdn.example.com/a.jpg'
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
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/menumaker/products/p1']}>
        <Routes>
          <Route path="/menumaker/products/:productId" element={<ProductId />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

// Suben, recortan y releen de verdad: en una máquina cargada un segundo de espera no alcanza.
configure({ asyncUtilTimeout: 10_000 })
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  nube.subidas.length = 0
  api.patch.mockResolvedValue({})
  global.fetch = vi.fn(async () => ({ blob: async () => new Blob(['x']) })) as unknown as typeof fetch
  svc.getMenuCategories.mockResolvedValue([{ id: 'c1', name: 'Botanas' }])
  svc.getModifierGroups.mockResolvedValue([])
  svc.getIvaPorProducto.mockResolvedValue(estado())
  svc.getProductBrands.mockResolvedValue([])
  svc.getProduct.mockResolvedValue(producto({ imageUrl: A }))
  // Como el SERVIDOR: contesta el producto ya guardado.
  svc.updateProduct.mockImplementation(async (_v: string, _p: string, cuerpo: object) => ({ ...producto({ imageUrl: A }), ...cuerpo }))
})

const boton = (name: string) => screen.getByRole('button', { name })
const guardar = () => boton('modifiers.forms.save')
// La foto se pinta un instante antes de que el formulario reciba el precio: el precio se espera, no se busca de golpe.
const foto = () => screen.queryByAltText('products.imageAlt')

/** «Sustituir» abre el selector con un input suelto: se atrapa y se le da el archivo. */
async function subirFoto() {
  const crear = document.createElement.bind(document)
  let input: HTMLInputElement | undefined
  const espia = vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
    const el = crear(tag, o)
    if (tag === 'input') input = el as HTMLInputElement
    return el
  }) as typeof document.createElement)
  fireEvent.click(boton('products.create.replace'))
  espia.mockRestore()
  act(() => input!.onchange!({ target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } } as unknown as Event))
  // Antes de que el recorte avise su área, «Confirmar» no hace nada: en una máquina cargada el primer toque llega antes y la foto nunca subía.
  const antes = nube.subidas.length
  await waitFor(() => {
    if (nube.subidas.length === antes) fireEvent.click(boton('products.create.confirm'))
    expect(nube.subidas).toHaveLength(antes + 1)
  })
}
async function guardado(veces: number) {
  await waitFor(() => expect(guardar()).toBeEnabled()) // el guardado anterior puede seguir en camino
  fireEvent.click(guardar())
  await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(veces))
  return svc.updateProduct.mock.calls[veces - 1][2]
}

describe('ficha de producto: la foto (hz:15ec4b14:D1)', () => {
  it('espera a que suba, manda la nueva y una segunda sustitución también se puede guardar', async () => {
    renderFicha()
    await waitFor(() => expect(foto()).toHaveAttribute('src', A))
    for (const n of [1, 2]) {
      await subirFoto()
      await waitFor(() => expect(nube.subidas).toHaveLength(n))
      expect(guardar()).toBeDisabled()
      const nueva = `https://cdn.example.com/nueva-${n}.jpg`
      await act(() => nube.subidas[n - 1].complete())
      expect(foto()).toHaveAttribute('src', nueva)
      svc.getProduct.mockResolvedValue(producto({ imageUrl: nueva, updatedAt: `v${n}` }))
      expect(await guardado(n)).toMatchObject({ imageUrl: nueva })
      await waitFor(() => expect(guardar()).toBeDisabled()) // ya releyó lo guardado
    }
  })

  it('cambiar sólo el precio no reenvía la foto: no deshace la que otro le puso', async () => {
    renderFicha()
    await userEvent.type(await screen.findByDisplayValue('250'), '0')
    expect(await guardado(1)).not.toHaveProperty('imageUrl')
  })

  it('una foto que se quitó desde la ventana ya no se ve ni vuelve al guardar', async () => {
    const qc = renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    svc.getProduct.mockResolvedValue(producto({ imageUrl: 'https://cdn.example.com/nueva-1.jpg' }))
    await guardado(1)
    svc.getProduct.mockResolvedValue(producto({ imageUrl: null }))
    await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
    await waitFor(() => expect(foto()).not.toBeInTheDocument())
    await userEvent.type(await screen.findByDisplayValue('250'), '0')
    expect(await guardado(2)).not.toHaveProperty('imageUrl')
  })

  it('si otro cambia la foto justo después de guardar, se ve la suya y el siguiente guardado no la deshace', async () => {
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    const deOtro = 'https://cdn.example.com/de-otro.jpg'
    svc.getProduct.mockResolvedValue(producto({ imageUrl: deOtro })) // la relectura ya trae la del otro
    await guardado(1)
    await waitFor(() => expect(foto()).toHaveAttribute('src', deOtro))
    fireEvent.change(await screen.findByDisplayValue('250'), { target: { value: '275' } })
    expect(await guardado(2)).not.toHaveProperty('imageUrl')
  })

  it('si mientras tanto lo agrupan, la foto es de la familia: se ve la guardada y no ofrece guardar la otra', async () => {
    const qc = renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    svc.getProduct.mockResolvedValue(producto({ imageUrl: A, productGroupId: 'g1', variantLabel: 'S' }))
    await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
    await waitFor(() => expect(foto()).toHaveAttribute('src', A))
    expect(guardar()).toBeDisabled()
  })

  it('si los modificadores llegan después de subir la foto, no se pierde', async () => {
    let llegan: (v: unknown[]) => void = () => undefined
    svc.getModifierGroups.mockImplementation(() => new Promise(r => (llegan = r)))
    renderFicha()
    await waitFor(() => expect(foto()).toHaveAttribute('src', A))
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    await act(async () => llegan([{ id: 'm1', name: 'Salsas' }]))
    expect(foto()).toHaveAttribute('src', 'https://cdn.example.com/nueva-1.jpg')
    await waitFor(() => expect(guardar()).toBeEnabled())
    expect(await guardado(1)).toMatchObject({ imageUrl: 'https://cdn.example.com/nueva-1.jpg' })
  })

  it('la foto que otro puso mientras se confirmaba el IVA no se quita', async () => {
    svc.getProduct.mockResolvedValue(producto({ imageUrl: null }))
    const qc = renderFicha()
    await userEvent.click(await screen.findByRole('combobox', { name: 'iva.label' }))
    await userEvent.click(await screen.findByRole('option', { name: 'iva.opciones.IVA_0' }))
    fireEvent.click(guardar())
    const continuar = await screen.findByRole('button', { name: 'iva.confirmar.continuar' })
    svc.getProduct.mockResolvedValue(producto({ imageUrl: A }))
    await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
    fireEvent.click(continuar)
    await waitFor(() => expect(svc.updateProduct).toHaveBeenCalledTimes(1))
    expect(svc.updateProduct.mock.calls[0][2]).not.toHaveProperty('imageUrl')
  })

  it('se pierde la respuesta del guardado y al releer ya está: deja de estar pendiente y, si la quitan, no vuelve', async () => {
    const qc = renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    svc.updateProduct.mockRejectedValueOnce(new Error('504'))
    const nueva = (await guardado(1)).imageUrl
    svc.getProduct.mockResolvedValue(producto({ imageUrl: nueva }))
    await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
    await waitFor(() => expect(guardar()).toBeDisabled()) // ya no falta guardar nada
    svc.getProduct.mockResolvedValue(producto({ imageUrl: null })) // la quitaron desde la ventana
    await act(() => qc.invalidateQueries({ queryKey: ['product', 'v1', 'p1'] }))
    await waitFor(() => expect(foto()).not.toBeInTheDocument())
    fireEvent.change(await screen.findByDisplayValue('250'), { target: { value: '275' } })
    expect(await guardado(2)).not.toHaveProperty('imageUrl')
  })

  it('la relectura tarda o falla: se sigue viendo la guardada y cambiar el precio no la reenvía', async () => {
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    let fallar!: (e: unknown) => void
    svc.getProduct.mockReturnValue(new Promise((_, no) => (fallar = no)))
    const nueva = (await guardado(1)).imageUrl
    await waitFor(() => expect(guardar()).toBeDisabled())
    expect(foto()).toHaveAttribute('src', nueva)
    fireEvent.change(await screen.findByDisplayValue('250'), { target: { value: '275' } })
    expect(await guardado(2)).not.toHaveProperty('imageUrl')
    await act(async () => fallar({ response: { status: 400 } }))
    expect(foto()).toHaveAttribute('src', nueva)
  })

  it('lo que se teclea mientras se guarda la foto no se borra al contestar el SERVIDOR', async () => {
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    let contestar!: (p: object) => void
    svc.updateProduct.mockReturnValueOnce(new Promise(si => (contestar = si)))
    svc.getProduct.mockReturnValue(new Promise(() => {})) // la relectura no llega
    const nueva = (await guardado(1)).imageUrl
    fireEvent.change(await screen.findByDisplayValue('250'), { target: { value: '280' } })
    await act(async () => contestar(producto({ imageUrl: nueva })))
    await waitFor(() => expect(guardar()).toBeEnabled())
    expect(screen.getByDisplayValue('280')).toBeInTheDocument()
    expect(foto()).toHaveAttribute('src', nueva)
    expect(await guardado(2)).toMatchObject({ price: 280 })
    expect(svc.updateProduct.mock.calls[1][2]).not.toHaveProperty('imageUrl')
  })

  it('guardar y eliminar la foto van una a la vez', async () => {
    let contestar!: (p: object) => void
    svc.updateProduct.mockReturnValueOnce(new Promise(si => (contestar = si)))
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    fireEvent.change(await screen.findByDisplayValue('250'), { target: { value: '275' } })
    await guardado(1)
    await waitFor(() => expect(boton('products.create.delete')).toBeDisabled())
    await act(async () => contestar(producto({ imageUrl: A, price: 275 })))
    await waitFor(() => expect(boton('products.create.delete')).toBeEnabled())
    let confirmar!: (v: object) => void
    api.patch.mockReturnValue(new Promise(si => (confirmar = si)))
    fireEvent.click(boton('products.create.delete'))
    fireEvent.change(screen.getByDisplayValue('Café en grano'), { target: { value: 'Otro' } })
    await waitFor(() => expect(boton('products.create.delete')).toBeDisabled())
    expect(guardar()).toBeDisabled()
    await act(async () => confirmar({}))
    await waitFor(() => expect(boton('products.create.delete')).toBeEnabled())
  })

  it('una lectura nueva manda aunque venga idéntica a la de antes de guardar', async () => {
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    await guardado(1) // otra persona regresó la de antes: la relectura trae la ficha igual que al abrir
    await waitFor(() => expect(svc.getProduct).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(foto()).toHaveAttribute('src', A))
  })

  it('una lectura vieja que llega un instante antes de la confirmación no regresa la foto anterior', async () => {
    const qc = renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    let contestar!: (p: object) => void
    svc.updateProduct.mockReturnValueOnce(new Promise(si => (contestar = si)))
    svc.getProduct.mockRejectedValue({ response: { status: 400 } }) // la relectura falla, sin reintentos que caigan en la prueba siguiente
    const nueva = (await guardado(1)).imageUrl
    await act(async () => {
      qc.setQueryData(['product', 'v1', 'p1'], producto({ imageUrl: A }), { updatedAt: Date.now() + 5 })
      contestar(producto({ imageUrl: nueva }))
    })
    await waitFor(() => expect(svc.getProduct).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(boton('products.create.delete')).toBeEnabled())
    expect(foto()).toHaveAttribute('src', nueva)
  })

  it('una foto subida mientras se confirma «Eliminar» la anterior no se pierde', async () => {
    let confirmar!: (v: object) => void
    api.patch.mockReturnValue(new Promise(si => (confirmar = si)))
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    fireEvent.click(boton('products.create.delete'))
    await subirFoto()
    await waitFor(() => expect(nube.subidas).toHaveLength(1))
    await act(() => nube.subidas[0].complete())
    svc.getProduct.mockResolvedValue(producto({ imageUrl: null }))
    await act(async () => confirmar({}))
    await waitFor(() => expect(svc.getProduct).toHaveBeenCalledTimes(2))
    expect(foto()?.getAttribute('src')).toMatch(/nueva-1/)
    expect((await guardado(1)).imageUrl).toMatch(/nueva-1/)
  })

  it('si «Eliminar» falla en el SERVIDOR, la foto se sigue viendo', async () => {
    api.patch.mockRejectedValue(new Error('sin red'))
    renderFicha()
    await waitFor(() => expect(foto()).toBeInTheDocument())
    fireEvent.click(boton('products.create.delete'))
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1))
    expect(foto()).toHaveAttribute('src', A)
  })
})
