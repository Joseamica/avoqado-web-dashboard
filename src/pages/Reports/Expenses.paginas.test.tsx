/**
 * Con más de 200 gastos en el mes se llega a todos, y las tarjetas suman todos (hz:5c5a6715:D5). Antes se veían 200 y se sumaban 200, sin decirlo.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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
const pagina = (ids: string[], nextCursor?: string | null) => ({
  data: { needsFiscalSetup: false, rfc: 'EKU9003173C9', expenses: ids.map(gasto), summary: RESUMEN, nextCursor },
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

async function abrir() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b'], 'c1')).mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce(pagina(['c'], null))
  const user = await abrir()
  alBajar()
  expect(await screen.findByText('loadFailure.partial')).toBeInTheDocument()
  expect(screen.getByText('Proveedor a')).toBeInTheDocument()
  expect(api.get).toHaveBeenCalledTimes(2)
  await user.click(await cargarMas())
  await screen.findByText('Proveedor c')
  expect(pedidos()).toEqual([undefined, 'c1', 'c1'])
  await waitFor(() => expect(screen.queryByText('loadFailure.partial')).not.toBeInTheDocument())
})

it('con un SERVIDOR de antes (sin nextCursor) no ofrece más', async () => {
  vi.mocked(api.get).mockResolvedValueOnce(pagina(['a', 'b']))
  await abrir()
  expect(screen.queryByRole('button', { name: 'infiniteScroll.loadMore' })).not.toBeInTheDocument()
})
