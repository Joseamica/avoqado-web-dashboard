import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { direccionDePedidos } from '@/pages/Order/pedidosDesdeLaDireccion'
import esReports from '@/locales/es/reports.json'
import enReports from '@/locales/en/reports.json'

// Funciones normales, no vi.fn: `mockReset: true` vaciaría un vi.fn() del factory antes de cada prueba.
const h = vi.hoisted(() => {
  type Manejador = (e?: unknown) => void
  const manejadores: Record<string, Manejador[]> = {}
  // Las salas a las que se entró (+) y de las que se salió (-). Funciones estables, como las del socket de verdad entre renders.
  const salas: string[] = []
  return {
    permisos: ['orders:read'] as string[],
    /** Cada lectura que pidió el renglón al SERVIDOR. */
    llamadas: [] as Array<{ venueId: string; filters: Record<string, unknown>; client: unknown }>,
    responder: (() => Promise.resolve(null)) as (filters: Record<string, unknown>) => Promise<unknown>,
    manejadores,
    salas,
    unirse: (v: string) => void salas.push(`+${v}`),
    salir: (v: string) => void salas.push(`-${v}`),
    // Un solo socket de mentira: su identidad no cambia entre renders, como el de verdad.
    socket: {
      on: (evento: string, fn: Manejador) => {
        ;(manejadores[evento] ??= []).push(fn)
      },
      off: (evento: string, fn: Manejador) => {
        manejadores[evento] = (manejadores[evento] ?? []).filter(f => f !== fn)
      },
    },
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // «llave(a=1,b=2)»: se lee qué llave se usó y con qué valores.
    t: (k: string, o?: unknown) =>
      o && typeof o === 'object' ? `${k}(${Object.entries(o).map(([a, b]) => `${a}=${String(b)}`).join(',')})` : k,
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => h.permisos.includes(p), isLoading: false }) }))
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({
    socket: h.socket,
    isConnected: true,
    joinVenueRoom: h.unirse,
    leaveVenueRoom: h.salir,
  }),
}))
vi.mock('@/services/order.service', () => ({
  getOrdersSummary: (venueId: string, filters: Record<string, unknown>, client: unknown) => {
    h.llamadas.push({ venueId, filters, client })
    return h.responder(filters)
  },
}))

import { CancelacionesDelPeriodo } from '../CancelacionesDelPeriodo'

const INICIO = '2026-12-01T06:00:00.000Z'
const FIN = '2026-12-02T05:59:59.999Z'
const BASE = '/venues/x/orders'

const grupos = (cuentas: Record<string, number>) =>
  Object.entries(cuentas).map(([status, count]) => ({ status, count, total: count * 100, tipAmount: 0 }))
/** Lo que contesta `GET …/orders/summary`: `total` es el número de cuentas de TODOS los grupos. */
const resumen = (cuentas: Record<string, number>, extra: Record<string, unknown> = {}) => {
  const groups = grupos(cuentas)
  const total = Object.values(cuentas).reduce((a, b) => a + b, 0)
  return { groups, filteredGroups: groups, total, filteredTotal: total, ...extra }
}
/** N canceladas y K cuentas con anulaciones, como las contesta un SERVIDOR que ya entiende `withVoids`. */
const contestar = (n: number, k: number, conMarca = true) => {
  h.responder = filters =>
    Promise.resolve(
      filters.withVoids
        ? resumen(k > 0 ? { COMPLETED: k } : {}, conMarca ? { withVoids: true } : {})
        : resumen(n > 0 ? { CANCELLED: n } : {}),
    )
}

const arbol = (client: QueryClient, venueId = 'v1') => (
  <QueryClientProvider client={client}>
    <MemoryRouter>
      <CancelacionesDelPeriodo venueId={venueId} fullBasePath="/venues/x" startDate={INICIO} endDate={FIN} />
    </MemoryRouter>
  </QueryClientProvider>
)
const pintar = (client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })) => {
  const pintado = render(arbol(client))
  /** Vuelve a pintar el renglón con otra sucursal (o con los permisos de `h.permisos` ya cambiados). */
  const repintar = (venueId = 'v1') => pintado.rerender(arbol(client, venueId))
  return { ...pintado, repintar }
}

const esperaDeRelectura = 2_000
/** Las lecturas de un tipo (`cancel` = las canceladas, `voids` = las con anulaciones). */
const lecturas = (tipo: 'cancel' | 'voids') => h.llamadas.filter(l => (tipo === 'voids' ? l.filters.withVoids === true : !l.filters.withVoids))

beforeEach(() => {
  h.permisos = ['orders:read']
  h.llamadas = []
  h.salas.length = 0
  for (const k of Object.keys(h.manejadores)) delete h.manejadores[k]
  contestar(2, 3)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('CancelacionesDelPeriodo · lo que dice el renglón', () => {
  it('N cuentas canceladas y K con productos anulados: cada parte es un enlace a Pedidos con las mismas fechas', async () => {
    pintar()
    const canceladas = await screen.findByRole('link', { name: 'salesSummary.cancellations.cancelled(count=2)' })
    const anuladas = screen.getByRole('link', { name: 'salesSummary.cancellations.withVoids(count=3)' })
    expect(screen.getByText('salesSummary.cancellations.title')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.cancellations.help')).toBeInTheDocument()
    expect(canceladas).toHaveAttribute('href', direccionDePedidos(BASE, { tab: 'cancelled', from: new Date(INICIO), to: new Date(FIN) }))
    expect(anuladas).toHaveAttribute('href', direccionDePedidos(BASE, { withVoids: true, from: new Date(INICIO), to: new Date(FIN) }))
    // Los enlaces llevan las fechas EFECTIVAS del Resumen, no otras.
    expect(canceladas.getAttribute('href')).toContain(`from=${encodeURIComponent(INICIO)}`)
    expect(anuladas.getAttribute('href')).toContain('withVoids=1')
  })

  it('pide dos lecturas del resumen de Pedidos con el rango efectivo, con las MISMAS claves que Pedidos sin filtros (Codex A r2 · R1)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
    pintar(client)
    await screen.findByRole('link', { name: /cancelled/ })
    // Lo que pide Pedidos sin filtros: los de monto van vacíos (`null`), no ausentes.
    expect(lecturas('cancel')).toEqual([
      { venueId: 'v1', filters: { statuses: ['CANCELLED'], startDate: INICIO, endDate: FIN }, client: { total: null, tip: null } },
    ])
    expect(lecturas('voids')).toEqual([
      { venueId: 'v1', filters: { withVoids: true, startDate: INICIO, endDate: FIN }, client: { total: null, tip: null } },
    ])
    // Las entradas de la caché son las de Pedidos con las fechas del enlace (`?tab=cancelled&from&to` y `?withVoids=1&from&to`).
    const periodo = { from: new Date(INICIO), to: new Date(FIN) }
    expect(client.getQueryData(['orders-summary', 'v1', 'cancelados', [], [], [], periodo, '', null, null])).toBeDefined()
    expect(client.getQueryData(['orders-summary', 'v1', [], [], [], [], periodo, '', null, null, true])).toBeDefined()
  })

  it('N sale de las canceladas y K es el total de cuentas de la segunda lectura (también las abiertas)', async () => {
    // 1 cancelada, y 5 cuentas con anulaciones: 2 abiertas y 3 cobradas.
    h.responder = filters =>
      Promise.resolve(filters.withVoids ? resumen({ PENDING: 2, COMPLETED: 3 }, { withVoids: true }) : resumen({ CANCELLED: 1 }))
    pintar()
    expect(await screen.findByRole('link', { name: 'salesSummary.cancellations.cancelled(count=1)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'salesSummary.cancellations.withVoids(count=5)' })).toBeInTheDocument()
  })

  it('cargando (cualquiera de las dos): lo dice y no pinta ningún número', async () => {
    h.responder = filters => (filters.withVoids ? new Promise(() => {}) : Promise.resolve(resumen({ CANCELLED: 2 })))
    pintar()
    expect(await screen.findByText('salesSummary.cancellations.loading')).toBeInTheDocument()
    // Aunque la primera ya llegó, no se enseña media respuesta ni un «0».
    await waitFor(() => expect(h.llamadas).toHaveLength(2))
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByText(/count=/)).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.cancellations.empty')).not.toBeInTheDocument()
  })

  it.each([
    ['las canceladas', (f: Record<string, unknown>) => !f.withVoids],
    ['las cuentas con anulaciones', (f: Record<string, unknown>) => f.withVoids === true],
  ])('si falla %s: avisa con «Reintentar», sin números ni «0», y reintentar vuelve a pedir las dos', async (_n, falla) => {
    let fallar = true
    h.responder = filters =>
      fallar && falla(filters) ? Promise.reject(new Error('boom')) : Promise.resolve(filters.withVoids ? resumen({ COMPLETED: 3 }, { withVoids: true }) : resumen({ CANCELLED: 2 }))
    pintar()
    expect(await screen.findByText('salesSummary.cancellations.error')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByText(/count=/)).not.toBeInTheDocument()
    expect(screen.queryByText('salesSummary.cancellations.empty')).not.toBeInTheDocument()

    fallar = false
    const antes = { cancel: lecturas('cancel').length, voids: lecturas('voids').length }
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    expect(await screen.findByRole('link', { name: 'salesSummary.cancellations.cancelled(count=2)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'salesSummary.cancellations.withVoids(count=3)' })).toBeInTheDocument()
    // Pidió de nuevo LAS DOS (la que había salido bien y la que falló).
    expect(lecturas('cancel').length).toBeGreaterThan(antes.cancel)
    expect(lecturas('voids').length).toBeGreaterThan(antes.voids)
  })

  it('0 y 0: «Sin cancelaciones en este periodo», sin enlaces', async () => {
    contestar(0, 0)
    pintar()
    expect(await screen.findByText('salesSummary.cancellations.empty')).toBeInTheDocument()
    expect(screen.getByText('salesSummary.cancellations.title')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('una sola parte en 0 se dice con su número pero sin enlace: no hay nada que abrir', async () => {
    contestar(0, 2)
    pintar()
    expect(await screen.findByRole('link', { name: 'salesSummary.cancellations.withVoids(count=2)' })).toBeInTheDocument()
    expect(screen.getByText('salesSummary.cancellations.cancelled(count=0)')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /cancelled/ })).not.toBeInTheDocument()
  })

  it('un SERVIDOR viejo (la segunda sin `withVoids: true`) sólo dice las canceladas: su K sería de todas las cuentas', async () => {
    contestar(2, 40, false)
    pintar()
    expect(await screen.findByRole('link', { name: 'salesSummary.cancellations.cancelled(count=2)' })).toBeInTheDocument()
    expect(screen.queryByText(/withVoids/)).not.toBeInTheDocument()
  })

  it('un SERVIDOR viejo y 0 canceladas: «0 cuentas canceladas» (sin enlace), NUNCA «Sin cancelaciones» ni el K de todas las cuentas', async () => {
    // No sabe cuántas cuentas tienen productos anulados: decir «Sin cancelaciones» afirmaría de más (Codex A r1 #2).
    contestar(0, 40, false)
    pintar()
    expect(await screen.findByText('salesSummary.cancellations.cancelled(count=0)')).toBeInTheDocument()
    expect(screen.queryByText('salesSummary.cancellations.empty')).not.toBeInTheDocument()
    expect(screen.queryByText(/withVoids/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('sin `orders:read` no se pinta nada y no se pide nada', async () => {
    h.permisos = ['reports:read']
    const { container } = pintar()
    await act(async () => {
      await new Promise(r => setTimeout(r, 30))
    })
    expect(container).toBeEmptyDOMElement()
    expect(h.llamadas).toHaveLength(0)
    expect(h.manejadores['order_updated'] ?? []).toHaveLength(0)
  })
})

describe('CancelacionesDelPeriodo · se vuelve a leer cuando el SERVIDOR avisa un cambio de cuenta', () => {
  const emitir = (e?: unknown) => act(() => void (h.manejadores['order_updated'] ?? []).forEach(fn => fn(e)))

  it('`order_updated` vuelve a pedir las dos lecturas (tras una espera corta, que junta una ráfaga en una sola)', async () => {
    pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    expect(h.llamadas).toHaveLength(2)
    expect(h.salas).toEqual(['+v1'])

    vi.useFakeTimers({ shouldAdvanceTime: true })
    // Una ráfaga: tres avisos seguidos (cada producto que se anula o se agrega avisa).
    emitir({ orderId: 'o1' })
    emitir({ orderId: 'o2', venueId: 'v1' })
    emitir({ orderId: 'o3' })
    expect(h.llamadas).toHaveLength(2) // todavía no: espera a que pare la ráfaga
    await act(async () => void vi.advanceTimersByTime(esperaDeRelectura))
    await waitFor(() => expect(h.llamadas).toHaveLength(4))
    expect(lecturas('cancel')).toHaveLength(2)
    expect(lecturas('voids')).toHaveLength(2)
  })

  it('21 avisos cada 1.5 s: relee a más tardar 2 s después del PRIMER aviso y sigue releyendo durante la racha (Codex A r1 #1)', async () => {
    pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const avanzar = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

    emitir({ orderId: 'o0' }) // t = 0
    await avanzar(1_500)
    emitir({ orderId: 'o1' }) // t = 1.5 s: el temporizador ya está puesto, no se vuelve a empezar
    await avanzar(500) // t = 2 s
    await waitFor(() => expect(h.llamadas).toHaveLength(4))
    await avanzar(1_000) // t = 3 s

    for (let i = 2; i <= 20; i++) {
      emitir({ orderId: `o${i}` })
      await avanzar(1_500)
    }
    // Una relectura cada 3 s mientras dura la racha (antes: ninguna en 30 s).
    await waitFor(() => expect(lecturas('cancel').length - 1).toBeGreaterThanOrEqual(10))
    expect(lecturas('voids')).toHaveLength(lecturas('cancel').length)
  })

  it('avisos cada 1.5 s con respuestas más lentas (3.5 s): el número se pone al día durante la racha, no se queda fijo (Codex A r2 · R1)', async () => {
    // El SERVIDOR: cada aviso es una cuenta más cancelada; cada respuesta dice lo que había al pedirla y tarda 3.5 s.
    let canceladasAhora = 1
    contestar(1, 0)
    pintar()
    expect(await screen.findByRole('link', { name: 'salesSummary.cancellations.cancelled(count=1)' })).toBeInTheDocument()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    h.responder = filters => {
      const n = canceladasAhora
      const cuerpo = filters.withVoids ? resumen({}, { withVoids: true }) : resumen({ CANCELLED: n })
      return new Promise(r => setTimeout(() => r(cuerpo), 3_500))
    }
    const visto = () => {
      const enlace = screen.queryByRole('link', { name: /cancelled\(count=/ })
      return enlace?.textContent ?? ''
    }
    const vistos = new Set<string>([visto()])
    for (let i = 0; i < 21; i++) {
      canceladasAhora++
      emitir({ orderId: `o${i}` })
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
      vistos.add(visto())
    }
    // Antes: cada relectura cancelaba la anterior y el número seguía en 1 hasta que paraba la racha.
    expect(vistos.size).toBeGreaterThanOrEqual(4)
  })

  it('un `connect` (el socket volvió) también relee: pudo perderse un aviso', async () => {
    pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    act(() => void (h.manejadores['connect'] ?? []).forEach(fn => fn()))
    await act(async () => void vi.advanceTimersByTime(esperaDeRelectura))
    await waitFor(() => expect(h.llamadas).toHaveLength(4))
  })

  it('cambiar de sucursal con un aviso pendiente: el temporizador se va con la sucursal vieja y no relee nada de más', async () => {
    const { repintar } = pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    emitir({ orderId: 'o1', venueId: 'v1' })
    repintar('v2')
    await waitFor(() => expect(h.llamadas.filter(l => l.venueId === 'v2')).toHaveLength(2))
    await act(async () => void vi.advanceTimersByTime(esperaDeRelectura * 2))
    expect(h.llamadas.filter(l => l.venueId === 'v1')).toHaveLength(2)
    expect(h.llamadas.filter(l => l.venueId === 'v2')).toHaveLength(2)
    expect(h.salas).toEqual(['+v1', '-v1', '+v2'])
  })

  it('perder `orders:read` con un aviso pendiente: no relee (un refetch se saltaría el `enabled`)', async () => {
    const { repintar } = pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    emitir({ orderId: 'o1' })
    h.permisos = ['reports:read']
    repintar()
    await act(async () => void vi.advanceTimersByTime(esperaDeRelectura * 2))
    expect(h.llamadas).toHaveLength(2)
  })

  it('respaldo sin avisos (la sala del socket puede ser de otra sucursal): con la pestaña visible relee cada 60 s; oculta, no', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    expect(h.llamadas).toHaveLength(2)
    await act(async () => void vi.advanceTimersByTime(60_000))
    await waitFor(() => expect(h.llamadas).toHaveLength(4))

    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      document.dispatchEvent(new Event('visibilitychange'))
      await act(async () => void vi.advanceTimersByTime(120_000))
      expect(h.llamadas).toHaveLength(4)
    } finally {
      delete (document as unknown as { visibilityState?: string }).visibilityState
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })

  it('el aviso de OTRA sucursal no relee', async () => {
    pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    emitir({ orderId: 'o1', venueId: 'otro' })
    await act(async () => void vi.advanceTimersByTime(esperaDeRelectura * 2))
    expect(h.llamadas).toHaveLength(2)
  })

  it('al desmontar deja de escuchar y sale de la sala; un aviso pendiente no relee ya sin el renglón', async () => {
    const { unmount } = pintar()
    await screen.findByRole('link', { name: /cancelled/ })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    emitir({ orderId: 'o1' })
    unmount()
    expect(h.manejadores['order_updated'] ?? []).toHaveLength(0)
    expect(h.salas).toEqual(['+v1', '-v1'])
    await act(async () => void vi.advanceTimersByTime(esperaDeRelectura * 2))
    expect(h.llamadas).toHaveLength(2)
  })
})

describe('CancelacionesDelPeriodo · los textos', () => {
  const llaves = (reports: { salesSummary: { cancellations: unknown } }) => reports.salesSummary.cancellations as Record<string, string>

  it('están en español e inglés, con su singular y su plural', () => {
    expect(llaves(esReports)).toMatchObject({
      title: 'Cancelaciones',
      help: 'De las cuentas abiertas en este periodo',
      cancelled_one: '1 cuenta cancelada',
      cancelled_other: '{{count}} cuentas canceladas',
      withVoids_one: '1 cuenta con productos cancelados',
      withVoids_other: '{{count}} cuentas con productos cancelados',
      loading: 'Cargando cancelaciones…',
      error: 'No se pudieron cargar las cancelaciones',
      empty: 'Sin cancelaciones en este periodo',
    })
    expect(llaves(enReports)).toMatchObject({
      title: 'Cancellations',
      help: 'From accounts opened in this period',
      cancelled_one: '1 cancelled account',
      cancelled_other: '{{count}} cancelled accounts',
      withVoids_one: '1 account with voided items',
      withVoids_other: '{{count}} accounts with voided items',
      loading: 'Loading cancellations…',
      error: "Couldn't load cancellations",
      empty: 'No cancellations in this period',
    })
  })
})
