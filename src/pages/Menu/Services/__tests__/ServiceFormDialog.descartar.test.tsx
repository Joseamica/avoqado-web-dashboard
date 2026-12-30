/** hz:e8fc64b1:D12 · Cerrar la ventana de un servicio tiraba lo escrito sin preguntar. Sólo se pregunta si de verdad cambió algo. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ServiceFormDialog } from '../ServiceFormDialog'

const m = vi.hoisted(() => ({
  permisos: ['menu:update', 'menu:create'],
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  cerrar: vi.fn(),
  toast: vi.fn(),
  t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k,
}))
vi.mock('@/api', () => ({ default: { get: m.get, put: m.put, post: m.post, patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/firebase', () => ({ storage: {} }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ role: 'MANAGER', can: (p: string) => m.permisos.includes(p) }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1' }, fullBasePath: '/venues/n' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }), toast: m.toast }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/pages/CreditPacks/PaquetesQueDejanDeVenderse', () => ({ PaquetesQueDejanDeVenderse: () => null }))

const CORTE = {
  id: 'p1',
  name: 'Corte',
  type: 'APPOINTMENTS_SERVICE',
  price: '350.00',
  description: 'Con lavado\r\ny secado', // el campo cambia sus renglones: no lo escribió nadie
  categoryId: 'cat1',
  active: true,
  imageUrl: null,
  duration: 45,
  bufferAfterMin: null,
}
let qc: QueryClient
const ventana = (props: Partial<Parameters<typeof ServiceFormDialog>[0]>) => (
  <QueryClientProvider client={qc}>
    <ServiceFormDialog open onOpenChange={m.cerrar} mode="edit" productId="p1" {...props} />
  </QueryClientProvider>
)
const pintar = (props: Partial<Parameters<typeof ServiceFormDialog>[0]>) => render(ventana(props))
const cerrar = () => fireEvent.click(screen.getByRole('button', { name: /close/ }))
const escribir = (campo: RegExp, value: string) => fireEvent.input(screen.getByLabelText(campo), { target: { value } })
const buscarCategoria = (value: string) => {
  const campo = screen.getByPlaceholderText('products.create.categoryPlaceholder')
  fireEvent.focus(campo)
  fireEvent.change(campo, { target: { value } })
}
const CATEGORIAS = [
  { id: 'cat0', name: 'Barba' },
  { id: 'cat1', name: 'Cabello' },
]
const PREGUNTA = 'services.discard.title'

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  m.permisos = ['menu:update', 'menu:create']
  m.get.mockImplementation(async (url: string) => ({
    data: /products\/p1/.test(url) ? { data: CORTE } : /menucategories/.test(url) ? CATEGORIAS : [],
  }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('al editar', () => {
  const abrir = async () => {
    pintar({})
    await screen.findByDisplayValue('Corte')
  }

  it('sin cambios cierra directo', async () => {
    await abrir()
    cerrar()
    expect(screen.queryByText(PREGUNTA)).not.toBeInTheDocument()
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })

  it('🔴 con algo escrito pregunta; «Seguir editando» lo conserva y «Descartar» cierra', async () => {
    await abrir()
    escribir(/priceLabel/, '400')
    cerrar()
    expect(await screen.findByText(PREGUNTA)).toBeInTheDocument()
    expect(screen.getByText('services.discard.editDescription')).toBeInTheDocument()
    expect(m.cerrar).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('services.discard.keepEditing'))
    expect(screen.getByLabelText(/priceLabel/)).toHaveValue(400)
    cerrar()
    fireEvent.click(await screen.findByText('services.discard.confirm'))
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })

  it('si lo regresa a como estaba, cierra directo', async () => {
    await abrir()
    escribir(/priceLabel/, '400')
    escribir(/priceLabel/, '350')
    cerrar()
    expect(screen.queryByText(PREGUNTA)).not.toBeInTheDocument()
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })

  it('🔴 si «Guardar» se quedó sin respuesta, no promete que se queda como estaba', async () => {
    m.put.mockRejectedValue({ code: 'ERR_NETWORK', isAxiosError: true, message: 'Network Error' })
    await abrir()
    escribir(/priceLabel/, '400')
    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    cerrar()
    expect(await screen.findByText('services.discard.doubtDescription')).toBeInTheDocument()
    expect(screen.queryByText('services.discard.editDescription')).not.toBeInTheDocument()
  })

  it('🔴 si le quitan el permiso con algo escrito, también pregunta', async () => {
    await abrir()
    m.permisos = []
    escribir(/priceLabel/, '400')
    cerrar()
    expect(await screen.findByText(PREGUNTA)).toBeInTheDocument()
    expect(m.cerrar).not.toHaveBeenCalled()
  })

  it('si reescribe la misma categoría, cierra directo', async () => {
    await abrir()
    buscarCategoria('Cabell')
    buscarCategoria('Cabello')
    cerrar()
    expect(screen.queryByText(PREGUNTA)).not.toBeInTheDocument()
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })

  it('🔴 si la reescribe y da Enter, se queda la suya y no la primera de la lista', async () => {
    m.put.mockResolvedValue({ data: {} })
    await abrir()
    escribir(/priceLabel/, '400')
    buscarCategoria('Cabell')
    buscarCategoria('Cabello')
    fireEvent.keyDown(screen.getByPlaceholderText('products.create.categoryPlaceholder'), { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(m.put).toHaveBeenCalled())
    expect(m.put.mock.calls[0][1]).toEqual({ price: 400 })
  })

  it('🔴 «Guardar» con una categoría escrita que no quedó puesta no dice «guardado»: pide elegirla', async () => {
    await abrir()
    buscarCategoria('Barre')
    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    expect(await screen.findByText('services.form.categoryNotChosen')).toBeInTheDocument()
    expect(m.put).not.toHaveBeenCalled()
    expect(m.cerrar).not.toHaveBeenCalled()
    buscarCategoria('Cabello')
    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() => expect(m.cerrar).toHaveBeenCalledWith(false))
  })

  it.each([
    ['sin `menu:create` no se ofrece', ['menu:update'], 0],
    ['con `menu:create`, sí', ['menu:update', 'menu:create'], 1],
  ])('«Crear categoría»: %s', async (_n, permisos, cuantas) => {
    m.permisos = permisos
    await abrir()
    buscarCategoria('Barre')
    expect(screen.queryAllByText('Barre (Crear categoría)')).toHaveLength(cuantas)
  })

  it('si el servicio no ha llegado, cierra directo', () => {
    m.get.mockReturnValue(new Promise(() => {}))
    pintar({})
    cerrar()
    expect(m.cerrar).toHaveBeenCalledWith(false)
  })
})

describe('al crear', () => {
  it.each(['APPOINTMENTS_SERVICE', 'CLASS'] as const)(
    '%s: recién abierto cierra directo, aunque traiga su duración o su cupo de fábrica',
    tipo => {
      pintar({ mode: 'create', productId: undefined, serviceType: tipo })
      cerrar()
      expect(screen.queryByText(PREGUNTA)).not.toBeInTheDocument()
      expect(m.cerrar).toHaveBeenCalledWith(false)
    },
  )

  it.each([
    ['mientras se crea', () => new Promise(() => {})],
    ['si no se pudo crear', () => Promise.reject(new Error('x'))],
  ])('🔴 con una categoría escrita pregunta, %s', async (_n, respuesta) => {
    m.post.mockImplementation(respuesta)
    pintar({ mode: 'create', productId: undefined, serviceType: 'CLASS' })
    buscarCategoria('Barre')
    fireEvent.click(await screen.findByText('Barre (Crear categoría)'))
    await waitFor(() => expect(m.post).toHaveBeenCalled())
    await act(async () => {})
    cerrar()
    expect(await screen.findByText(PREGUNTA)).toBeInTheDocument()
    expect(m.cerrar).not.toHaveBeenCalled()
  })

  it('🔴 si «Crear» se quedó sin respuesta, dice que pudo crearse, y al descartar la lista se vuelve a leer', async () => {
    m.post.mockImplementation(async (url: string) =>
      /menucategories/.test(url)
        ? { data: { id: 'cat9', name: 'Barre' } }
        : Promise.reject({ code: 'ERR_NETWORK', isAxiosError: true, message: 'Network Error' }),
    )
    const releida = vi.spyOn(qc, 'invalidateQueries')
    pintar({ mode: 'create', productId: undefined, serviceType: 'CLASS' })
    escribir(/nameLabel/, 'Yoga')
    escribir(/priceLabel/, '100')
    buscarCategoria('Barre')
    fireEvent.click(await screen.findByText('Barre (Crear categoría)'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'create' })).toBeEnabled())
    m.toast.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'create' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    cerrar()
    expect(await screen.findByText('services.discard.createDoubtDescription')).toBeInTheDocument()
    releida.mockClear()
    fireEvent.click(screen.getByText('services.discard.confirm'))
    expect(releida).toHaveBeenCalledWith({ queryKey: ['products', 'v1'] })
  })

  it('🔴 con un nombre escrito pregunta', async () => {
    pintar({ mode: 'create', productId: undefined, serviceType: 'CLASS' })
    escribir(/nameLabel/, 'Yoga')
    cerrar()
    expect(await screen.findByText('services.discard.description')).toBeInTheDocument()
    expect(m.cerrar).not.toHaveBeenCalled()
  })
})
