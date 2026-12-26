/**
 * hz:15ec4b14:D3 — Historial de ventas y Transacciones se ponen al día solas cuando el SERVIDOR avisa una venta o un cobro. Escuchaban
 * `updateDashboard`, que nadie manda: el DUEÑO veía los números viejos hasta recargar.
 *
 * La pantalla, la tabla, las fechas y TanStack son de verdad; se fingen la red (`@/api`), el socket y quién mira.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Params = Record<string, string | undefined>
const m = vi.hoisted(() => {
  type Manejador = (e?: unknown) => void
  const venue = {
    id: 'v1',
    name: 'Mi negocio',
    slug: 'mi-negocio',
    organizationId: 'o1',
    role: 'OWNER',
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    modules: [],
    features: [],
  }
  const manejadores: Record<string, Manejador[]> = {}
  return {
    venue,
    /** Cuántas ventas (y cobros) tiene el SERVIDOR ahora. */
    ventas: 1,
    pedidas: [] as Array<{ url: string; params: Params }>,
    /** Mientras no se suelte, las comisiones no contestan. */
    comisiones: null as null | Promise<void>,
    /** Mientras no se suelte, la tabla no contesta. */
    lista: null as null | Promise<void>,
    /** Los avisos de «ya se ve el final de la tabla» que esperan. */
    alFinal: new Set<() => void>(),
    /** Pagos cuya comisión todavía no se calcula. */
    sinComision: [] as string[],
    manejadores,
    socket: {
      on: (evento: string, fn: Manejador) => void (manejadores[evento] ??= []).push(fn),
      off: (evento: string, fn: Manejador) => void (manejadores[evento] = (manejadores[evento] ?? []).filter(f => f !== fn)),
    },
    t: (k: string, o?: unknown) => (typeof o === 'string' ? o : ((o as { defaultValue?: string } | undefined)?.defaultValue ?? k)),
  }
})

vi.mock('@/api', () => {
  const hora = (i: number) => new Date(Date.UTC(2026, 11, 5, 15, i)).toISOString()
  const venta = (i: number) => ({
    id: `o${i}`,
    orderNumber: `ORD-100${i}`,
    status: 'COMPLETED',
    total: 100 * i,
    subtotal: 100 * i,
    tipAmount: 0,
    type: 'DINE_IN',
    paymentStatus: 'PAID',
    createdAt: hora(i),
    updatedAt: hora(i),
    items: [],
    payments: [],
    actions: [],
  })
  const cobro = (i: number) => ({
    id: `p${i}`,
    amount: 100 * i,
    tipAmount: 0,
    method: 'CASH',
    status: 'COMPLETED',
    type: 'REGULAR',
    createdAt: hora(i),
    processedBy: { id: `s${i}`, firstName: `Persona${i}`, lastName: '' },
  })
  // La más nueva primero, como el SERVIDOR.
  const lista = async (fila: (i: number) => unknown, params: Params = {}) => {
    const page = Number(params.page ?? 1)
    const total = m.ventas // lo que había al salir la petición, aunque la respuesta tarde
    if (m.lista) await m.lista
    const data = Array.from({ length: total }, (_, i) => fila(total - i)).slice((page - 1) * 100, page * 100)
    return { data, meta: { total, totalPages: Math.ceil(total / 100), page } }
  }
  const get = async (url: string, config?: { params?: Params }) => {
    m.pedidas.push({ url, params: config?.params ?? {} })
    if (/\/orders\/summary$/.test(url)) {
      const n = config?.params?.statuses === 'CANCELLED' ? 0 : m.ventas
      const groups = n ? [{ status: 'COMPLETED', count: n, total: 100 * n, tipAmount: 0 }] : []
      return { data: { data: { groups, filteredGroups: groups, total: n, filteredTotal: n } } }
    }
    if (/\/payments\/summary$/.test(url)) {
      const groups = [{ status: 'COMPLETED', type: 'REGULAR', count: m.ventas, amount: 100 * m.ventas, tipAmount: 0 }]
      return { data: { data: { groups, filteredGroups: groups }, groups, filteredGroups: groups } }
    }
    if (/\/orders\/filter-options$/.test(url))
      return { data: { data: { statuses: [], types: [], hasFastSales: false, tables: [], waiters: [] } } }
    if (/\/payments\/filter-options$/.test(url))
      return { data: { data: { merchantAccounts: [], methods: [], sources: [], waiters: [], cardBrands: [], devices: [] } } }
    if (/\/venues\/v1\/orders$/.test(url)) return { data: await lista(venta, config?.params) }
    if (/\/venues\/v1\/payments$/.test(url)) return { data: await lista(cobro, config?.params) }
    if (/pay-later-aging/.test(url)) return { data: { data: { summary: { total_balance: 0, total_count: 0 } } } }
    return new Promise(() => {})
  }
  const post = async (url: string, cuerpo?: { paymentIds?: string[] }) => {
    m.pedidas.push({ url, params: {} })
    if (!/commission/.test(url)) return new Promise(() => {})
    if (m.comisiones) await m.comisiones
    const data = Object.fromEntries(
      (cuerpo?.paymentIds ?? []).filter(id => !m.sinComision.includes(id)).map(id => [id, { netCommission: 7, effectiveRate: 0.07 }]),
    )
    return { data: { success: true, data } }
  }
  const cliente = { get, post, put: post, patch: post, delete: post }
  return { default: cliente, publicApi: cliente }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', role: 'OWNER', venues: [m.venue] },
    staffInfo: { id: 'u1', role: 'OWNER' },
    activeVenue: m.venue,
    allVenues: [m.venue],
    checkFeatureAccess: () => true,
    checkModuleAccess: () => true,
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', venue: m.venue, fullBasePath: '/venues/mi-negocio' }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    role: 'OWNER',
    can: () => true,
    canAny: () => true,
    canAll: () => true,
    getDataScope: () => 'venue',
    isLoading: false,
  }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true, isLoading: false, isResolved: true }),
  useVenueTier: () => ({ hasFeatureAccess: () => true, isLoading: false, isResolved: true }),
}))
vi.mock('@/context/SocketContext', () => {
  // Como el proveedor de verdad: el socket es el mismo, pero estas dos funciones se estrenan en cada pintada.
  return { useSocket: () => ({ socket: m.socket, isConnected: true, joinVenueRoom: () => {}, leaveVenueRoom: () => {} }) }
})
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/AddToAIButton', () => ({ AddToAIButton: () => null }))
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ initialDateTo }: { initialDateTo?: Date }) => <div data-testid="fechas" data-hasta={initialDateTo?.toISOString()} />,
}))
vi.mock('@/components/ui/tooltip', () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TapTooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: () => null,
}))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: m.t, i18n: { language: 'es', changeLanguage: () => {} } }),
  Trans: () => null,
}))

import Orders from '@/pages/Order/Orders'
import Payments from '@/pages/Payment/Payments'
import { releerVentasYPagos } from '@/hooks/use-socket-events'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Element.prototype.scrollIntoView = () => {}

globalThis.IntersectionObserver = class {
  constructor(private avisa: (e: Array<{ isIntersecting: boolean }>) => void) {}
  private fn = () => this.avisa([{ isIntersecting: true }])
  observe() {
    m.alFinal.add(this.fn)
  }
  unobserve() {}
  disconnect() {
    m.alFinal.delete(this.fn)
  }
  takeRecords() {
    return []
  }
} as unknown as typeof IntersectionObserver

vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 8_000 })

let client: QueryClient
function pintar(pantalla: ReactElement) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{pantalla}</MemoryRouter>
    </QueryClientProvider>,
  )
}
const pedidas = (ruta: RegExp) => m.pedidas.filter(p => ruta.test(p.url))
const avisar = (evento: string, e: unknown = { venueId: 'v1' }) => act(() => void (m.manejadores[evento] ?? []).forEach(fn => fn(e)))
const pasar = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const casillas = () => screen.getAllByRole('checkbox', { name: 'Select row' })

beforeEach(() => {
  onlineManager.setOnline(true)
  m.ventas = 1
  m.pedidas = []
  m.comisiones = null
  m.lista = null
  m.alFinal.clear()
  m.sinComision = []
  Object.keys(m.manejadores).forEach(k => delete m.manejadores[k])
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date('2026-12-05T19:00:00.000Z'))
})
afterEach(() => {
  cleanup()
  client?.clear()
  vi.useRealTimers()
})

const PANTALLAS = [
  { nombre: 'Historial de ventas', pantalla: () => <Orders />, lista: /\/v1\/orders$/, resumen: /\/orders\/summary$/ },
  { nombre: 'Transacciones', pantalla: () => <Payments />, lista: /\/v1\/payments$/, resumen: /\/payments\/summary$/ },
]

describe.each(PANTALLAS)('$nombre · se pone al día sola (hz:15ec4b14:D3)', ({ pantalla, lista, resumen }) => {
  const abrir = async () => {
    pintar(pantalla())
    await waitFor(() => expect(casillas()).toHaveLength(1))
    await waitFor(() => expect(pedidas(resumen).length).toBeGreaterThan(0))
    await pasar(50)
  }

  it.each(['payment_completed', 'order_created', 'order_updated', 'order_deleted'])(
    '`%s`: la tabla y los números se releen',
    async evento => {
      await abrir()
      const antes = { lista: pedidas(lista).length, resumen: pedidas(resumen).length }
      m.ventas = 2
      avisar(evento)
      await pasar(2_100)
      await waitFor(() => expect(casillas()).toHaveLength(2))
      expect(pedidas(lista).length).toBe(antes.lista + 1)
      expect(pedidas(resumen).length).toBeGreaterThan(antes.resumen)
    },
  )

  it('un cobro manda dos avisos y una mesa llena manda diez: es UNA lectura', async () => {
    await abrir()
    const antes = pedidas(lista).length
    for (let i = 0; i < 10; i++) avisar(i % 2 ? 'order_updated' : 'payment_completed')
    await pasar(2_100)
    await waitFor(() => expect(pedidas(lista).length).toBe(antes + 1))
    await pasar(5_000)
    expect(pedidas(lista).length).toBe(antes + 1)
  })

  it('el aviso de otra sucursal no relee', async () => {
    await abrir()
    const antes = pedidas(lista).length
    avisar('payment_completed', { venueId: 'otra' })
    await pasar(5_000)
    expect(pedidas(lista).length).toBe(antes)
  })

  it('respaldo: sin ningún aviso (un pago manual, una liga de pago, otra sucursal abierta por liga directa) se relee cada minuto; con la pestaña oculta, no', async () => {
    await abrir()
    const antes = pedidas(lista).length
    m.ventas = 2
    await pasar(61_000)
    await waitFor(() => expect(casillas()).toHaveLength(2))
    expect(pedidas(lista).length).toBe(antes + 1)
    const oculta = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    try {
      await pasar(121_000)
      expect(pedidas(lista).length).toBe(antes + 1)
    } finally {
      oculta.mockRestore()
    }
  })

  it('al volver la conexión en vivo se relee: pudo perderse un aviso', async () => {
    await abrir()
    m.ventas = 2
    avisar('connect', undefined)
    await pasar(2_100)
    await waitFor(() => expect(casillas()).toHaveLength(2))
  })

  it('bajar por la tabla mientras se relee no se come la venta nueva', async () => {
    m.ventas = 150
    pintar(pantalla())
    await waitFor(() => expect(casillas()).toHaveLength(100))
    let soltar = () => {}
    m.lista = new Promise<void>(r => (soltar = r))
    m.ventas = 151
    avisar('payment_completed')
    await pasar(2_100)
    // A media relectura no se pide otra página (la cancelaría): se vuelve a ofrecer al terminar.
    expect(m.alFinal.size).toBe(0)
    m.lista = null
    soltar()
    await waitFor(() => expect(casillas()[0].closest('tr')!.textContent).toContain('$15,100.00'))
    act(() => [...m.alFinal].forEach(fn => fn()))
    await waitFor(() => expect(casillas()).toHaveLength(151))
  })

  it('con más de una página cargada relee cada 15 s, no cada 2: cada vuelta las pide todas', async () => {
    m.ventas = 150
    pintar(pantalla())
    await waitFor(() => expect(casillas()).toHaveLength(100))
    act(() => [...m.alFinal].forEach(fn => fn()))
    await waitFor(() => expect(casillas()).toHaveLength(150))
    const antes = pedidas(lista).length
    avisar('payment_completed')
    await pasar(14_000)
    expect(pedidas(lista)).toHaveLength(antes)
    await pasar(1_100)
    await waitFor(() => expect(pedidas(lista)).toHaveLength(antes + 2))
  })

  it('bajar otra página justo después de una lectura vieja no se come la que quedó pendiente', async () => {
    m.ventas = 150
    pintar(pantalla())
    await waitFor(() => expect(casillas()).toHaveLength(100))
    let soltar = () => {}
    m.lista = new Promise<void>(r => (soltar = r))
    act(() => releerVentasYPagos(client, 'v1'))
    await pasar(10)
    m.ventas = 151 // entra con la relectura ya en camino: esa respuesta no la trae
    act(() => releerVentasYPagos(client, 'v1'))
    m.lista = null
    soltar()
    await waitFor(() => expect(m.alFinal.size).toBeGreaterThan(0))
    act(() => [...m.alFinal].forEach(fn => fn()))
    await pasar(1_500)
    expect(casillas()[0].closest('tr')!.textContent).toContain('$15,100.00')
  })

  it('muchos avisos durante una lectura lenta dejan UNA relectura pendiente, no una por aviso', async () => {
    await abrir()
    let soltar = () => {}
    m.lista = new Promise<void>(r => (soltar = r))
    for (let i = 0; i < 6; i++) {
      avisar('payment_completed')
      await pasar(2_100)
    }
    const antes = pedidas(lista).length
    m.lista = null
    soltar()
    await pasar(3_000)
    expect(pedidas(lista)).toHaveLength(antes + 1)
  })

  it('si la tabla vuelve a ser de una página, el siguiente aviso no hereda los 15 s', async () => {
    m.ventas = 150
    pintar(pantalla())
    await waitFor(() => expect(casillas()).toHaveLength(100))
    act(() => [...m.alFinal].forEach(fn => fn()))
    await waitFor(() => expect(casillas()).toHaveLength(150))
    avisar('payment_completed')
    // Como al buscar: la lista a la vista ya es corta.
    m.ventas = 1
    await act(() => client.resetQueries({ predicate: q => /-infinite$/.test(String(q.queryKey[0])) }))
    await waitFor(() => expect(casillas()).toHaveLength(1))
    m.ventas = 2
    avisar('payment_completed')
    await pasar(2_500)
    await waitFor(() => expect(casillas()).toHaveLength(2), { timeout: 1_000 })
  })

  it('el pago manual sale aunque la primera lectura de la tabla siguiera en camino', async () => {
    let soltar = () => {}
    m.lista = new Promise<void>(r => (soltar = r))
    pintar(pantalla())
    await waitFor(() => expect(pedidas(lista)).toHaveLength(1))
    m.ventas = 2
    act(() => releerVentasYPagos(client, 'v1'))
    m.lista = null
    soltar()
    await pasar(1_000)
    expect(casillas()).toHaveLength(2)
  })

  it('una lectura atorada no hace repetir las demás', async () => {
    await abrir()
    const antes = pedidas(resumen).length
    let soltar = () => {}
    m.lista = new Promise<void>(r => (soltar = r))
    avisar('payment_completed')
    await pasar(2_100)
    const porAviso = pedidas(resumen).length - antes
    avisar('payment_completed')
    await pasar(2_100)
    m.lista = null
    soltar()
    await pasar(2_500)
    expect(pedidas(resumen).length).toBe(antes + 2 * porAviso)
  })

  it('las casillas marcadas se quedan en SUS renglones cuando entra una venta', async () => {
    m.ventas = 2
    pintar(pantalla())
    await waitFor(() => expect(casillas()).toHaveLength(2))
    // Se marca la más vieja (la de $100): queda en el segundo renglón.
    fireEvent.mouseDown(casillas()[1].parentElement!)
    fireEvent.mouseUp(window)
    expect(casillas().map(c => c.getAttribute('aria-checked'))).toEqual(['false', 'true'])
    m.ventas = 3
    avisar('payment_completed')
    await pasar(2_100)
    await waitFor(() => expect(casillas()).toHaveLength(3))
    await pasar(50)
    expect(casillas().map(c => c.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
  })

  it('abierta desde ayer: al empezar el día de negocio (4:00) el periodo llega hasta hoy', async () => {
    vi.setSystemTime(new Date('2026-12-06T09:58:00.000Z')) // 3:58 del 6-dic: todavía es el día 5
    await abrir()
    expect(pedidas(lista).slice(-1)[0].params.endDate).toBe('2026-12-06T09:59:59.999Z')
    await pasar(180_000)
    await waitFor(() => expect(pedidas(lista).slice(-1)[0].params.endDate).toBe('2026-12-07T09:59:59.999Z'))
    expect(pedidas(lista).slice(-1)[0].params.startDate).toBe('2025-12-06T10:00:00.000Z')
    // «Exportar» propone el mismo periodo que la tabla.
    fireEvent.click(screen.getByText('export.button'))
    await waitFor(() => expect(screen.getAllByTestId('fechas').length).toBeGreaterThan(1))
    expect([...new Set(screen.getAllByTestId('fechas').map(f => f.dataset.hasta))]).toEqual(['2026-12-07T09:59:59.999Z'])
  })
})

describe('Transacciones · la comisión no parpadea al entrar un cobro', () => {
  it('mientras llega la del cobro nuevo, la de los demás sigue a la vista', async () => {
    pintar(<Payments />)
    await waitFor(() => expect(screen.getAllByText('$7.00')).toHaveLength(1))
    let soltar = () => {}
    m.comisiones = new Promise<void>(r => (soltar = r))
    m.ventas = 2
    avisar('payment_completed')
    await pasar(2_100)
    await waitFor(() => expect(casillas()).toHaveLength(2))
    expect(screen.getAllByText('$7.00')).toHaveLength(1)
    soltar()
    await waitFor(() => expect(screen.getAllByText('$7.00')).toHaveLength(2))
  })

  it('la comisión se calcula DESPUÉS del aviso: sale sola con el respaldo, sin otro cobro', async () => {
    m.sinComision = ['p1']
    pintar(<Payments />)
    await waitFor(() => expect(casillas()).toHaveLength(1))
    await pasar(500)
    expect(screen.queryAllByText('$7.00')).toHaveLength(0)
    m.sinComision = []
    await pasar(61_000)
    await waitFor(() => expect(screen.getAllByText('$7.00')).toHaveLength(1))
  })
})
