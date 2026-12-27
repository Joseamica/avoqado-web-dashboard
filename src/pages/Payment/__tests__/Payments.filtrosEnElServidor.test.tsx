/**
 * hz:fe08a09c:D1: en Pagos, Subtotal, Propina, Total, «Internacional», la marca y la pestaña sólo filtraban en el navegador las filas
 * ya cargadas. Las tarjetas sí los respetaban; la tabla, su «N de M» y el archivo traían otros pagos.
 * Aquí: los tres le piden lo mismo al SERVIDOR. Que el SERVIDOR traiga los pagos correctos se prueba allá, contra Postgres.
 * Sólo se finge la red (`@/api`) y lo que necesita una sesión.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import Payments from '../Payments'

type Params = Record<string, string | number | undefined>
const m = vi.hoisted(() => ({
  pedidas: [] as Array<{ url: string; params: Params }>,
  cuerpos: [] as Array<{ filters: Params }>,
  /** Los cobros del negocio, del más nuevo al más viejo, si la prueba necesita varias páginas. */
  cobros: null as null | Array<{ id: string; createdAt: string }>,
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  venue: { id: 'v1', name: 'Un negocio', slug: 'mi-negocio', timezone: 'America/Mexico_City', currency: 'MXN', features: [], modules: [] },
}))

const pago = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  amount: 40,
  tipAmount: 0,
  method: 'CASH',
  source: 'POS',
  status: 'COMPLETED',
  type: 'REGULAR',
  createdAt: '2026-12-01T18:00:00.000Z',
  updatedAt: '2026-12-01T18:00:00.000Z',
  ...extra,
})

vi.mock('@/api', () => {
  const get = async (url: string, config?: { params?: Params }) => {
    const params = config?.params ?? {}
    m.pedidas.push({ url, params })
    if (url.endsWith('/payments/summary')) {
      // Cuenta lo mismo que la lista: si no cuadran, la pantalla lee los dos otra vez.
      const count = m.cobros?.length || 7
      const groups = [{ status: 'COMPLETED', type: 'REGULAR', count, amount: 120, tipAmount: 0 }]
      return { data: { data: { groups, filteredGroups: groups, total: count, filteredTotal: count } } }
    }
    if (url.endsWith('/payments/filter-options'))
      return { data: { data: { merchantAccounts: [], methods: [], sources: [], waiters: [], cardBrands: ['VISA'], devices: [] } } }
    // El SERVIDOR ya filtró: la tabla enseña lo que él manda, sin volver a quitar nada (aquí, a propósito, filas que el navegador quitaba).
    if (url.endsWith('/payments') && m.cobros) {
      const caben = m.cobros.filter(c => !params.endDate || c.createdAt <= params.endDate)
      const desde = (Number(params.page) - 1) * Number(params.pageSize)
      return { data: { data: caben.slice(desde, desde + Number(params.pageSize)), meta: { total: caben.length } } }
    }
    if (url.endsWith('/payments')) return { data: { data: [pago('p1'), pago('p2'), pago('p3')], meta: { total: 7 } } }
    return { data: { data: [] } }
  }
  const post = async (url: string, cuerpo?: unknown) => {
    // Las comisiones de las filas también se leen con un POST: aquí sólo cuenta el exporte.
    if (url.endsWith('/exports/cobros')) m.cuerpos.push(cuerpo as { filters: Params })
    return { data: { data: {} } }
  }
  return { default: { get, post, put: post, patch: post, delete: post } }
})
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', fullBasePath: '/venues/mi-negocio', venue: m.venue }),
}))
vi.mock('@/context/SocketContext', () => {
  const nada = () => {}
  return { useSocket: () => ({ socket: { on: nada, off: nada }, isConnected: true, joinVenueRoom: nada, leaveVenueRoom: nada }) }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', role: 'OWNER', venues: [] },
    staffInfo: { role: 'OWNER' },
    activeVenue: m.venue,
    allVenues: [],
    checkFeatureAccess: () => true,
  }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER', getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true }),
  useVenueTier: () => ({ hasFeatureAccess: () => true }),
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null, default: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }),
  Trans: () => null,
  initReactI18next: { type: '3rdParty', init: () => undefined },
}))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Element.prototype.scrollIntoView = () => {}
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    disconnect() {}
  },
)

vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 10_000 })

const pedidasA = (fin: string) => m.pedidas.filter(p => p.url.endsWith(fin)).map(p => p.params)
const ultima = (fin: string) => pedidasA(fin).slice(-1)[0]
/** La pastilla a la vista, no su copia escondida para medir. (Por selector: `getAllByRole` tarda segundos con la tabla pintada.) */
const pastilla = (texto: string) =>
  [...document.querySelectorAll('button')].find(b => b.textContent === texto && !b.closest('[aria-hidden="true"]'))!

/** Aplica y espera a que la ventanita se cierre: al cerrarse devuelve el foco, y eso cerraría la siguiente. */
async function aplicar() {
  fireEvent.click(screen.getByText('Aplicar'))
  await waitFor(() => expect(screen.queryByText('Aplicar')).toBeNull())
  await act(() => new Promise<void>(listo => setTimeout(listo, 50)))
}
async function importe(columna: string, valor: string) {
  fireEvent.click(pastilla(columna))
  fireEvent.change(await screen.findByPlaceholderText('0.00'), { target: { value: valor } })
  await aplicar()
}
async function casilla(columna: string, opcion: string) {
  fireEvent.click(pastilla(columna))
  fireEvent.click(await screen.findByLabelText(opcion))
  await aplicar()
}

beforeEach(() => {
  m.cobros = null
  m.pedidas = []
  m.cuerpos = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/payments']}>
        <Payments />
      </MemoryRouter>
    </QueryClientProvider>,
  )
})
afterEach(cleanup)

it('sin filtros, la lista no manda ninguno (tampoco la pestaña «Todas»)', async () => {
  await waitFor(() => expect(ultima('/payments')).toBeDefined())
  expect(Object.keys(ultima('/payments')!).sort()).toEqual(['endDate', 'page', 'pageSize', 'responseMode', 'startDate'])
})

it('importes, internacional, marca y pestaña llegan iguales a la lista y al archivo; al resumen, sin la pestaña', async () => {
  await waitFor(() => expect(document.body.textContent).toMatch(/filters\.showing 3 filters\.of 7/))

  await importe('columns.subtotal', '99.5')
  await importe('columns.tip', '0')
  await importe('columns.total', '110.25')
  await casilla('Internacional', 'Sí')
  await casilla('Marca', 'Visa')
  fireEvent.click(screen.getByRole('button', { name: /^statusTabs\.completed/ }))

  const filtros = {
    subtotalOp: 'gt',
    subtotalValue: '99.5',
    tipOp: 'gt',
    tipValue: '0',
    totalOp: 'gt',
    totalValue: '110.25',
    international: 'yes',
    cardBrands: 'VISA',
  }
  await waitFor(() => expect(ultima('/payments')).toMatchObject({ ...filtros, statusTab: 'completed', page: 1 }))
  expect(ultima('/payments/summary')).toMatchObject(filtros)
  expect(pedidasA('/payments/summary').some(p => 'statusTab' in p)).toBe(false)
  // La tabla enseña lo que mandó el SERVIDOR: el navegador ya no quita filas por su cuenta.
  await waitFor(() => expect(document.body.textContent).toMatch(/filters\.showing 3 filters\.of 7/))

  fireEvent.click(screen.getByRole('button', { name: 'export.button' }))
  const enviar = await screen.findByRole('button', { name: 'Exportar' })
  const dialogo = screen.getByRole('dialog').textContent
  for (const dicho of ['$99.50', '$110.25', '$0.00', 'Visa', 'statusTabs.completed', 'Sí']) expect(dialogo).toContain(dicho)
  fireEvent.click(enviar)
  await waitFor(() => expect(m.cuerpos).toHaveLength(1))
  expect(m.cuerpos[0].filters).toMatchObject({ ...filtros, statusTab: 'completed' })
})

it('si la pestaña trae una lista más nueva que las tarjetas, éstas se releen también, una sola vez', async () => {
  await waitFor(() => expect(document.body.textContent).toMatch(/filters\.showing 3 filters\.of 7/))
  await waitFor(() => expect(screen.getByRole('button', { name: /^statusTabs\.all/ }).textContent).toBe('statusTabs.all7'))
  const antes = pedidasA('/payments/summary').length
  const ahora = Date.now.bind(Date)
  const reloj = vi.spyOn(Date, 'now').mockImplementation(() => ahora() + 5_000)
  try {
    fireEvent.click(screen.getByRole('button', { name: /^statusTabs\.completed/ }))
    await waitFor(() => expect(ultima('/payments')).toMatchObject({ statusTab: 'completed' }))
    await waitFor(() => expect(pedidasA('/payments/summary')).toHaveLength(antes + 1))
    await act(() => new Promise<void>(listo => setTimeout(listo, 300)))
    expect(pedidasA('/payments/summary')).toHaveLength(antes + 1)
  } finally {
    reloj.mockRestore()
  }
})

it('🔴 entra un cobro mientras se baja: la página 2 sigue donde quedó la 1 y ninguno sale dos veces', async () => {
  cleanup()
  const cobro = (i: number) => pago(`p${i}`, { createdAt: new Date(Date.UTC(2026, 11, 1, 12, 0, i)).toISOString() })
  m.cobros = Array.from({ length: 101 }, (_, i) => cobro(101 - i))
  m.pedidas = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/payments']}>
        <Payments />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const cargarMas = await screen.findByText('Cargar más')
  await waitFor(() => expect(pedidasA('/payments/summary')).toHaveLength(1))
  m.cobros.unshift(cobro(102))
  const ahora = Date.now.bind(Date)
  const reloj = vi.spyOn(Date, 'now').mockImplementation(() => ahora() + 5_000)
  fireEvent.click(cargarMas)
  await waitFor(() => expect(document.querySelectorAll('tbody tr')).toHaveLength(101))
  await act(() => new Promise<void>(listo => setTimeout(listo, 300)))
  reloj.mockRestore()
  expect(pedidasA('/payments/summary')).toHaveLength(1) // releídas aquí dirían 102 sobre una tabla de 101
  const paginas = client.getQueriesData<{ pages: Array<{ data: Array<{ id: string }> }> }>({ queryKey: ['payments-infinite'] })[0][1]!.pages
  const ids = paginas.flatMap(p => p.data.map(c => c.id))
  expect(new Set(ids).size).toBe(101)
  expect(ids).not.toContain('p102') // es de después: sale al releer, igual que si hubiera bajado un segundo antes
})
