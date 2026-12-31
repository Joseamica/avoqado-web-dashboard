/**
 * Con más de 200 gastos en el mes se llega a todos, y las tarjetas suman todos (hz:5c5a6715:D5). Antes se veían 200 y se sumaban 200, sin decirlo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

import api from '@/api'
import Expenses from './Expenses'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, d?: Record<string, unknown>) => (d && 'total' in d ? `${k} ${d.loaded}/${d.total}` : k), i18n: { language: 'es' } }),
}))
vi.mock('@/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

const gasto = (id: string) => ({ id, proveedorNombre: `Proveedor ${id}`, proveedorRfc: 'AAA010101AAA', paymentStatus: 'UNPAID', totalCents: 100, ivaCents: 0, deducible: true })
const RESUMEN = { count: 3, totalCents: 987_654_00, ivaCents: 0, deducibleCents: 0 }
const pagina = (ids: string[], nextCursor?: string | null, cambios: { count?: number; rfc?: string } = {}) => ({
  data: {
    needsFiscalSetup: false,
    rfc: cambios.rfc ?? 'EKU9003173C9',
    expenses: ids.map(gasto),
    summary: { ...RESUMEN, count: cambios.count ?? RESUMEN.count },
    nextCursor,
  },
})
const pedidos = () => vi.mocked(api.get).mock.calls.map(c => (c[1]?.params as { cursor?: string }).cursor)
const cargarMas = () => screen.findByRole('button', { name: 'infiniteScroll.loadMore' })

// jsdom no lo trae. `alBajar` = el dueño llegó al final de la lista.
let alBajar: () => void
beforeEach(() => {
  vi.mocked(api.get).mockReset()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (e: Array<{ isIntersecting: boolean }>) => void) {
        alBajar = () => cb([{ isIntersecting: true }])
      }
      observe() {}
      disconnect() {}
    },
  )
})

let cliente: QueryClient
async function abrir() {
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter>
        <Expenses />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Proveedor a')
  return userEvent.setup()
}

it('dice cuántos faltan, trae los demás y deja marcar pagado el último', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b'], 'c1')).mockResolvedValueOnce(pagina(['c'], null))
  const user = await abrir()
  expect(screen.getByText('infiniteScroll.showingOf 2/3')).toBeInTheDocument()
  expect(screen.getByText('$987,654.00')).toBeInTheDocument() // de las 3, aunque sólo se vean 2
  await user.click(await cargarMas())
  await screen.findByText('Proveedor c')
  expect(pedidos()).toEqual([undefined, 'c1'])
  expect(screen.getAllByRole('button', { name: 'expenses.markPaid' })).toHaveLength(3)
  expect(screen.getByText('infiniteScroll.showingOf 3/3')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'infiniteScroll.loadMore' })).not.toBeInTheDocument()
})

it('si una página falla, lo que ya se veía sigue, no la pide sola y «Cargar más» pide esa misma', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b'], 'c1')).mockRejectedValueOnce(new Error('500')).mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce(pagina(['c'], null))
  const user = await abrir()
  alBajar()
  expect(await screen.findByText('loadFailure.partial', {}, { timeout: 4000 })).toBeInTheDocument() // tras un reintento solo
  expect(screen.getByText('Proveedor a')).toBeInTheDocument()
  expect(api.get).toHaveBeenCalledTimes(3)
  await user.click(await cargarMas())
  await screen.findByText('Proveedor c')
  expect(pedidos()).toEqual([undefined, 'c1', 'c1', 'c1'])
  await waitFor(() => expect(screen.queryByText('loadFailure.partial')).not.toBeInTheDocument())
})

it('con un SERVIDOR de antes (sin nextCursor) no ofrece más', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b'], undefined, { count: 2 }))
  await abrir()
  expect(screen.queryByRole('button', { name: 'infiniteScroll.loadMore' })).not.toBeInTheDocument()
})

it('mientras se relee la lista tras un pago no deja pedir otra página: cancelaría esa relectura', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b'], 'c1'))
  await abrir()
  let soltar!: (v: unknown) => void
  vi.mocked(api.get).mockReturnValueOnce(new Promise(r => (soltar = r)))
  void cliente.invalidateQueries()
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('button', { name: 'infiniteScroll.loadMore' })).not.toBeInTheDocument()
  soltar(pagina(['a2', 'b'], 'c1'))
  await screen.findByText('Proveedor a2')
})

it('si entró una factura más nueva mientras bajaba, «Cargar más» vuelve a leer y aparece', async () => {
  vi.mocked(api.get)
    .mockResolvedValueOnce(pagina(['a', 'b'], 'c1'))
    .mockResolvedValueOnce(pagina(['c'], null, { count: 4 }))
    .mockResolvedValueOnce(pagina(['nueva', 'a'], 'c2', { count: 4 }))
    .mockResolvedValueOnce(pagina(['b', 'c'], null, { count: 4 }))
  const user = await abrir()
  alBajar()
  await screen.findByText('Proveedor c')
  expect(screen.getByText('infiniteScroll.showingOf 3/4')).toBeInTheDocument()
  await user.click(await cargarMas())
  await screen.findByText('Proveedor nueva')
  expect(screen.getByText('infiniteScroll.showingOf 4/4')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'infiniteScroll.loadMore' })).not.toBeInTheDocument()
})

it('si cambian el RFC a media lista, no mezcla facturas de los dos', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b'], 'c1')).mockResolvedValueOnce(pagina(['z'], null, { count: 5, rfc: 'OTRO010101AAA' }))
  await abrir()
  alBajar()
  await screen.findByText('Proveedor z')
  expect(screen.queryByText('Proveedor a')).not.toBeInTheDocument()
  expect(await cargarMas()).toBeInTheDocument()
})

it('si con el RFC nuevo aún no se ve ninguna, no dice que el mes está vacío: ofrece volver a leer', async () => {
  vi.mocked(api.get)
    .mockResolvedValueOnce(pagina(['a', 'b'], 'c1'))
    .mockResolvedValueOnce(pagina([], null, { count: 1, rfc: 'OTRO010101AAA' }))
    .mockResolvedValueOnce(pagina(['z'], null, { count: 1, rfc: 'OTRO010101AAA' }))
  const user = await abrir()
  alBajar()
  await screen.findByText('infiniteScroll.showingOf 0/1')
  expect(screen.queryByText('expenses.emptyTitle')).not.toBeInTheDocument()
  await user.click(await cargarMas())
  expect(await screen.findByText('Proveedor z')).toBeInTheDocument()
})

it('un «bajar» que llega justo al empezar la relectura no la cancela', async () => {
  vi.mocked(api.get)
    .mockResolvedValueOnce(pagina(['a', 'b'], 'c1'))
    .mockResolvedValueOnce(pagina(['a2', 'b'], 'c1'))
    .mockResolvedValue(pagina(['c'], null))
  await abrir()
  void cliente.invalidateQueries()
  alBajar() // la pantalla todavía no se entera de que se está releyendo
  expect(await screen.findByText('Proveedor a2')).toBeInTheDocument()
  expect(screen.queryByText('Proveedor a')).not.toBeInTheDocument()
})

it('🔴 si se guardó un gasto y la lista todavía es la de antes, dice «Actualizando…»', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a'], null)).mockReturnValue(new Promise(() => {}))
  await abrir()
  act(() => void cliente.invalidateQueries({ queryKey: ['expenses'] }))
  expect(await screen.findByText('updating', {}, { timeout: 2000 })).toBeInTheDocument()
})
