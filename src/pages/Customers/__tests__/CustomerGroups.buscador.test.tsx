import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CustomerGroups from '../CustomerGroups'

/**
 * hz:fefe1a4f:D7. La lista viene del SERVIDOR de 20 en 20 y el buscador sólo miraba los 20 que ya habían bajado: un grupo de otra
 * página salía como «Sin resultados».
 */
const { grupos, sucursal } = vi.hoisted(() => ({ grupos: vi.fn(), sucursal: { id: 'v1' } }))
// Se simula la red, no `customer.service`: con el servicio simulado estas pruebas pasaban y la petición real salía sin la búsqueda.
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      const { pathname, searchParams: q } = new URL(url, 'http://x')
      const [, venueId, recurso] = pathname.match(/^\/api\/v1\/dashboard\/venues\/([^/]+)\/(.+)$/)!
      if (recurso !== 'customer-groups') throw new Error(`petición de más: ${url}`)
      const search = q.get('search')
      return {
        data: await grupos(venueId, {
          page: Number(q.get('page')),
          pageSize: Number(q.get('pageSize')),
          ...(search !== null && { search }),
        }),
      }
    },
  },
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init() {} },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: sucursal.id }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

type Pedido = { page: number; pageSize: number; search?: string }
const TODOS: Record<string, string[]> = {
  v1: [...Array.from({ length: 44 }, (_, i) => `Grupo ${i + 1}`), 'Zafiro'],
  v2: ['Sólo de la otra'],
}
/** Como el SERVIDOR: primero busca en todos y luego corta la página. */
const servidor = async (venueId: string, { page, pageSize, search }: Pedido) => {
  const salen = TODOS[venueId].filter(n => n.toLowerCase().includes((search ?? '').toLowerCase()))
  return {
    data: salen
      .slice((page - 1) * pageSize, page * pageSize)
      .map(name => ({ id: name, name, color: '#ef4444', active: true, customerCount: 0 })),
    meta: { totalCount: salen.length },
  }
}
const pedidos = () => grupos.mock.calls.map(([, p]) => p as Pedido)
const buscador = () => screen.getByRole('textbox')
const arbol = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>
      <CustomerGroups />
    </MemoryRouter>
  </QueryClientProvider>
)
const pintar = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { rerender } = render(arbol(client))
  return () => rerender(arbol(client))
}

beforeEach(() => {
  sucursal.id = 'v1'
  grupos.mockReset().mockImplementation(servidor)
})

describe('Grupos de clientes: el buscador busca en todos', () => {
  it('encuentra un grupo de otra página, sin perder el foco y con una sola petición', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    expect(screen.queryByText('Zafiro')).toBeNull()
    await userEvent.type(buscador(), 'zafiro')
    expect(await screen.findByText('Zafiro')).toBeInTheDocument()
    expect(screen.queryByText('Grupo 1')).toBeNull()
    expect(buscador()).toHaveFocus()
    expect(buscador()).toHaveValue('zafiro')
    expect(pedidos().filter(p => p.search)).toEqual([{ page: 1, pageSize: 20, search: 'zafiro' }])
  })

  it('desde la página 2 busca en la primera, y al borrar vuelven todos', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    fireEvent.click(screen.getByRole('button', { name: /next|siguiente/i }))
    await screen.findByText('Grupo 21')
    fireEvent.change(buscador(), { target: { value: 'Zafiro' } })
    expect(await screen.findByText('Zafiro')).toBeInTheDocument()
    expect(pedidos().slice(-1)[0]).toEqual({ page: 1, pageSize: 20, search: 'Zafiro' })
    fireEvent.change(buscador(), { target: { value: '' } })
    expect(await screen.findByText('Grupo 1')).toBeInTheDocument()
  })

  it('mientras llega la respuesta sigue lo que había, marcado como en espera; y «sin resultados» sólo si de verdad no hay', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    let contesta = () => {}
    grupos.mockImplementation(async (v: string, p: Pedido) => {
      await new Promise<void>(si => (contesta = si))
      return servidor(v, p)
    })
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await waitFor(() => expect(pedidos().slice(-1)[0]?.search).toBe('nadie'))
    expect(screen.getByText('Grupo 1').closest('[aria-busy="true"]')).not.toBeNull()
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    contesta()
    await waitFor(() => expect(screen.queryByText('Grupo 1')).toBeNull())
    expect(screen.getByText(/no_results|noResults/)).toBeInTheDocument()
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  })

  it('si la búsqueda falla lo dice y deja reintentar, no «sin resultados»', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    grupos.mockRejectedValue(new Error('caída'))
    fireEvent.change(buscador(), { target: { value: 'Zafiro' } })
    const reintentar = await screen.findByRole('button', { name: /retry|reintentar/i })
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    grupos.mockImplementation(servidor)
    fireEvent.click(reintentar)
    expect(await screen.findByText('Zafiro')).toBeInTheDocument()
  })

  it('al cambiar de sucursal no enseña los grupos de la anterior mientras carga', async () => {
    const otraVez = pintar()
    await screen.findByText('Grupo 1')
    grupos.mockImplementation(() => new Promise(() => {}))
    sucursal.id = 'v2'
    otraVez()
    await waitFor(() => expect(grupos.mock.calls.slice(-1)[0]?.[0]).toBe('v2'))
    expect(screen.queryByText('Grupo 1')).toBeNull()
  })

  it('después de una búsqueda sin resultados, la siguiente no dice «sin resultados» mientras llega', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await screen.findByText(/no_results|noResults/)
    grupos.mockImplementation(() => new Promise(() => {}))
    fireEvent.change(buscador(), { target: { value: 'zafiro' } })
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    await waitFor(() => expect(pedidos().slice(-1)[0].search).toBe('zafiro'))
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
  })

  it('con la búsqueda en camino, «Siguiente» no pide una página de la lista anterior', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    fireEvent.change(buscador(), { target: { value: 'zafiro' } })
    fireEvent.click(screen.getByRole('button', { name: /next|siguiente/i }))
    await screen.findByText('Zafiro')
    expect(pedidos().filter(p => p.search)).toEqual([{ page: 1, pageSize: 20, search: 'zafiro' }])
  })

  it('una búsqueda repetida que antes salió vacía no dice «sin resultados» mientras se vuelve a leer', async () => {
    pintar()
    await screen.findByText('Grupo 1')
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await screen.findByText(/no_results|noResults/)
    fireEvent.change(buscador(), { target: { value: '' } })
    await screen.findByText('Grupo 1')
    grupos.mockImplementation(() => new Promise(() => {}))
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await waitFor(() => expect(pedidos().filter(p => p.search === 'nadie')).toHaveLength(2))
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
  })
})
