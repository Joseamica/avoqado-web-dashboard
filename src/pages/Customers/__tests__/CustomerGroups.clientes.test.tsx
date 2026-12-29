import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CustomerGroups from '../CustomerGroups'

/**
 * hz:fefe1a4f:D9. Al armar un grupo sólo se podía elegir entre los 100 clientes más recientes: a los demás ni el buscador los encontraba.
 * Se simula la red y no `customer.service`, para ver lo que de verdad viaja.
 */
type Cliente = { id: string; firstName: string; lastName: string | null; email: string; customerGroup: { id: string } | null }
const red = vi.hoisted(() => ({ clientes: vi.fn(), post: vi.fn(), put: vi.fn() }))
const grupo = { id: 'g1', name: 'Martes', color: '#ef4444', active: true, customerCount: 120 }
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      const { pathname, searchParams } = new URL(url, 'http://x')
      if (pathname.endsWith('/customer-groups')) return { data: { data: [grupo], meta: { totalCount: 1 } } }
      return { data: await red.clientes(Object.fromEntries(searchParams)) }
    },
    post: red.post,
    put: red.put,
  },
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: object) => (o ? `${k} ${JSON.stringify(o)}` : k), i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init() {} },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

let TODOS: Cliente[] = []
/** Como el SERVIDOR: filtra en todos, corta la página y dice el total. */
const servidor = async (q: Record<string, string>) => {
  const salen = TODOS.filter(
    c =>
      (!q.customerGroupId || c.customerGroup?.id === q.customerGroupId) &&
      c.firstName.toLowerCase().includes((q.search ?? '').toLowerCase()),
  )
  const desde = (Number(q.page) - 1) * Number(q.pageSize)
  return { data: salen.slice(desde, desde + Number(q.pageSize)), meta: { totalCount: salen.length } }
}
const crear = (n: number, nombre: string, delGrupo = false): Cliente[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `${nombre}${i + 1}`,
    firstName: `${nombre} ${i + 1}`,
    lastName: null,
    email: `${nombre}${i + 1}@x.test`,
    customerGroup: delGrupo ? { id: 'g1' } : null,
  }))
const esta = (nombre: string) => screen.queryAllByRole('option').find(o => o.querySelector('span')?.textContent === nombre)
const opcion = (nombre: string) =>
  waitFor(() => {
    const o = esta(nombre)
    if (!o || o.getAttribute('aria-disabled') === 'true') throw new Error(`no está «${nombre}»`)
    return o
  })
const marcada = (o: HTMLElement) => o.querySelector('svg')!.classList.contains('opacity-100')
const buscar = (texto: string) => fireEvent.change(screen.getByPlaceholderText('groups.form.searchCustomers'), { target: { value: texto } })
const enviado = (que: 'assign' | 'remove') =>
  red.post.mock.calls.filter(([url]) => url.endsWith(`/${que}`)).map(([, b]) => b.customerIds as string[])

const pintar = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CustomerGroups />
      </MemoryRouter>
    </QueryClientProvider>,
  )
async function nuevo() {
  pintar()
  await screen.findByText('Martes')
  fireEvent.click(screen.getByRole('button', { name: /groups.*(create|new)/i }))
  await userEvent.type(await screen.findByLabelText(/fields\.name/), 'Zafiro')
  fireEvent.blur(screen.getByLabelText(/fields\.name/))
  fireEvent.click(screen.getByRole('combobox'))
}
async function editar() {
  pintar()
  const fila = (await screen.findByText('Martes')).closest('tr')!
  await userEvent.click(within(fila).getAllByRole('button').slice(-1)[0])
  await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }))
  await screen.findByText(/customersSelected/)
  fireEvent.click(screen.getByRole('combobox'))
}
const guardar = () => fireEvent.click(document.querySelector('form button[type=submit]')!)

beforeEach(() => {
  TODOS = [...crear(150, 'Reciente'), ...crear(1, 'Vieja')]
  red.clientes.mockReset().mockImplementation(servidor)
  red.post.mockReset().mockResolvedValue({ data: { id: 'g2', name: 'Zafiro' } })
  red.put.mockReset().mockResolvedValue({ data: grupo })
})

describe('Grupo de clientes: se puede elegir a cualquiera', () => {
  it('no pide clientes hasta abrir la lista; dice cuántos faltan y encuentra a la que no estaba entre los 100', async () => {
    await nuevo()
    await opcion('Reciente 1')
    expect(red.clientes).toHaveBeenCalledTimes(1)
    expect(screen.getByText('groups.form.showingFirst {"shown":100,"total":151}')).toBeInTheDocument()
    expect(esta('Vieja 1')).toBeUndefined()
    buscar('vieja')
    fireEvent.click(await opcion('Vieja 1'))
    expect(red.clientes.mock.lastCall![0]).toMatchObject({ search: 'vieja', page: '1' })
    expect(screen.queryByText(/showingFirst/)).toBeNull()
    // lo elegido se conserva al buscar a otra persona
    buscar('reciente 149')
    fireEvent.click(await opcion('Reciente 149'))
    guardar()
    await waitFor(() => expect(enviado('assign')).toEqual([['Vieja1', 'Reciente149']]))
  })

  it('mientras llega la búsqueda, un toque no marca a alguien de la lista anterior ni dice que no hay', async () => {
    await nuevo()
    const anterior = await opcion('Reciente 1')
    red.clientes.mockImplementation(() => new Promise(() => {}))
    buscar('vieja')
    fireEvent.click(anterior)
    await waitFor(() => expect(red.clientes.mock.lastCall![0].search).toBe('vieja'))
    fireEvent.click(esta('Reciente 1')!)
    expect(screen.queryByText(/customersSelected/)).toBeNull()
    expect(screen.queryByText('groups.form.noCustomersFound')).toBeNull()
  })

  it('si la búsqueda falla lo dice y deja reintentar; «no se encontraron» sólo si de verdad no hay', async () => {
    await nuevo()
    await opcion('Reciente 1')
    red.clientes.mockRejectedValue(new Error('caída'))
    buscar('vieja')
    const reintentar = await screen.findByRole('button', { name: 'retry' })
    expect(screen.queryByText('groups.form.noCustomersFound')).toBeNull()
    red.clientes.mockImplementation(servidor)
    fireEvent.click(reintentar)
    expect(await opcion('Vieja 1')).toBeInTheDocument()
    buscar('nadie')
    expect(await screen.findByText('groups.form.noCustomersFound')).toBeInTheDocument()
  })
})

it('si el grupo se creó pero falló meter a la gente, «Crear Grupo» otra vez sigue con ése', async () => {
  await nuevo()
  buscar('vieja')
  fireEvent.click(await opcion('Vieja 1'))
  const crearOk = red.post.getMockImplementation()
  red.post.mockImplementation(async (url: string) => {
    if (url.endsWith('/assign')) throw new Error('caída')
    return { data: { id: 'g2', name: 'Zafiro' } }
  })
  guardar()
  await waitFor(() => expect(enviado('assign')).toHaveLength(1))
  red.post.mockImplementation(crearOk ?? (async () => ({ data: { id: 'g2' } })))
  await waitFor(() => expect(document.querySelector('form button[type=submit]')).toBeEnabled())
  guardar()
  await waitFor(() => expect(enviado('assign')).toHaveLength(2))
  expect(red.post.mock.calls.filter(([url]) => url.endsWith('/customer-groups'))).toHaveLength(1)
  expect(red.put.mock.calls[0][0]).toContain('/customer-groups/g2')
})

it('con más de 100 que coinciden, «Cargar más» llega a la última', async () => {
  await nuevo()
  await opcion('Reciente 1')
  screen.getByRole('button', { name: 'infiniteScroll.loadMore' }).focus()
  await userEvent.keyboard('{Enter}')
  const vieja = await opcion('Vieja 1')
  expect(screen.queryByText(/customersSelected/)).toBeNull() // Enter ahí no marca al resaltado
  fireEvent.click(vieja)
  expect(screen.queryByRole('button', { name: 'infiniteScroll.loadMore' })).toBeNull()
  buscar('nadie')
  await screen.findByText('groups.form.noCustomersFound')
  red.clientes.mockImplementation(() => new Promise(() => {}))
  buscar('vieja')
  expect(screen.queryByText('groups.form.noCustomersFound')).toBeNull()
  await waitFor(() => expect(red.clientes.mock.lastCall![0].search).toBe('vieja'))
  expect(screen.queryByText('groups.form.noCustomersFound')).toBeNull()
})

describe('Editar un grupo de más de 100', () => {
  beforeEach(() => {
    TODOS = [...crear(120, 'Socia', true), ...crear(3, 'Otra')]
  })

  it('una socia que no bajó sale marcada al buscarla, y se puede quitar', async () => {
    await editar()
    expect(screen.getByText('groups.form.customersSelected {"count":120}')).toBeInTheDocument()
    expect(screen.getByText('groups.form.andMore {"count":20}')).toBeInTheDocument()
    buscar('socia 115')
    const socia = await opcion('Socia 115')
    expect(marcada(socia)).toBe(true)
    fireEvent.click(socia)
    expect(marcada(await opcion('Socia 115'))).toBe(false)
    buscar('otra 2')
    fireEvent.click(await opcion('Otra 2'))
    expect(screen.getByText('groups.form.customersSelected {"count":120}')).toBeInTheDocument()
    guardar()
    await waitFor(() => expect(enviado('remove')).toEqual([['Socia115']]))
    expect(enviado('assign')).toEqual([['Otra2']])
  })

  it('si un guardado se queda a medias, corregir y guardar otra vez deja el grupo como se ve', async () => {
    await editar()
    for (const n of [1, 2]) {
      buscar(`otra ${n}`)
      fireEvent.click(await opcion(`Otra ${n}`))
    }
    buscar('socia 115')
    fireEvent.click(await opcion('Socia 115'))
    red.post.mockImplementation(async (url: string) => {
      if (url.endsWith('/remove')) throw new Error('caída') // las altas ya entraron
      return { data: {} }
    })
    guardar()
    await waitFor(() => expect(enviado('remove')).toHaveLength(1))
    red.post.mockClear().mockResolvedValue({ data: {} })
    buscar('otra 1')
    fireEvent.click(await opcion('Otra 1')) // se arrepiente de una que ya entró
    guardar()
    await waitFor(() => expect(enviado('remove')).toEqual([['Otra1', 'Socia115']]))
    expect(enviado('assign')).toEqual([['Otra2']])
  })

  it('marcar y desmarcar lo deja como estaba: no se manda nada', async () => {
    await editar()
    buscar('socia 115')
    fireEvent.click(await opcion('Socia 115'))
    fireEvent.click(await opcion('Socia 115'))
    guardar()
    await waitFor(() => expect(red.put).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect([...enviado('assign'), ...enviado('remove')]).toEqual([])
  })

  it('si el guardado no llegó a mover a nadie, repetirlo no manda a quien quedó como estaba', async () => {
    await editar()
    buscar('socia 115')
    fireEvent.click(await opcion('Socia 115'))
    fireEvent.click(await opcion('Socia 115'))
    red.put.mockRejectedValueOnce(new Error('ese nombre ya existe'))
    guardar()
    await waitFor(() => expect(red.put).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(document.querySelector('form button[type=submit]')).toBeEnabled())
    guardar()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect([...enviado('assign'), ...enviado('remove')]).toEqual([])
  })

  it('una lectura de antes, que llega al volver a abrir, no se usa', async () => {
    let soltar = () => {}
    const vieja = servidor({ customerGroupId: 'g1', page: '1', pageSize: '100' })
    red.clientes.mockImplementationOnce(() => new Promise(ok => (soltar = () => ok(vieja))))
    pintar()
    const abrir = async () => {
      const fila = (await screen.findByText('Martes')).closest('tr')!
      await userEvent.click(within(fila).getAllByRole('button').slice(-1)[0])
      await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }))
      return screen.findByRole('combobox')
    }
    expect(await abrir()).toBeDisabled() // todavía no se sabe quiénes están
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    TODOS = TODOS.map(c => (c.id === 'Otra1' ? { ...c, customerGroup: { id: 'g1' } } : c))
    await abrir()
    await screen.findByText('groups.form.customersSelected {"count":121}')
    soltar()
    fireEvent.click(screen.getByRole('combobox'))
    buscar('otra 1')
    fireEvent.click(await opcion('Otra 1'))
    guardar()
    await waitFor(() => expect(enviado('remove')).toEqual([['Otra1']]))
  })

  it('al repetir un guardado sólo van a quienes ya se mandó mover o siguen cambiados', async () => {
    await editar()
    buscar('socia 115')
    fireEvent.click(await opcion('Socia 115'))
    buscar('otra 1')
    fireEvent.click(await opcion('Otra 1'))
    red.post.mockRejectedValueOnce(new Error('caída')) // falla el alta: la baja nunca salió
    guardar()
    await waitFor(() => expect(enviado('assign')).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('combobox')).toBeEnabled())
    fireEvent.click(screen.getByRole('combobox'))
    buscar('socia 115')
    fireEvent.click(await opcion('Socia 115'))
    guardar()
    await waitFor(() => expect(enviado('assign')).toEqual([['Otra1'], ['Otra1']]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(enviado('remove')).toEqual([])
  })

  it('después de un guardado a medias, el número es el de lo que se ve', async () => {
    TODOS = [...crear(3, 'Socia', true), ...crear(1, 'Otra')]
    await editar()
    fireEvent.click(await opcion('Otra 1'))
    fireEvent.click(await opcion('Socia 1'))
    red.post.mockImplementation(async (url: string) => {
      if (url.endsWith('/remove')) throw new Error('caída')
      TODOS = TODOS.map(c => (c.id === 'Otra1' ? { ...c, customerGroup: { id: 'g1' } } : c))
      return { data: {} }
    })
    guardar()
    await waitFor(() => expect(enviado('remove')).toHaveLength(1))
    expect(screen.getByText('groups.form.customersSelected {"count":3}')).toBeInTheDocument()
    fireEvent.click(await opcion('Otra 1'))
    expect(await screen.findByText('groups.form.customersSelected {"count":2}')).toBeInTheDocument()
  })

  it('sin poder leer quiénes están, lo dice, no inventa un número ni deja elegir', async () => {
    red.clientes.mockImplementation(q => (q.customerGroupId ? Promise.reject(new Error('caída')) : servidor(q)))
    pintar()
    const fila = (await screen.findByText('Martes')).closest('tr')!
    await userEvent.click(within(fila).getAllByRole('button').slice(-1)[0])
    await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }))
    expect(await screen.findByRole('button', { name: 'retry' })).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toBeDisabled()
    expect(screen.queryByText(/customersSelected/)).toBeNull()
  })

  it('al volver a editar no usa la copia de antes de guardar', async () => {
    await editar()
    buscar('otra 1')
    fireEvent.click(await opcion('Otra 1'))
    red.post.mockImplementation(async () => {
      TODOS = TODOS.map(c => (c.id === 'Otra1' ? { ...c, customerGroup: { id: 'g1' } } : c))
      return { data: {} }
    })
    guardar()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const fila = screen.getByText('Martes').closest('tr')!
    await userEvent.click(within(fila).getAllByRole('button').slice(-1)[0])
    await userEvent.click(await screen.findByRole('menuitem', { name: /edit/i }))
    expect(await screen.findByText('groups.form.customersSelected {"count":121}')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('combobox'))
    buscar('otra 1')
    expect(marcada(await opcion('Otra 1'))).toBe(true)
  })

  it('más de 100 cambios se mandan en partes de 100, que es lo que acepta el SERVIDOR', async () => {
    TODOS = [...crear(1, 'Socia', true), ...crear(101, 'Otra')]
    await editar()
    await opcion('Otra 1')
    // Las filas se buscan una vez: buscarlas por rol en cada toque recorre toda la pantalla y tardaba más de 30 s en la nube.
    const filas = new Map(screen.getAllByRole('option').map(o => [o.querySelector('span')?.textContent, o]))
    for (let i = 1; i <= 99; i++) fireEvent.click(filas.get(`Otra ${i}`)!)
    for (const n of [100, 101]) {
      buscar(`otra ${n}`)
      fireEvent.click(await opcion(`Otra ${n}`))
    }
    guardar()
    await waitFor(() => expect(enviado('assign').map(ids => ids.length)).toEqual([100, 1]))
  }, 30_000)
})
