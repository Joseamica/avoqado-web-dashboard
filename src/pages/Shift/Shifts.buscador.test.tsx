/**
 * hz:fefe1a4f:D8. La lista de cortes viene del SERVIDOR de 20 en 20 y el buscador sólo miraba los 20 que ya habían bajado: los cortes
 * de una cajera que estaban más atrás salían como «Sin resultados».
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Pedido = { page: number; pageSize: number; search?: string }
const m = vi.hoisted(() => ({ get: vi.fn(), sucursal: 'v1', socket: {} as Record<string, (e: Record<string, unknown>) => void> }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init() {} },
}))
vi.mock('@/api', () => ({ default: { get: m.get } }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => false }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.sucursal }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ checkFeatureAccess: () => false }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: (s: string) => s, formatDate: (s: string) => s, venueTimezoneShort: 'CST' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => ({ dismiss: () => {} }) }) }))
vi.mock('@/hooks/use-shift-socket-events', () => ({
  useShiftSocketEvents: (_v: string, cb: Record<string, (e: Record<string, unknown>) => void>) => {
    m.socket = cb
  },
}))
vi.mock('@/hooks/use-payment-socket-events', () => ({ usePaymentSocketEvents: () => {} }))
vi.mock('./components/CashDrawerSection', () => ({ CashDrawerSection: () => null }))

import Shifts from './Shifts'

// La tabla enseña los últimos 8 caracteres del ID: con eso se reconoce cada corte.
const TODOS: Record<string, Array<{ id: string; quien: string }>> = {
  v1: [
    ...Array.from({ length: 44 }, (_, i) => ({ id: `beto-${String(i + 1).padStart(3, '0')}`, quien: 'Beto' })),
    { id: 'lupi-045', quien: 'Lupita' },
  ],
  v2: [{ id: 'otra-001', quien: 'Ajena' }],
}
/** Como el SERVIDOR: primero busca en todos y luego corta la página. */
const servidor = async (url: string, { params }: { params: Pedido }) => {
  const { page, pageSize, search } = params
  const salen = TODOS[url.split('/')[5]].filter(c => c.quien.toLowerCase().includes((search ?? '').toLowerCase()))
  return {
    data: {
      data: salen.slice((page - 1) * pageSize, page * pageSize).map(c => ({
        id: c.id,
        staff: { firstName: c.quien, lastName: '' },
        startTime: '2026-12-02T14:00:00.000Z',
        endTime: '2026-12-02T22:00:00.000Z',
        totalSales: 100,
        totalTips: 0,
      })),
      meta: { totalCount: salen.length },
    },
  }
}
const pedidos = () => m.get.mock.calls.map(([, c]) => c.params as Pedido)
const buscador = () => screen.getByRole('textbox')
const arbol = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>
      <Shifts />
    </MemoryRouter>
  </QueryClientProvider>
)
const pintar = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { rerender } = render(arbol(client))
  return () => rerender(arbol(client))
}

beforeEach(() => {
  m.sucursal = 'v1'
  m.get.mockReset().mockImplementation(servidor)
})

describe('Cortes de caja: el buscador busca en todos', () => {
  it('encuentra el corte de otra página, sin perder el foco y con una sola petición', async () => {
    pintar()
    await screen.findByText('beto-001')
    await userEvent.type(buscador(), 'lupita')
    expect(await screen.findByText('lupi-045')).toBeInTheDocument()
    expect(screen.queryByText('beto-001')).toBeNull()
    expect(buscador()).toHaveFocus()
    expect(pedidos().filter(p => p.search)).toEqual([{ page: 1, pageSize: 20, search: 'lupita' }])
  })

  it('desde la página 2 busca en la primera, y al borrar vuelven todos', async () => {
    pintar()
    await screen.findByText('beto-001')
    fireEvent.click(screen.getByRole('button', { name: /next|siguiente/i }))
    await screen.findByText('beto-021')
    fireEvent.change(buscador(), { target: { value: 'Lupita' } })
    expect(await screen.findByText('lupi-045')).toBeInTheDocument()
    expect(pedidos()[pedidos().length - 1]).toEqual({ page: 1, pageSize: 20, search: 'Lupita' })
    fireEvent.change(buscador(), { target: { value: '' } })
    expect(await screen.findByText('beto-001')).toBeInTheDocument()
  })

  it('mientras llega la respuesta sigue lo que había, en espera; «sin resultados» sólo si de verdad no hay', async () => {
    pintar()
    await screen.findByText('beto-001')
    let contesta = () => {}
    m.get.mockImplementation(async (u: string, c: { params: Pedido }) => {
      await new Promise<void>(si => (contesta = si))
      return servidor(u, c)
    })
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await waitFor(() => expect(pedidos()[pedidos().length - 1]?.search).toBe('nadie'))
    expect(screen.getByText('beto-001').closest('[aria-busy="true"]')).not.toBeNull()
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    contesta()
    await waitFor(() => expect(screen.queryByText('beto-001')).toBeNull())
    expect(screen.getByText(/no_results|noResults/)).toBeInTheDocument()
  })

  it('con la búsqueda puesta, el aviso en vivo de un corte vuelve a pedir ESA búsqueda', async () => {
    pintar()
    await screen.findByText('beto-001')
    fireEvent.change(buscador(), { target: { value: 'lupita' } })
    await screen.findByText('lupi-045')
    const antes = pedidos().length
    m.socket.onShiftClosed({ staffName: 'Lupita' })
    await waitFor(() => expect(pedidos().length).toBe(antes + 1))
    expect(pedidos()[pedidos().length - 1]?.search).toBe('lupita')
    expect(screen.getByText('lupi-045')).toBeInTheDocument()
  })

  it('si la búsqueda falla lo dice y deja reintentar, no «sin resultados»', async () => {
    pintar()
    await screen.findByText('beto-001')
    m.get.mockRejectedValue(new Error('caída'))
    fireEvent.change(buscador(), { target: { value: 'lupita' } })
    const reintentar = await screen.findByRole('button', { name: /retry|reintentar/i })
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    m.get.mockImplementation(servidor)
    fireEvent.click(reintentar)
    expect(await screen.findByText('lupi-045')).toBeInTheDocument()
  })

  it('al cambiar de sucursal no enseña los cortes de la anterior mientras carga', async () => {
    const otraVez = pintar()
    await screen.findByText('beto-001')
    m.get.mockImplementation(() => new Promise(() => {}))
    m.sucursal = 'v2'
    otraVez()
    await waitFor(() => expect(m.get.mock.lastCall?.[0]).toContain('/v2/'))
    expect(screen.queryByText('beto-001')).toBeNull()
  })

  it('después de una búsqueda sin resultados, la siguiente no dice «sin resultados» mientras llega', async () => {
    pintar()
    await screen.findByText('beto-001')
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await screen.findByText(/no_results|noResults/)
    m.get.mockImplementation(() => new Promise(() => {}))
    fireEvent.change(buscador(), { target: { value: 'lupita' } })
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    await waitFor(() => expect(pedidos()[pedidos().length - 1]?.search).toBe('lupita'))
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
    expect(buscador()).toBeInTheDocument()
  })

  it('con la búsqueda en camino, «Siguiente» no pide una página de la lista anterior', async () => {
    pintar()
    await screen.findByText('beto-001')
    fireEvent.change(buscador(), { target: { value: 'lupita' } })
    fireEvent.click(screen.getByRole('button', { name: /next|siguiente/i }))
    await screen.findByText('lupi-045')
    expect(pedidos().filter(p => p.search)).toEqual([{ page: 1, pageSize: 20, search: 'lupita' }])
  })

  it('una búsqueda repetida que antes salió vacía no dice «sin resultados» mientras se vuelve a leer', async () => {
    pintar()
    await screen.findByText('beto-001')
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await screen.findByText(/no_results|noResults/)
    fireEvent.change(buscador(), { target: { value: '' } })
    await screen.findByText('beto-001')
    m.get.mockImplementation(() => new Promise(() => {}))
    fireEvent.change(buscador(), { target: { value: 'nadie' } })
    await waitFor(() => expect(pedidos().filter(p => p.search === 'nadie')).toHaveLength(2))
    expect(screen.queryByText(/no_results|noResults/)).toBeNull()
  })
})
