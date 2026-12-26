/**
 * hz:e9a77248:A, ola final (Codex A r1 #2 y #3): Pedidos con «Con productos anulados» en la dirección.
 * - La confirmación del SERVIDOR (`withVoids: true` en su resumen) sale sólo de la respuesta ACTUAL, nunca de una guardada de antes:
 *   un SERVIDOR que volvió a una versión anterior ignora el filtro, y con una confirmación vieja se pediría la lista «filtrada» (que en
 *   realidad trae todas) y se dejaría exportar.
 * - En «Cancelados» el filtro se suspende también en el resumen general: ninguna petición lo lleva, y una falla de esa lectura filtrada
 *   ya no esconde las pestañas. El filtro sigue en la dirección y vuelve al salir de la pestaña.
 * Sólo se finge la red (`@/api`) y lo que necesita una sesión.
 */
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import Orders from '../Orders'
import { releerVentasYPagos } from '@/hooks/use-socket-events'
import { CancelacionesDelPeriodo } from '@/pages/Reports/components/CancelacionesDelPeriodo'

type Params = Record<string, string | undefined>
const m = vi.hoisted(() => ({
  /** Cada lectura que hizo la pantalla. */
  pedidas: [] as Array<{ url: string; params: Params; timeout?: number }>,
  /** Cada escritura (POST/PUT/…): un exporte en segundo plano es un POST. */
  envios: [] as string[],
  /** Lo que llevaba cada escritura. */
  cuerpos: [] as unknown[],
  /** Cómo contesta el resumen pedido CON el filtro. */
  resumenConFiltro: 'confirma' as 'confirma' | 'viejo' | 'falla',
  /** Mientras no se suelte, el resumen pedido CON el filtro no contesta. */
  compuerta: null as Promise<void> | null,
  /** Cómo contesta el resumen general SIN el filtro (ni estados): el de las pestañas fuera de «Cancelados» con el filtro. */
  resumenGeneral: 'ok' as 'ok' | 'colgado' | 'falla',
  /** Si el resumen de «Cancelados» deja de contestar. */
  canceladosColgado: false,
  /** Si el listado deja de contestar. */
  listaColgada: false,
  /** Lo que tarda en contestar el listado: hasta que se suelte. */
  listaEnCamino: null as Promise<void> | null,
  /** Los estados que ofrece el filtro «Estado». */
  estados: [] as string[],
  /** Cuántas cuentas en «Pendiente» tiene el SERVIDOR (sólo las manda si se le piden) y si su resumen falla. */
  pendientes: 0,
  activosFalla: false,
  /** Cuentas nuevas que entraron arriba de la lista (y salieron otras tantas de abajo: el total no cambia). */
  nuevasArriba: 0,
  /** Las pendientes que se cobraron ya con la lista abierta: salen de ella. */
  seCobraron: [] as number[],
  /** Un SERVIDOR que no entiende `despuesDe` ni manda `nextCursor`. */
  servidorAnterior: false,
  /** Lo que cambia en el SERVIDOR justo cuando se pide la página 2 o una posterior. */
  alPedirOtraPagina: null as (() => void) | null,
  /** Lo que cambia en el SERVIDOR justo cuando ese resumen falla. */
  alFallar: null as (() => void) | null,
  /** El resumen de «Activos» que ya va en camino: contesta lo que contó al salir, cuando se suelte. */
  activosEnCamino: null as Promise<void> | null,
  /** Lo mismo con el general. */
  generalEnCamino: null as Promise<void> | null,
  /** Cuántas cuentas cobradas tiene el SERVIDOR ahora. */
  cobradas: 3,
  /** Si el listado falla. */
  listaFalla: false,
  /** Cuántas cuentas por cobrar dice el aviso rojo. */
  porCobrar: 0,
  /** Cuántas cuentas canceladas tiene el SERVIDOR ahora. */
  canceladas: 2,
  /** Lo que recibió el selector de fechas: su hora del corte y su `onUpdate` (hz:117e7d39:D6). */
  selector: null as null | { horaDeCorte?: number; onUpdate?: (v: { range: { from: Date; to?: Date } }) => void },
  /** Los avisos del socket que escucha cada pantalla. Funciones normales: `mockReset` vaciaría un vi.fn(). */
  manejadores: {} as Record<string, Array<(e?: unknown) => void>>,
  t: (k: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? k)),
  venue: {
    venueId: 'v1',
    venueSlug: 'mi-negocio',
    fullBasePath: '/venues/mi-negocio',
    venue: { id: 'v1', name: 'Un negocio', timezone: 'America/Mexico_City' },
  },
  auth: {
    user: { id: 'u1', role: 'OWNER', venues: [] as unknown[] },
    staffInfo: { role: 'OWNER' },
    activeVenue: {
      id: 'v1',
      name: 'Un negocio',
      timezone: 'America/Mexico_City',
      currency: 'MXN',
      organizationId: 'o1',
      features: [],
      modules: [],
    },
    allVenues: [] as unknown[],
    checkFeatureAccess: () => true,
  },
}))

const grupo = (status: string, count: number) => ({ status, count, total: count * 100, tipAmount: 0 })
/** Una cuenta del listado, como la manda el SERVIDOR. */
const cuenta = (i: number, status: string) => ({
  id: `${status.toLowerCase()}-${i}`,
  orderNumber: `ORD-${(status === 'CANCELLED' ? 2000 : status === 'PENDING' ? 3000 : 1000) + i}`,
  status,
  total: 100,
  subtotal: 100,
  tipAmount: 0,
  type: 'DINE_IN',
  paymentStatus: status === 'COMPLETED' ? 'PAID' : 'PENDING',
  createdAt: '2026-12-01T18:00:00.000Z',
  updatedAt: '2026-12-01T18:00:00.000Z',
  items: [],
  payments: [],
  actions: [],
})
/** Lo que contesta el listado: las mismas cuentas que cuenta el resumen (3 cobradas, o las canceladas en «Cancelados»). */
const listado = (filas: ReturnType<typeof cuenta>[]) => ({ data: { data: filas, meta: { total: filas.length, totalPages: 1, page: 1 } } })
const resumen = (extra: Record<string, unknown> = {}) => ({
  groups: [grupo('COMPLETED', m.cobradas)],
  filteredGroups: [grupo('COMPLETED', m.cobradas)],
  total: m.cobradas,
  filteredTotal: m.cobradas,
  ...extra,
})

/** De la más nueva a la más vieja, sin las que ya se cobraron: las cuentan igual la lista y su resumen. */
const pendientesDeAhora = () => Array.from({ length: m.pendientes }, (_, i) => i + 1 - m.nuevasArriba).filter(i => !m.seCobraron.includes(i))

vi.mock('@/api', () => {
  const get = async (url: string, config?: { params?: Params; timeout?: number }) => {
    const params = config?.params ?? {}
    m.pedidas.push({ url, params, timeout: config?.timeout })
    if (url.endsWith('/orders/summary')) {
      if (params.statuses?.includes('PENDING')) {
        if (m.activosFalla) {
          m.alFallar?.()
          throw new Error('500')
        }
        const n = pendientesDeAhora().length
        const g = n > 0 ? [grupo('PENDING', n)] : []
        const marca = params.withVoids === '1' && m.resumenConFiltro === 'confirma' ? { withVoids: true } : {}
        if (m.activosEnCamino) await m.activosEnCamino
        return { data: { data: { groups: g, filteredGroups: g, total: n, filteredTotal: n, ...marca } } }
      }
      if (params.withVoids === '1') {
        if (m.compuerta) await m.compuerta
        if (m.resumenConFiltro === 'falla') throw new Error('500')
        return { data: { data: resumen(m.resumenConFiltro === 'confirma' ? { withVoids: true } : {}) } }
      }
      if (params.statuses === 'CANCELLED' && m.canceladosColgado) return new Promise(() => {})
      if (params.statuses === 'CANCELLED') {
        const g = [grupo('CANCELLED', m.canceladas)]
        return { data: { data: { groups: g, filteredGroups: g, total: m.canceladas, filteredTotal: m.canceladas } } }
      }
      if (m.resumenGeneral === 'colgado') return new Promise(() => {})
      if (m.resumenGeneral === 'falla') throw new Error('500')
      const contado = resumen()
      if (m.generalEnCamino) await m.generalEnCamino
      return { data: { data: contado } }
    }
    if (url.endsWith('/orders/filter-options'))
      return { data: { data: { statuses: m.estados, types: [], hasFastSales: false, tables: [], waiters: [] } } }
    if (url.endsWith('/orders')) {
      if (m.listaColgada) return new Promise(() => {})
      if (m.listaEnCamino) await m.listaEnCamino
      if (m.listaFalla) throw new Error('500')
      if (params.statuses === 'CANCELLED') return listado(Array.from({ length: m.canceladas }, (_, i) => cuenta(i + 1, 'CANCELLED')))
      if (params.statuses?.split(',').includes('PENDING')) {
        if (Number(params.page) > 1) m.alPedirOtraPagina?.()
        // Lo que sigue: después de esa fecha e id, como el SERVIDOR.
        const todas = pendientesDeAhora()
        const ultima = Number(params.despuesDe?.split('_pending-')[1])
        const desde = params.despuesDe && !m.servidorAnterior ? todas.findIndex(i => i > ultima) : (Number(params.page ?? 1) - 1) * 100
        const pagina = desde < 0 ? [] : todas.slice(desde, desde + 100).map(i => cuenta(i, 'PENDING'))
        const hayMas = desde >= 0 && desde + 100 < todas.length
        const nextCursor = hayMas ? `${pagina[99].createdAt}_${pagina[99].id}` : null
        const meta = { total: todas.length, totalPages: Math.ceil(todas.length / 100), page: Number(params.page ?? 1) }
        return { data: { data: pagina, meta: m.servidorAnterior ? meta : { ...meta, nextCursor } } }
      }
      if (params.statuses && !params.statuses.split(',').includes('COMPLETED')) return listado([])
      return listado(Array.from({ length: m.cobradas }, (_, i) => cuenta(i + 1, 'COMPLETED')))
    }
    if (url.includes('pay-later-aging')) return { data: { data: { summary: { total_balance: 0, total_count: m.porCobrar } } } }
    return new Promise(() => {})
  }
  const post = (url: string, cuerpo?: unknown) => {
    m.envios.push(url)
    m.cuerpos.push(cuerpo)
    return Promise.resolve({ data: { data: {} } })
  }
  return { default: { get, post, put: post, patch: post, delete: post } }
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => m.venue }))
vi.mock('@/context/SocketContext', () => {
  const socket = {
    on: (evento: string, fn: (e?: unknown) => void) => void (m.manejadores[evento] ??= []).push(fn),
    off: (evento: string, fn: (e?: unknown) => void) => void (m.manejadores[evento] = (m.manejadores[evento] ?? []).filter(f => f !== fn)),
  }
  const nada = () => {}
  return { useSocket: () => ({ socket, isConnected: true, joinVenueRoom: nada, leaveVenueRoom: nada }) }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => m.auth }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER', getDataScope: () => 'venue' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => undefined }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({
  useTierFeatureAccess: () => ({ hasAccess: true }),
  useVenueTier: () => ({ hasFeatureAccess: () => true }),
}))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: (p: NonNullable<typeof m.selector>) => {
    m.selector = p
    return <div data-testid="filtro-fechas" />
  },
}))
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

vi.setConfig({ testTimeout: 30_000 })
configure({ asyncUtilTimeout: 5_000 })

const DESDE = '2026-11-02T06:00:00.000Z'
const HASTA = '2026-12-02T05:59:59.999Z'

/** La dirección vigente, para ver si el filtro sigue en ella. */
function Direccion() {
  return <output data-testid="direccion">{useLocation().search}</output>
}

let client: QueryClient
function pintar(busqueda: string, antes?: (c: QueryClient) => void) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1 } } })
  antes?.(client)
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/orders?${busqueda}`]}>
        <Routes>
          <Route path="/orders" element={<Orders />} />
        </Routes>
        <Direccion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const lista = () => m.pedidas.filter(p => p.url.endsWith('/orders'))
const resumenes = () => m.pedidas.filter(p => p.url.endsWith('/orders/summary'))
const direccion = () => new URLSearchParams(screen.getByTestId('direccion').textContent ?? '')
const exportar = () => screen.getByRole('button', { name: 'export.button' })
/** Las cobradas que se ven en la tabla. */
const cuentas = () => screen.queryAllByText(/^#D-100\d$/)
/** El pie de la tabla pide más filas solo cuando se ve. Aquí lo avisa la prueba, y sólo a los que siguen vigilando. */
const vigias = new Set<() => void>()
const vigilarElPie = () => {
  vigias.clear()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      avisar: () => void
      constructor(avisar: IntersectionObserverCallback) {
        this.avisar = () => avisar([{ isIntersecting: true } as IntersectionObserverEntry], this as never)
      }
      observe() {
        vigias.add(this.avisar)
      }
      disconnect() {
        vigias.delete(this.avisar)
      }
    },
  )
}
/** El botón de la franja «Lista en pausa»; null si la lista está en vivo. */
const actualizar = () => screen.queryByRole('button', { name: 'infiniteScroll.refresh' })
const llegarAlPie = () => act(() => [...vigias].forEach(avisar => avisar()))

beforeEach(() => {
  m.pedidas = []
  m.envios = []
  m.cuerpos = []
  m.resumenConFiltro = 'confirma'
  m.compuerta = null
  m.resumenGeneral = 'ok'
  m.canceladosColgado = false
  m.canceladas = 2
  m.pendientes = 0
  m.activosFalla = false
  m.alFallar = null
  m.nuevasArriba = 0
  m.seCobraron = []
  m.servidorAnterior = false
  m.alPedirOtraPagina = null
  m.activosEnCamino = null
  m.generalEnCamino = null
  m.cobradas = 3
  m.porCobrar = 0
  m.listaColgada = false
  m.listaEnCamino = null
  m.estados = []
  m.listaFalla = false
  for (const k of Object.keys(m.manejadores)) delete m.manejadores[k]
})
afterEach(() => {
  cleanup()
  client?.clear()
})

describe('Pedidos · la confirmación de «Con productos anulados» sale de la respuesta actual', () => {
  /** La llave del resumen general con el filtro (sin otros filtros), como la arma la pantalla. */
  const llaveConFiltro = ['orders-summary', 'v1', [], [], [], [], { from: new Date(DESDE), to: new Date(HASTA) }, '', null, null, true]

  it('con una confirmación guardada de antes y el SERVIDOR que ya no la da: no enseña sus cuentas, no deja exportar y apaga el filtro', async () => {
    let soltar = () => {}
    m.compuerta = new Promise<void>(r => (soltar = r))
    m.resumenConFiltro = 'viejo'
    // Lo que quedó guardado cuando el SERVIDOR sí entendía el filtro.
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`, c => c.setQueryData(llaveConFiltro, resumen({ withVoids: true })))

    // Mientras no llega la respuesta de ahora, lo guardado no confirma nada.
    await waitFor(() => expect(resumenes().some(p => p.params.withVoids === '1')).toBe(true))
    expect(exportar()).toBeDisabled()
    await act(() => new Promise(r => setTimeout(r, 50)))
    expect(cuentas()).toHaveLength(0)

    soltar()
    // La respuesta de ahora no trae la marca: el filtro se apaga (conserva las fechas) y las cuentas que se ven son las de sin él.
    await waitFor(() => expect(direccion().get('withVoids')).toBeNull())
    expect(direccion().get('from')).toBe(DESDE)
    await waitFor(() => expect(cuentas()).toHaveLength(3))
    expect(lista().slice(-1)[0]!.params.withVoids).toBeUndefined()
  })

  it('con una confirmación guardada y el SERVIDOR que la sigue dando: vuelve a preguntar, y con la respuesta de ahora pide la lista y deja exportar', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`, c => c.setQueryData(llaveConFiltro, resumen({ withVoids: true })))
    await waitFor(() => expect(lista().some(p => p.params.withVoids === '1')).toBe(true))
    expect(resumenes().some(p => p.params.withVoids === '1')).toBe(true)
    await waitFor(() => expect(exportar()).toBeEnabled())
    expect(direccion().get('withVoids')).toBe('1')
  })

  it('🔴 las filas no esperan a la confirmación: con internet malo, una venta entre las dos dejaba números de antes (Codex r6 · 2)', async () => {
    let soltar = () => {}
    m.compuerta = new Promise<void>(r => (soltar = r))
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(lista().some(p => p.params.withVoids === '1')).toBe(true))
    expect(cuentas()).toHaveLength(0)
    m.cobradas = 4
    soltar()
    await waitFor(() => expect(cuentas()).toHaveLength(4))
    expect(screen.getByRole('button', { name: /^statusTabs\.all/ }).textContent).toBe('statusTabs.all4')
  })

  it('🔴 si el SERVIDOR deja de confirmarla con «Exportar» abierto, la ventana se cierra: iba a exportar sin el filtro (Codex r6 · 7)', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(exportar()).toBeEnabled())
    fireEvent.click(exportar())
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    m.resumenConFiltro = 'viejo'
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(direccion().get('withVoids')).toBeNull())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('sin nada guardado y el SERVIDOR que confirma: lista filtrada y «Exportar» habilitado', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(lista().some(p => p.params.withVoids === '1')).toBe(true))
    await waitFor(() => expect(exportar()).toBeEnabled())
  })
})

describe('Pedidos · la confirmación del filtro que no llega o que falla', () => {
  const pestana = (k: string) => screen.getByRole('button', { name: new RegExp(`statusTabs\\.${k}`) })

  it('lleva tiempo máximo: sin él, la tabla la esperaría para siempre (Codex r6 · H4)', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(exportar()).toBeEnabled())
    expect(resumenes().map(p => p.timeout)).toEqual(resumenes().map(() => 30_000))
  })

  it('si falla y la lista guardada ya no cuadra, la tabla dice que no cargó, con «Reintentar» (Codex r6 · H5)', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(exportar()).toBeEnabled())
    m.cobradas = 4
    fireEvent.click(pestana('completed'))
    await waitFor(() => expect(pestana('completed').textContent).toBe('statusTabs.completed4'))
    fireEvent.click(pestana('cancelled'))
    await waitFor(() => expect(lista().slice(-1)[0]!.params.statuses).toBe('CANCELLED'))
    m.resumenConFiltro = 'falla'
    fireEvent.click(pestana('all'))
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    expect(screen.queryByText('no_results')).not.toBeInTheDocument()
    m.resumenConFiltro = 'confirma'
    fireEvent.click(screen.getAllByRole('button', { name: 'retry' })[0]!)
    await waitFor(() => expect(exportar()).toBeEnabled())
    expect(screen.queryByText('loadFailure.empty')).not.toBeInTheDocument()
  })
})

describe('Pedidos · «Cancelados» suspende el filtro también en el resumen general', () => {
  it('con el filtro en la dirección, ninguna petición lleva `withVoids` y el filtro sigue en la dirección', async () => {
    pintar(`tab=cancelled&withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(lista().some(p => p.params.statuses === 'CANCELLED')).toBe(true))
    await screen.findByText('statusTabs.all')
    expect(resumenes().length).toBeGreaterThanOrEqual(2)
    expect(m.pedidas.filter(p => p.params.withVoids)).toEqual([])
    // Sin confirmación que pedir, no se apaga: al salir de «Cancelados» vuelve como estaba.
    expect(direccion().get('withVoids')).toBe('1')
    expect(exportar()).toBeEnabled()
  })

  it('una falla de la lectura filtrada no esconde las pestañas (en «Cancelados» ya no se pide)', async () => {
    m.resumenConFiltro = 'falla'
    pintar(`tab=cancelled&withVoids=1&from=${DESDE}&to=${HASTA}`)
    expect(await screen.findByText('statusTabs.all')).toBeInTheDocument()
    expect(screen.getByText('statusTabs.cancelled')).toBeInTheDocument()
    expect(screen.queryByText('summaryUnavailable')).not.toBeInTheDocument()
  })
})

describe('Pedidos · la pestaña activa dice el total de la misma respuesta que trae sus filas (Codex A r4 · R1)', () => {
  const llaveCancelados = ['orders-summary', 'v1', 'cancelados', [], [], [], { from: new Date(DESDE), to: new Date(HASTA) }, '', null, null]
  const pestana = (llave: string) => screen.getByRole('button', { name: new RegExp(`^statusTabs\\.${llave}`) })
  const filas = () => screen.queryAllByText(/^#D-200\d$/)

  it('la caché dice 2 y el listado de «Cancelados» llega con 3 filas (total 3): la pestaña dice 3, como el pie', async () => {
    // El Resumen guardó 2; en el SERVIDOR ya hay 3 (una cancelación que llegó a media lectura).
    m.canceladas = 3
    pintar(`tab=cancelled&from=${DESDE}&to=${HASTA}`, c =>
      c.setQueryData(llaveCancelados, {
        groups: [grupo('CANCELLED', 2)],
        filteredGroups: [grupo('CANCELLED', 2)],
        total: 2,
        filteredTotal: 2,
      }),
    )
    await waitFor(() => expect(filas()).toHaveLength(3))
    expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled3')
    // Las tarjetas también: llegaron con esas filas.
    expect(screen.getByText('$300.00')).toBeInTheDocument()
  })

  it('mientras el listado no llega, sigue el número de la caché (abre rápido)', async () => {
    m.canceladas = 3
    m.canceladosColgado = true
    m.listaColgada = true
    pintar(`tab=cancelled&from=${DESDE}&to=${HASTA}`, c =>
      c.setQueryData(llaveCancelados, {
        groups: [grupo('CANCELLED', 2)],
        filteredGroups: [grupo('CANCELLED', 2)],
        total: 2,
        filteredTotal: 2,
      }),
    )
    await waitFor(() => expect(lista().some(p => p.params.statuses === 'CANCELLED')).toBe(true))
    expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled2')
  })

  it('«Activos» le pide sus estados al SERVIDOR: sin ninguna activa, la tabla no enseña las completadas y su número es 0', async () => {
    pintar(`from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    fireEvent.click(pestana('active'))
    await waitFor(() => expect(lista().slice(-1)[0]!.params.statuses).toBe('PENDING,CONFIRMED,PREPARING,READY'))
    await waitFor(() => expect(screen.queryAllByText(/^#D-100\d$/)).toHaveLength(0))
    expect(pestana('active').textContent).toBe('statusTabs.active0')
  })
})

// hz:15ec4b14:D2: el DUEÑO veía 4 cuentas abiertas y había 5; la que faltaba estaba en «Pendiente».
describe('Pedidos · «Activos» cuenta y enseña las cuentas en «Pendiente»', () => {
  const pestana = (llave: string) => screen.getByRole('button', { name: new RegExp(`^statusTabs\\.${llave}`) })
  // Las de siempre son 3001 en adelante; las que entran con la lista abierta, 3000 hacia atrás.
  const pendientes = () => screen.queryAllByText(/^#D-(29|3\d)\d\d$/)

  it('dice cuántas hay antes de tocarla, las enseña al tocarla y las lleva al archivo; «Todos» sigue igual', async () => {
    m.pendientes = 2
    pintar(`from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active2'))
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    expect(pendientes()).toHaveLength(0)

    fireEvent.click(pestana('active'))
    await waitFor(() => expect(pendientes()).toHaveLength(2))
    expect(pestana('active').textContent).toBe('statusTabs.active2')

    fireEvent.click(exportar())
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar' }))
    await waitFor(() => expect(m.cuerpos).toHaveLength(1))
    expect((m.cuerpos[0] as { filters: Params }).filters.statuses).toBe('PENDING,CONFIRMED,PREPARING,READY')
  })

  it('si su resumen falla, no dice «0»: la pestaña va sin número y sus tarjetas dicen «Reintentar»', async () => {
    m.activosFalla = true
    m.pendientes = 2
    pintar(`from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    expect(pestana('active').textContent).toBe('statusTabs.active')
    expect(screen.queryByText('summaryUnavailable')).not.toBeInTheDocument()
    fireEvent.click(pestana('active'))
    expect(await screen.findByText('summaryUnavailable')).toBeInTheDocument()
    await waitFor(() => expect(pendientes()).toHaveLength(2))
  })

  // El MESERO cobra una mesa y la lista se relee sola; sus tarjetas seguían contando la vieja. Ahora las filas de la pestaña abierta y sus
  // números llegan en la misma lectura (founder, 26-dic: «A: pedirlos juntos»).
  describe('una cuenta que se cobra o se abre con el historial a la vista', () => {
    const total = (pesos: string) => screen.queryAllByText(pesos)
    const volverALaVentana = () =>
      act(() => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
      })
    const deActivos = () => resumenes().filter(p => p.params.statuses?.includes('PENDING'))
    afterEach(() => {
      focusManager.setFocused(undefined)
      // La pantalla se va primero: al desmontarla, el pie todavía puede volver a ponerse a vigilar.
      cleanup()
      vi.unstubAllGlobals()
    })
    /** Abre el historial con esas cuentas pendientes y espera los números de las pestañas. */
    const abrir = async (n: number, antes?: (c: QueryClient) => void) => {
      m.pendientes = n
      pintar(`from=${DESDE}&to=${HASTA}`, antes)
      await waitFor(() => expect(pestana('active').textContent).toBe(`statusTabs.active${n}`))
      await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    }

    it('al tocar «Activos», las tarjetas dicen lo mismo que la lista, y todo llega en una sola lectura', async () => {
      await abrir(3)
      m.pendientes = 2
      const antes = resumenes().length
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(pendientes()).toHaveLength(2))
      expect(total('$200.00')).toHaveLength(1)
      expect(total('$300.00')).toHaveLength(0)
      expect(resumenes()).toHaveLength(antes + 3)
    })

    it('al volver a la ventana con «Activos» abierto, la lista y las tarjetas cambian juntas', async () => {
      await abrir(3)
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(pendientes()).toHaveLength(3))
      expect(total('$300.00')).toHaveLength(1)
      m.pendientes = 2
      volverALaVentana()
      await waitFor(() => expect(pendientes()).toHaveLength(2))
      expect(total('$200.00')).toHaveLength(1)
      // Al salir de la pestaña, su número sigue siendo el que acaba de leer.
      fireEvent.click(pestana('all'))
      await waitFor(() => expect(pendientes()).toHaveLength(0))
      expect(pestana('active').textContent).toBe('statusTabs.active2')
    })

    it('un resumen que ya iba en camino cuando se cobró no pisa lo que trajo la lista (Codex r3 · H2)', async () => {
      let soltar = () => {}
      m.activosEnCamino = new Promise<void>(r => (soltar = r))
      m.pendientes = 1
      pintar(`from=${DESDE}&to=${HASTA}`)
      await waitFor(() => expect(deActivos()).toHaveLength(1))
      m.activosEnCamino = null
      m.pendientes = 0
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active0'))
      await act(async () => {
        soltar()
        await new Promise(r => setTimeout(r, 50))
      })
      expect(total('$100.00')).toHaveLength(0)
      fireEvent.click(pestana('all'))
      await waitFor(() => expect(screen.queryAllByText(/^#D-100\d$/)).toHaveLength(3))
      expect(pestana('active').textContent).toBe('statusTabs.active0')
    })

    it('se corta el resumen y al reintentar ya se cobró la cuenta: se releen las dos cosas, no sólo los números (Codex r4 · H1)', async () => {
      await abrir(1)
      m.activosFalla = true
      m.alFallar = () => {
        m.activosFalla = false
        m.pendientes = 0
      }
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active0'))
      await waitFor(() => expect(total('$100.00')).toHaveLength(0))
      expect(pendientes()).toHaveLength(0)
    })

    it('«Todos» → «Completados» → «Todos» a media respuesta, con una venta nueva: filas y números de la misma lectura (Codex r4 · H2)', async () => {
      const filas = () => screen.queryAllByText(/^#D-1\d\d\d$/)
      await abrir(0)
      await waitFor(() => expect(total('$300.00')).toHaveLength(1))
      let soltar = () => {}
      m.generalEnCamino = new Promise<void>(r => (soltar = r))
      const antes = lista().length
      volverALaVentana()
      await waitFor(() => expect(lista()).toHaveLength(antes + 1))
      m.cobradas = 4
      fireEvent.click(pestana('completed'))
      await waitFor(() => expect(lista()).toHaveLength(antes + 2))
      fireEvent.click(pestana('all'))
      await act(async () => {
        soltar()
        await new Promise(r => setTimeout(r, 50))
      })
      await waitFor(() => expect(total('$400.00')).toHaveLength(1))
      expect(filas()).toHaveLength(4)
      expect(pestana('all').textContent).toBe('statusTabs.all4')
      expect(pestana('completed').textContent).toBe('statusTabs.completed4')
    })

    it('🔴 entra una venta entre las filas y su resumen: la pestaña y la tarjeta no se quedan con números distintos', async () => {
      await abrir(0)
      await waitFor(() => expect(total('$300.00')).toHaveLength(1))
      let soltar = () => {}
      m.listaEnCamino = new Promise<void>(r => (soltar = r))
      const antes = lista().length
      volverALaVentana()
      await waitFor(() => expect(lista()).toHaveLength(antes + 1))
      m.cobradas = 4
      m.listaEnCamino = null
      await act(async () => {
        soltar()
        await new Promise(r => setTimeout(r, 50))
      })
      expect(pestana('all').textContent).toBe('statusTabs.all4')
      expect(total('$400.00')).toHaveLength(1)
      expect(lista()).toHaveLength(antes + 2)
    })

    it('y desde una tercera pestaña también dicen lo mismo (Codex r6 · H3)', async () => {
      await abrir(1)
      fireEvent.click(screen.getAllByRole('button', { name: /columns\.status/ })[0]!)
      fireEvent.click(await screen.findByLabelText('PENDING'))
      fireEvent.click(screen.getByRole('button', { name: /apply|Aplicar/i }))
      await waitFor(() => expect(pendientes()).toHaveLength(1))
      fireEvent.click(pestana('completed'))
      await waitFor(() => expect(pestana('completed').textContent).toBe('statusTabs.completed0'))
      m.pendientes = 2
      volverALaVentana()
      await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all2'))
      expect(pestana('active').textContent).toBe('statusTabs.active2')
    })

    it('«Todos» con Estado «Pendiente» y «Activos» comparten la lista: también sus números, sin volver a preguntar (Codex r3 · H1)', async () => {
      await abrir(1)
      fireEvent.click(screen.getAllByRole('button', { name: /columns\.status/ })[0]!)
      fireEvent.click(await screen.findByLabelText('PENDING'))
      fireEvent.click(screen.getByRole('button', { name: /apply|Aplicar/i }))
      await waitFor(() => expect(pendientes()).toHaveLength(1))
      expect([pestana('all').textContent, pestana('active').textContent]).toEqual(['statusTabs.all1', 'statusTabs.active1'])
      // Entra otra y se vuelve a la ventana: es la misma lista, así que los dos números cambian juntos (Codex r5 · H4).
      m.pendientes = 2
      volverALaVentana()
      await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all2'))
      expect(pestana('active').textContent).toBe('statusTabs.active2')
      m.pendientes = 1
      volverALaVentana()
      await waitFor(() => expect(pendientes()).toHaveLength(1))
      // La fila y las tarjetas «Total» y «Ticket promedio».
      const cienPesos = total('$100.00').length
      expect(cienPesos).toBeGreaterThan(2)
      m.pendientes = 0
      fireEvent.click(pestana('active'))
      await act(() => new Promise(r => setTimeout(r, 50)))
      expect(pendientes()).toHaveLength(1)
      expect(pestana('active').textContent).toBe('statusTabs.active1')
      // Las tarjetas son las de esas filas, no «$0.00».
      expect(total('$100.00')).toHaveLength(cienPesos)
    })

    describe('se abre una cuenta con «Activos» visto antes en cero', () => {
      /** «Activos» visto en 0, de regreso en «Todos», y su número ya dice 1. */
      const conUnaNueva = async () => {
        let cliente!: QueryClient
        await abrir(0, c => {
          cliente = c
        })
        fireEvent.click(pestana('active'))
        await waitFor(() => expect(lista().slice(-1)[0]!.params.statuses).toMatch(/PENDING/))
        fireEvent.click(pestana('all'))
        await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
        m.pendientes = 1
        await act(() => cliente.refetchQueries({ queryKey: ['orders-infinite'] }))
        await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active1'))
      }

      it('al volver a tocarla, el número no regresa a 0 mientras llega la lista, y la tabla no dice «sin resultados»', async () => {
        await conUnaNueva()
        m.listaColgada = true
        fireEvent.click(pestana('active'))
        await waitFor(() => expect(lista().slice(-1)[0]!.params.statuses).toMatch(/PENDING/))
        expect(pestana('active').textContent).toBe('statusTabs.active1')
        expect(total('$0.00')).toHaveLength(0)
        expect(screen.queryByText('no_results')).not.toBeInTheDocument()
        // «Exportar» arma el archivo en el SERVIDOR y sí las trae: no puede anunciar «≈ 0 resultados» (Codex r8 · H4).
        fireEvent.click(exportar())
        await screen.findByRole('button', { name: 'Exportar' })
        expect(screen.getByRole('dialog').textContent).not.toMatch(/resultados se incluirán/)
      })

      it('si la lista falla, tampoco: dice que no cargó, con «Reintentar» (Codex r3 · H3)', async () => {
        await conUnaNueva()
        m.listaFalla = true
        fireEvent.click(pestana('active'))
        expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
        expect(pestana('active').textContent).toBe('statusTabs.active1')
        expect(screen.queryByText('no_results')).not.toBeInTheDocument()
        m.listaFalla = false
        fireEvent.click(screen.getAllByRole('button', { name: 'retry' })[0]!)
        await waitFor(() => expect(pendientes()).toHaveLength(1))
        expect(pestana('active').textContent).toBe('statusTabs.active1')
      })
    })

    describe('cargar más filas', () => {
      const abrirCien = async () => {
        vigilarElPie()
        await abrir(102)
        fireEvent.click(pestana('active'))
        await waitFor(() => expect(pendientes()).toHaveLength(100))
        await waitFor(() => expect(vigias.size).toBe(1))
      }

      it('🔴 en pausa tampoco cambia el aviso de cuentas por cobrar: al salir o quitarse recorría la tabla (Codex r6 · 4)', async () => {
        m.porCobrar = 1
        await abrirCien()
        const aviso = () => screen.queryByText(/pendientes? de pago|pendiente de pago/)
        await waitFor(() => expect(aviso()).toBeInTheDocument())
        llegarAlPie()
        await waitFor(() => expect(pendientes()).toHaveLength(102))
        m.porCobrar = 0
        await act(() => client.invalidateQueries({ queryKey: ['pay-later-summary'] }))
        volverALaVentana()
        await act(() => new Promise(r => setTimeout(r, 50)))
        expect(aviso()).toBeInTheDocument()
        fireEvent.click(actualizar()!)
        await waitFor(() => expect(aviso()).not.toBeInTheDocument())
      })

      it('no vuelve a pedir los números', async () => {
        await abrirCien()
        const antes = resumenes().length
        llegarAlPie()
        await waitFor(() => expect(pendientes()).toHaveLength(102))
        await act(() => new Promise(r => setTimeout(r, 50)))
        expect(resumenes()).toHaveLength(antes)
        expect(total('$10,200.00')).toHaveLength(1)
      })

      it('🔴 con el negocio vendiendo sin parar siempre avanza, y cada cuenta que faltaba sale una sola vez (Codex r6 · H1)', async () => {
        vigilarElPie()
        await abrir(402)
        fireEvent.click(pestana('active'))
        await waitFor(() => expect(pendientes()).toHaveLength(100))
        // Con cada página entra una cuenta nueva y se cobra una ya vista: antes, cada choque regresaba a la primera.
        m.alPedirOtraPagina = () => {
          m.pendientes += 1
          m.nuevasArriba += 1
          m.seCobraron.push(m.nuevasArriba)
        }
        for (const van of [200, 300, 400, 402]) {
          await waitFor(() => expect(vigias.size).toBe(1))
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(van))
        }
        expect(pendientes().map(f => f.textContent)).toEqual(Array.from({ length: 402 }, (_, i) => `#D-${3001 + i}`))
        expect(vigias.size).toBe(0)
        // Se queda quieta, y lo dice; «Actualizar» vuelve a la primera página, con lo que entró mientras tanto.
        m.alPedirOtraPagina = null
        fireEvent.click(actualizar()!)
        await waitFor(() => expect(pendientes()).toHaveLength(100))
        expect(pendientes()[0].textContent).toBe('#D-2997')
        expect(actualizar()).toBeNull()
      })

      it('si la página que sigue falla, se quedan las primeras 100 con su aviso, y «Cargar más» lo intenta otra vez (Codex r5 · H1)', async () => {
        await abrirCien()
        m.listaFalla = true
        llegarAlPie()
        expect(await screen.findByText('loadFailure.partial')).toBeInTheDocument()
        expect(pendientes()).toHaveLength(100)
        // Hasta abajo no se ve el aviso, y solo no insiste.
        expect(vigias.size).toBe(0)
        m.listaFalla = false
        fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
        await waitFor(() => expect(pendientes()).toHaveLength(102))
        expect(screen.queryByText('loadFailure.partial')).not.toBeInTheDocument()
      })

      it('un SERVIDOR anterior, que no dice hasta dónde llegó, sigue por número de página, sin repetir ninguna', async () => {
        m.servidorAnterior = true
        await abrirCien()
        m.nuevasArriba = 1
        llegarAlPie()
        await waitFor(() => expect(pendientes()).toHaveLength(101))
        expect(lista().slice(-1)[0]!.params).toMatchObject({ page: 2 })
        expect(new Set(pendientes().map(f => f.textContent)).size).toBe(101)
      })

      it('mientras se relee también avanza: el toque interrumpe la relectura, y la lista queda en pausa', async () => {
        await abrirCien()
        m.listaColgada = true
        volverALaVentana()
        await waitFor(() => expect(client.isFetching({ queryKey: ['orders-infinite'] })).toBe(1))
        m.listaColgada = false
        fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
        await waitFor(() => expect(pendientes()).toHaveLength(102))
        expect(client.isFetching({ queryKey: ['orders-infinite'] })).toBe(0)
        expect(actualizar()).toBeInTheDocument()
      })

      describe('la lista en pausa (Codex r8 · H1, H2 y H3)', () => {
        const pantalla = () => ({
          pestanas: ['all', 'active', 'completed', 'cancelled'].map(p => pestana(p).textContent),
          filas: pendientes().map(f => f.textContent),
          tarjetas: total('$10,200.00').length,
        })
        /** «Activos» con sus 102 cuentas a la vista, y el SERVIDOR que ya cambió todo. */
        const enPausa = async () => {
          await abrirCien()
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(102))
          Object.assign(m, { pendientes: 104, nuevasArriba: 3, cobradas: 9, canceladas: 7 })
        }

        it('volver a la ventana, un aviso o «Reintentar» de otra lectura no mueven nada: ni filas, ni pestañas, ni tarjetas', async () => {
          await enPausa()
          const antes = pantalla()
          const pedidas = m.pedidas.length
          expect(antes).toMatchObject({
            tarjetas: 1,
            pestanas: ['statusTabs.all3', 'statusTabs.active102', expect.anything(), 'statusTabs.cancelled2'],
          })
          volverALaVentana()
          act(() => void client.invalidateQueries())
          await act(() => new Promise(r => setTimeout(r, 50)))
          expect(m.pedidas.slice(pedidas).filter(p => /\/orders(\/summary)?$/.test(p.url))).toEqual([])
          expect(pantalla()).toEqual(antes)
          // El pie no dice «de 102»: ese total es de cuando se abrió.
          expect(screen.queryByText('Mostrando {{loaded}} de {{total}}')).not.toBeInTheDocument()
          // Y el archivo se arma con lo de ahora: no anuncia cuántas.
          fireEvent.click(exportar())
          await screen.findByRole('button', { name: 'Exportar' })
          expect(screen.getByRole('dialog').textContent).not.toMatch(/resultados se incluirán/)
        })

        it('«Actualizar» pide sólo la primera página, cambia todo junto y la lista vuelve a estar en vivo', async () => {
          await enPausa()
          const antes = lista().length
          fireEvent.click(actualizar()!)
          await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active104'))
          expect(pendientes().map(f => f.textContent)).toEqual(Array.from({ length: 100 }, (_, i) => `#D-${2998 + i}`))
          await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all9'))
          await waitFor(() => expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled7'))
          expect(total('$10,400.00')).toHaveLength(1)
          expect(
            lista()
              .slice(antes)
              .map(p => p.params.page),
          ).toEqual([1])
          expect(actualizar()).toBeNull()
          m.pendientes = 105
          volverALaVentana()
          await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active105'))
        })

        it('un cambio hecho aquí mismo sí se ve: la lista vuelve a empezar', async () => {
          await enPausa()
          act(() => releerVentasYPagos(client, 'v1'))
          await waitFor(() => expect(pendientes()[0]?.textContent).toBe('#D-2998'))
          expect(pendientes()).toHaveLength(100)
          expect(actualizar()).toBeNull()
        })

        it('al volver a la pestaña empieza por su primera página, recién leída', async () => {
          await enPausa()
          fireEvent.click(pestana('all'))
          await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all9'))
          expect(actualizar()).toBeNull()
          fireEvent.click(pestana('active'))
          await waitFor(() => expect(pendientes()[0]?.textContent).toBe('#D-2998'))
          expect(pendientes()).toHaveLength(100)
          expect(actualizar()).toBeNull()
        })

        it('🔴 lo que uno borra no regresa por seguir bajando mientras se relee (Codex r9 · H2)', async () => {
          await abrirCien()
          let soltar = () => {}
          m.listaEnCamino = new Promise<void>(r => (soltar = r))
          m.seCobraron = [99]
          act(() => releerVentasYPagos(client, 'v1'))
          llegarAlPie()
          m.listaEnCamino = null
          act(() => soltar())
          await waitFor(() => expect(pendientes()).toHaveLength(100))
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(101))
          expect(screen.queryByText('#D-3099')).not.toBeInTheDocument()
        })

        it('🔴 una relectura con otros números que ya iba en camino no mueve la pantalla al bajar, ni gana después a «Actualizar» (Codex r9 · H3, r10 · H4)', async () => {
          await abrirCien()
          let soltar = () => {}
          m.generalEnCamino = new Promise<void>(r => (soltar = r))
          m.cobradas = 4
          volverALaVentana()
          await waitFor(() => expect(client.isFetching({ queryKey: ['orders-infinite'] })).toBe(1))
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(102))
          m.generalEnCamino = null
          m.cobradas = 6
          await act(async () => {
            soltar()
            await new Promise(r => setTimeout(r, 50))
          })
          expect(pestana('all').textContent).toBe('statusTabs.all3')
          fireEvent.click(actualizar()!)
          await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all6'))
          await waitFor(() => expect(vigias.size).toBe(1))
        })

        it('🔴 «Actualizar» y bajar enseguida: ninguna pestaña se queda con el número de antes (Codex r10 · H1)', async () => {
          await enPausa()
          let soltar = () => {}
          m.generalEnCamino = new Promise<void>(r => (soltar = r))
          fireEvent.click(actualizar()!)
          await act(() => new Promise(r => setTimeout(r, 50)))
          // El general tarda: la lista lo espera, así que todavía no hay a dónde bajar.
          expect(vigias.size).toBe(0)
          act(() => soltar())
          await waitFor(() => expect(vigias.size).toBe(1))
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(104))
          expect(['all', 'active', 'cancelled'].map(p => pestana(p).textContent)).toEqual([
            'statusTabs.all9',
            'statusTabs.active104',
            'statusTabs.cancelled7',
          ])
        })

        it('🔴 una página que ya se dejó, de otra versión del SERVIDOR, no reinicia la lista nueva (Codex r10 · H2)', async () => {
          await enPausa()
          fireEvent.click(actualizar()!)
          await waitFor(() => expect(vigias.size).toBe(1))
          let soltar = () => {}
          m.listaEnCamino = new Promise<void>(r => (soltar = r))
          m.servidorAnterior = true
          llegarAlPie()
          await waitFor(() => expect(actualizar()).not.toBeNull())
          m.listaEnCamino = null
          fireEvent.click(actualizar()!)
          await waitFor(() => expect(vigias.size).toBe(1))
          const antes = lista().length
          await act(async () => {
            soltar()
            await new Promise(r => setTimeout(r, 50))
          })
          expect(lista()).toHaveLength(antes)
          expect(pendientes()).toHaveLength(100)
        })

        it('sin internet, «Reintentar» pide la página que falta y no relee las que ya se ven (Codex r9 · H4)', async () => {
          vigilarElPie()
          await abrir(202)
          fireEvent.click(pestana('active'))
          await waitFor(() => expect(pendientes()).toHaveLength(100))
          await waitFor(() => expect(vigias.size).toBe(1))
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(200))
          await waitFor(() => expect(vigias.size).toBe(1))
          const antes = lista().length
          act(() => onlineManager.setOnline(false))
          try {
            llegarAlPie()
            fireEvent.click((await screen.findAllByRole('button', { name: 'retry' }))[0]!)
          } finally {
            act(() => onlineManager.setOnline(true))
          }
          await waitFor(() => expect(pendientes()).toHaveLength(202))
          expect(
            lista()
              .slice(antes)
              .map(p => p.params.page),
          ).toEqual([3])
        })

        it('elegir en «Estado» los mismos que ya pide la pestaña empieza la lista de nuevo, no la deja cargando (Codex r9 · H1)', async () => {
          vigilarElPie()
          m.pendientes = 102
          m.estados = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY']
          pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
          fireEvent.click(pestana('active'))
          await waitFor(() => expect(pendientes()).toHaveLength(100))
          await waitFor(() => expect(vigias.size).toBe(1))
          llegarAlPie()
          await waitFor(() => expect(pendientes()).toHaveLength(102))
          fireEvent.click(screen.getByRole('button', { name: /^columns\.status/ }))
          for (const estado of m.estados) fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(estado) }))
          fireEvent.click(screen.getByRole('button', { name: /apply|Aplicar/ }))
          await waitFor(() => expect(pendientes()).toHaveLength(100))
          expect(exportar()).toBeEnabled()
          expect(actualizar()).toBeNull()
        })

        // El SERVIDOR nuevo la ordena por su fecha; el anterior, por su última edición: juntas se saltan ventas.
        it.each([true, false])(
          'si el SERVIDOR cambia de versión a media lista (regresa: %s), empieza de nuevo (Codex r9 · H7)',
          async regresa => {
            m.servidorAnterior = !regresa
            await abrirCien()
            m.servidorAnterior = regresa
            const antes = lista().length
            llegarAlPie()
            await waitFor(() => expect(lista().length - antes).toBe(2))
            expect(
              lista()
                .slice(antes)
                .map(p => p.params.page),
            ).toEqual([2, 1])
            await waitFor(() => expect(pendientes()).toHaveLength(100))
            await waitFor(() => expect(actualizar()).toBeNull())
            await waitFor(() => expect(vigias.size).toBe(1))
            llegarAlPie()
            await waitFor(() => expect(pendientes()).toHaveLength(102))
          },
        )

        it('y si ya no conoce «Con productos anulados», no junta cuentas sin confirmar: quita el filtro (Codex r9 · H8)', async () => {
          vigilarElPie()
          m.pendientes = 102
          pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
          fireEvent.click(pestana('active'))
          await waitFor(() => expect(pendientes()).toHaveLength(100))
          await waitFor(() => expect(vigias.size).toBe(1))
          m.servidorAnterior = true
          m.resumenConFiltro = 'viejo'
          llegarAlPie()
          await waitFor(() => expect(direccion().get('withVoids')).toBeNull())
          await waitFor(() => expect(vigias.size).toBe(1))
          expect(pendientes()).toHaveLength(100)
        })

        it('si «Actualizar» falla, dice que no cargó, con «Reintentar»', async () => {
          await enPausa()
          m.listaFalla = true
          fireEvent.click(actualizar()!)
          expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
          expect(screen.queryByText('no_results')).not.toBeInTheDocument()
          m.listaFalla = false
          fireEvent.click(screen.getAllByRole('button', { name: 'retry' })[0]!)
          await waitFor(() => expect(pendientes()).toHaveLength(100))
        })
      })

      it('sin internet y con una relectura en pausa, tampoco: ese toque se perdería (Codex r6 · H6)', async () => {
        await abrirCien()
        onlineManager.setOnline(false)
        try {
          volverALaVentana()
          await waitFor(() => expect(vigias.size).toBe(0))
          expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument()
          expect(pendientes()).toHaveLength(100)
        } finally {
          act(() => onlineManager.setOnline(true))
        }
        await waitFor(() => expect(vigias.size).toBe(1))
        llegarAlPie()
        await waitFor(() => expect(pendientes()).toHaveLength(102))
      })
    })

    it('si su resumen falla al releerse, las tarjetas no enseñan las de antes: «Reintentar» trae filas y números juntos', async () => {
      await abrir(3)
      m.activosFalla = true
      m.pendientes = 2
      const antes = deActivos().length
      fireEvent.click(pestana('active'))
      expect(await screen.findByText('summaryUnavailable')).toBeInTheDocument()
      await waitFor(() => expect(pendientes()).toHaveLength(2))
      expect(total('$300.00')).toHaveLength(0)
      await act(() => new Promise(r => setTimeout(r, 300)))
      // Un reintento, y no se queda pidiéndolo.
      expect(deActivos().length - antes).toBe(2)

      m.activosFalla = false
      m.pendientes = 1
      fireEvent.click(screen.getByRole('button', { name: 'retry' }))
      await waitFor(() => expect(pendientes()).toHaveLength(1))
      expect(screen.queryByText('summaryUnavailable')).not.toBeInTheDocument()
      expect(pestana('active').textContent).toBe('statusTabs.active1')
    })

    it('si sólo falla el número de otra pestaña, la lista no espera ni se repite: esa pestaña va sin número, nunca con el de antes', async () => {
      await abrir(3)
      m.activosFalla = true
      m.cobradas = 5
      const antes = lista().length
      volverALaVentana()
      await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all5'))
      expect(pestana('active').textContent).toBe('statusTabs.active')
      expect(total('$500.00')).toHaveLength(1)
      await act(() => new Promise(r => setTimeout(r, 300)))
      expect(lista()).toHaveLength(antes + 1)
      m.activosFalla = false
      volverALaVentana()
      await waitFor(() => expect(pestana('active').textContent).toBe('statusTabs.active3'))
    })

    it('si el SERVIDOR deja de entender «Con productos anulados» a media sesión, «Activos» quita el filtro y no deja exportar con él (Codex r3 · H5)', async () => {
      m.pendientes = 2
      pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
      await waitFor(() => expect(exportar()).toBeEnabled())
      m.resumenConFiltro = 'viejo'
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(direccion().get('withVoids')).toBeNull())
      await waitFor(() => expect(lista().slice(-1)[0]!.params.withVoids).toBeUndefined())
    })

    it('mientras se espera la confirmación de «Activos» no se exporta, ni si su última lectura falló (Codex r4 · H4)', async () => {
      m.pendientes = 2
      pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
      await waitFor(() => expect(exportar()).toBeEnabled())
      let soltar = () => {}
      m.activosEnCamino = new Promise<void>(r => (soltar = r))
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(lista().slice(-1)[0]!.params.statuses).toMatch(/PENDING/))
      expect(exportar()).toBeDisabled()
      act(() => soltar())
      await waitFor(() => expect(exportar()).toBeEnabled())
      m.activosFalla = true
      volverALaVentana()
      await waitFor(() => expect(exportar()).toBeDisabled())
      await waitFor(() => expect(client.isFetching({ queryKey: ['orders-infinite'] })).toBe(0))
      expect(exportar()).toBeDisabled()
    })

    it('si su última lectura falló, bajar a cargar más no la da por confirmada: la vuelve a pedir (Codex r5 · H3)', async () => {
      vigilarElPie()
      m.pendientes = 102
      pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(pendientes()).toHaveLength(100))
      await waitFor(() => expect(exportar()).toBeEnabled())
      m.activosFalla = true
      volverALaVentana()
      expect(await screen.findByText('loadFailure.partial')).toBeInTheDocument()
      expect(vigias.size).toBe(0)
      expect(exportar()).toBeDisabled()
      const antes = resumenes().length
      m.activosFalla = false
      fireEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
      await waitFor(() => expect(exportar()).toBeEnabled())
      expect(resumenes().length).toBeGreaterThan(antes)
      expect(vigias.size).toBe(1)
    })

    it('ya confirmado, «Exportar» no se apaga cada vez que la lista se pone al día (Codex r7 · H5)', async () => {
      m.pendientes = 2
      pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
      fireEvent.click(pestana('active'))
      await waitFor(() => expect(pendientes()).toHaveLength(2))
      await waitFor(() => expect(exportar()).toBeEnabled())
      m.listaColgada = true
      volverALaVentana()
      await waitFor(() => expect(client.isFetching({ queryKey: ['orders-infinite'] })).toBe(1))
      await act(() => new Promise(r => setTimeout(r, 50)))
      expect(exportar()).toBeEnabled()
    })

    it('si «Activos» no se pudo confirmar, no enseña esas filas: dice que no cargó, con «Reintentar» (Codex r4 · H4)', async () => {
      m.pendientes = 2
      m.activosFalla = true
      pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
      await waitFor(() => expect(exportar()).toBeEnabled())
      fireEvent.click(pestana('active'))
      expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
      expect(pendientes()).toHaveLength(0)
      expect(exportar()).toBeDisabled()
      m.activosFalla = false
      fireEvent.click(screen.getAllByRole('button', { name: 'retry' })[0]!)
      await waitFor(() => expect(pendientes()).toHaveLength(2))
      expect(exportar()).toBeEnabled()
    })
  })

  it('con «Con productos anulados» y un SERVIDOR que no lo entiende, su número no se pinta', async () => {
    m.pendientes = 2
    m.compuerta = new Promise<void>(() => {})
    m.resumenConFiltro = 'viejo'
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(resumenes().some(p => p.params.withVoids === '1')).toBe(true))
    expect(pestana('active').textContent).toBe('statusTabs.active')
  })
})

// hz:0dc01bdd:D7: el importe, la propina y la pestaña filtraban sólo en el navegador; el archivo salía con todas las ventas.
describe('Pedidos · el archivo lleva lo mismo que filtra la pantalla', () => {
  const pestana = (llave: string) => screen.getByRole('button', { name: new RegExp(`^statusTabs\\.${llave}`) })

  it('importe y pestaña llegan iguales a la lista, a su resumen y al archivo, y el diálogo los dice', async () => {
    pintar(`from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    fireEvent.click(pestana('completed'))
    fireEvent.click(screen.getAllByText('columns.total')[0])
    fireEvent.change(await screen.findByPlaceholderText('0.00'), { target: { value: '99.5' } })
    fireEvent.click(screen.getByText('Aplicar'))

    const filtro = { totalOp: 'gt', totalValue: '99.5' }
    await waitFor(() => expect(lista().slice(-1)[0]!.params).toMatchObject({ statuses: 'COMPLETED', ...filtro }))
    // El orden por creación se pide: el SERVIDOR deja el de antes a los paneles que ya estaban abiertos (Codex r8 · H7).
    expect(lista().every(p => p.params.orden === 'creacion')).toBe(true)
    expect(resumenes().some(p => p.params.totalValue === '99.5')).toBe(true)

    await waitFor(() => expect(exportar()).toBeEnabled())
    fireEvent.click(exportar())
    const enviar = await screen.findByRole('button', { name: 'Exportar' })
    expect(screen.getByRole('dialog').textContent).toMatch(/> \$99\.50/)
    fireEvent.click(enviar)
    await waitFor(() => expect(m.cuerpos).toHaveLength(1))
    expect((m.cuerpos[0] as { filters: Params }).filters).toMatchObject({ statuses: 'COMPLETED', ...filtro })
  })

  it('cada lectura de la lista (otra pestaña, volver a la ventana) trae todos los números, una sola vez (Codex r1 #3)', async () => {
    pintar(`from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    await waitFor(() => expect(lista()).toHaveLength(1))
    try {
      expect(resumenes()).toHaveLength(3)
      const antes = resumenes().length
      fireEvent.click(pestana('completed'))
      await waitFor(() => expect(resumenes()).toHaveLength(antes + 3))
      await waitFor(() => expect(pestana('completed').textContent).toBe('statusTabs.completed3'))
      act(() => {
        focusManager.setFocused(false)
        focusManager.setFocused(true)
      })
      await waitFor(() => expect(resumenes()).toHaveLength(antes + 6))
      await act(() => new Promise(r => setTimeout(r, 300)))
      expect(resumenes()).toHaveLength(antes + 6)
    } finally {
      focusManager.setFocused(undefined)
    }
  })
})

describe('Pedidos · con el filtro, un resumen sin la marca no se pinta (Codex A r3 · R1)', () => {
  const llaveConFiltro = ['orders-summary', 'v1', [], [], [], [], { from: new Date(DESDE), to: new Date(HASTA) }, '', null, null, true]
  const pestana = (llave: string) => screen.getByRole('button', { name: new RegExp(`^statusTabs\\.${llave}`) })

  it('una respuesta sin `withVoids: true` que guardó el Resumen (SERVIDOR anterior): «Todos» sin número y las tarjetas como cargando', async () => {
    // El SERVIDOR anterior ignora el filtro: su total (40) es de TODAS las cuentas.
    const sinMarca = { groups: [grupo('COMPLETED', 40)], filteredGroups: [grupo('COMPLETED', 40)], total: 40, filteredTotal: 40 }
    m.compuerta = new Promise<void>(() => {})
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`, c => c.setQueryData(llaveConFiltro, sinMarca))
    await waitFor(() => expect(resumenes().some(p => p.params.withVoids === '1')).toBe(true))
    expect(pestana('all').textContent).toBe('statusTabs.all')
    expect(pestana('completed').textContent).toBe('statusTabs.completed')
    expect(document.body.textContent).not.toMatch(/40/)
  })

  it('con la marca, el número sí se ve (el que guardó el Resumen, mientras Pedidos lo vuelve a confirmar)', async () => {
    m.compuerta = new Promise<void>(() => {})
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`, c => c.setQueryData(llaveConFiltro, resumen({ withVoids: true })))
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
  })
})

describe('Pedidos · las pestañas nunca dependen del resumen general (Codex A r2 · R3)', () => {
  const pestana = (llave: string) => screen.getByRole('button', { name: new RegExp(`^statusTabs\\.${llave}`) })
  const LLAVES = ['all', 'active', 'completed', 'cancelled']

  it('con la caché fría al tocar «Cancelados» (el resumen general todavía no llega), las cuatro pestañas siguen a la vista', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(lista().some(p => p.params.withVoids === '1')).toBe(true))
    m.resumenGeneral = 'colgado'
    fireEvent.click(pestana('cancelled'))
    await waitFor(() => expect(lista().some(p => p.params.statuses === 'CANCELLED')).toBe(true))
    for (const llave of LLAVES) expect(pestana(llave)).toBeInTheDocument()
    // Sus números sólo cuando se conocen: el de «Cancelados» sí (su propia lectura), los otros tres todavía no.
    await waitFor(() => expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled2'))
    expect(pestana('all').textContent).toBe('statusTabs.all')
    expect(pestana('completed').textContent).toBe('statusTabs.completed')
  })

  it('si el resumen general falla, en «Cancelados» las cuatro pestañas siguen a la vista (sin sus números) y sus tarjetas también', async () => {
    m.resumenGeneral = 'falla'
    pintar(`tab=cancelled&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled2'))
    for (const llave of LLAVES) expect(pestana(llave)).toBeInTheDocument()
    expect(pestana('all').textContent).toBe('statusTabs.all')
    expect(screen.queryByText('summaryUnavailable')).not.toBeInTheDocument()
  })

  it('si el resumen general falla en «Todos», las pestañas siguen y sólo las tarjetas dicen «Reintentar»', async () => {
    m.resumenGeneral = 'falla'
    pintar(`from=${DESDE}&to=${HASTA}`)
    expect(await screen.findByText('summaryUnavailable')).toBeInTheDocument()
    for (const llave of LLAVES) expect(pestana(llave)).toBeInTheDocument()
    // «Todos» (la activa) dice el total de su propio listado; «Completados» no lo sabe sin el resumen.
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
    expect(pestana('completed').textContent).toBe('statusTabs.completed')
  })
})

// Hasta el 26-dic «Exportar» se apagaba en cada relectura, por si el SERVIDOR regresaba a una versión sin el filtro (Codex A r2 · R2). Esa
// versión es de antes del 2-dic-2026, y con la lista en vivo el botón no volvía a prenderse mientras el negocio vendía (Codex D2 r7 · H5).
describe('Pedidos · «Exportar» con el filtro ya confirmado', () => {
  it('sigue prendido mientras se vuelve a leer, también en el diálogo; si la respuesta ya no confirma, se quita el filtro', async () => {
    pintar(`withVoids=1&from=${DESDE}&to=${HASTA}`)
    await waitFor(() => expect(exportar()).toBeEnabled())
    fireEvent.click(exportar())
    const enviar = await screen.findByRole('button', { name: 'Exportar' })

    let soltar = () => {}
    m.compuerta = new Promise<void>(r => (soltar = r))
    void client.invalidateQueries({ queryKey: ['orders-summary'] })
    void client.invalidateQueries({ queryKey: ['orders-infinite'] })
    await waitFor(() => expect(client.isFetching()).toBeGreaterThan(0))
    await act(() => new Promise(r => setTimeout(r, 50)))
    expect(enviar).toBeEnabled()

    m.resumenConFiltro = 'viejo'
    soltar()
    await waitFor(() => expect(direccion().get('withVoids')).toBeNull())
  })
})

describe('Resumen de ventas → Pedidos: el renglón y Pedidos leen la MISMA entrada de la caché (Codex A r2 · R1)', () => {
  /** Pinta el renglón del Resumen con el periodo y devuelve las direcciones de sus dos enlaces. */
  async function enlacesDelRenglon() {
    const { renglon, ...out } = await pintarRenglon()
    renglon.unmount()
    return out
  }
  async function pintarRenglon() {
    client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1 } } })
    const renglon = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CancelacionesDelPeriodo venueId="v1" fullBasePath="" startDate={DESDE} endDate={HASTA} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const canceladas = await screen.findByRole('link', { name: 'salesSummary.cancellations.cancelled' })
    const anuladas = screen.getByRole('link', { name: 'salesSummary.cancellations.withVoids' })
    return { renglon, canceladas: canceladas.getAttribute('href')!, anuladas: anuladas.getAttribute('href')! }
  }
  const abrirPedidos = (href: string) =>
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[href]}>
          <Routes>
            <Route path="/orders" element={<Orders />} />
          </Routes>
          <Direccion />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  const pestana = (llave: string) => screen.getByRole('button', { name: new RegExp(`^statusTabs\\.${llave}`) })

  it('la cifra de canceladas: «Cancelados» abre con el mismo número desde el primer momento', async () => {
    const { canceladas } = await enlacesDelRenglon()
    // Si Pedidos tuviera su propia entrada no sabría el número: ni la lista ni su resumen contestan.
    m.canceladosColgado = true
    m.listaColgada = true
    abrirPedidos(canceladas)
    await waitFor(() => expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled2'))
  })

  it('aviso de una cancelación y clic a los 0.5 s (antes de que el renglón relea): Pedidos vuelve a pedir el conteo y termina en el número nuevo (Codex A r3 · R1)', async () => {
    const { renglon, canceladas } = await pintarRenglon()
    const pedidasAntes = resumenes().filter(p => p.params.statuses === 'CANCELLED').length
    // CAJERA cancela otra cuenta: el SERVIDOR ya tiene 3 y avisa.
    m.canceladas = 3
    act(() => void (m.manejadores['order_updated'] ?? []).forEach(fn => fn({ orderId: 'o9', venueId: 'v1' })))
    await act(async () => void (await new Promise(r => setTimeout(r, 500))))
    // DUEÑO toca la cifra a los 0.5 s: el renglón se va (y con él su temporizador de 2 s).
    renglon.unmount()
    abrirPedidos(canceladas)
    await waitFor(() => expect(pestana('cancelled').textContent).toBe('statusTabs.cancelled3'))
    expect(resumenes().filter(p => p.params.statuses === 'CANCELLED').length).toBeGreaterThan(pedidasAntes)
  })

  it('la cifra de productos anulados: Pedidos abre con el mismo total mientras lo vuelve a confirmar', async () => {
    const { anuladas } = await enlacesDelRenglon()
    expect(new URLSearchParams(anuladas.split('?')[1]).get('withVoids')).toBe('1')
    m.compuerta = new Promise<void>(() => {})
    abrirPedidos(anuladas)
    // El total (3) es el de la entrada que llenó el renglón: la lectura nueva de Pedidos sigue detenida.
    await waitFor(() => expect(pestana('all').textContent).toBe('statusTabs.all3'))
  })
})

describe('Pedidos · día de negocio (hz:117e7d39:D6, foco 5)', () => {
  afterEach(() => vi.useRealTimers())

  it('el rango por omisión (365 días) va de las 4:00 a las 3:59:59.999 y elegirlo otra vez no escribe la dirección', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T07:30:00.000Z')) // 1:30 del 6-dic: el día de negocio que corre es el 5
    pintar('')
    await waitFor(() => expect(lista().length).toBeGreaterThan(0))
    expect(lista()[0].params).toMatchObject({ startDate: '2025-12-05T10:00:00.000Z', endDate: '2026-12-06T09:59:59.999Z' })
    expect(m.selector?.horaDeCorte).toBe(4)
    expect(screen.getByText('dateRange.leyendaDelCorte')).toBeInTheDocument()

    // El selector devuelve el mismo rango por omisión (lo que da con la hora del corte): la dirección se queda sin fechas.
    act(() => m.selector?.onUpdate?.({ range: { from: new Date('2025-12-05T10:00:00.000Z'), to: new Date('2026-12-06T09:59:59.999Z') } }))
    await new Promise(r => setTimeout(r, 50))
    expect(direccion().get('from')).toBeNull()
    expect(direccion().get('to')).toBeNull()

    // Control: otro rango sí se escribe.
    act(() => m.selector?.onUpdate?.({ range: { from: new Date('2026-12-01T10:00:00.000Z'), to: new Date('2026-12-06T09:59:59.999Z') } }))
    await waitFor(() => expect(direccion().get('from')).toBe('2026-12-01T10:00:00.000Z'))
  })
})
