import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, MemoryRouter, RouterProvider, useParams } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { KeepScroll } from '@/components/KeepScroll'
import i18n from '@/i18n'
import en from '@/locales/en/businesses.json'
import es from '@/locales/es/businesses.json'
import type { Cifras, PanelAlert, PanelDeNegocios, PanelScope, RenglonDeSucursal } from '@/services/businessPanel.service'
import { BusinessPanel } from '../BusinessPanel'

const m = vi.hoisted(() => ({ get: vi.fn(), user: null as object | null, sesion: [] as object[], graficaPintada: vi.fn() }))
vi.mock('@/api', async original => ({ ...(await original<object>()), default: { get: (...a: unknown[]) => m.get(...a) } }))
vi.mock('../components/PanelChart', async original => {
  const { PanelChart } = await original<typeof import('../components/PanelChart')>()
  return {
    PanelChart: (props: Parameters<typeof PanelChart>[0]) => {
      m.graficaPintada()
      return <PanelChart {...props} />
    },
  }
})
// «jardin» es de marca blanca: su enlace lleva /wl. En «ajena» sólo trabaja.
const timezone = 'America/Mexico_City'
const DE_LA_SESION: { id: string; organizationId: string; timezone: string; role?: string }[] = [
  { id: 'id-centro', organizationId: 'a', timezone, role: 'OWNER' },
  { id: 'id-jardin', organizationId: 'a', timezone, role: 'OWNER' },
  { id: 'id-puerto', organizationId: 'b', timezone, role: 'OWNER' },
  { id: 'id-ajena', organizationId: 'c', timezone, role: 'MANAGER' },
]
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: m.user,
    allVenues: m.sesion,
    getVenueBySlug: (slug: string) => ({ slug, marca: slug === 'jardin' }),
    getVenueBasePath: (v: { slug: string; marca?: boolean }) => (v.marca ? `/wl/venues/${v.slug}` : `/venues/${v.slug}`),
  }),
}))

const TODOS: PanelScope = { kind: 'ALL' }
const NORTE: PanelScope = { kind: 'ORGANIZATION', organizationId: 'a' }

const cifras = (netSales: number, o: Partial<Cifras> = {}): Cifras => ({
  netSales,
  grossSales: netSales + 1_000,
  discounts: 0,
  refunds: 0,
  unpaid: 0,
  transactions: 10,
  averageSale: 100,
  collected: 1_000,
  ...o,
})

const sucursal = (name: string, o: Partial<RenglonDeSucursal> = {}): RenglonDeSucursal => {
  const slug = name
    .normalize('NFD')
    .replace(/[^a-z]/gi, '')
    .toLowerCase()
  return {
    venueId: `id-${slug}`,
    slug,
    name,
    organizationId: 'a',
    currency: 'MXN',
    timezone: 'America/Mexico_City',
    state: 'open',
    current: cifras(100),
    compare: cifras(100),
    lastSaleAt: '2027-01-15T21:58:00Z',
    ...o,
  }
}

const CENTRO = sucursal('Centro', { current: cifras(20_000, { unpaid: 6_240 }), compare: cifras(18_000) })
const JARDIN = sucursal('Jardín', { current: cifras(10_000), compare: cifras(12_000), lastSaleAt: '2027-01-15T17:40:00Z' })
const PUERTO = sucursal('Puerto', { organizationId: 'b', current: cifras(18_250), compare: cifras(15_562) })

/** En la lista del SERVIDOR salen todas las suyas, también las cerradas y sin importar qué se pidió. */
const opcion = (v: RenglonDeSucursal) => ({
  venueId: v.venueId,
  name: v.name,
  organizationName: v.organizationId === 'b' ? 'Negocio Sur' : 'Negocio Norte',
  closed: v.state === 'closed',
})

// Viernes 15 de enero de 2027, 4:02 p. m. en Ciudad de México.
const panel = (o: Partial<PanelDeNegocios> = {}): PanelDeNegocios => ({
  asOf: '2027-01-15T22:02:00Z',
  period: {
    kind: 'today',
    from: '2027-01-15',
    to: '2027-01-15',
    untilSameTime: true,
    compareFrom: '2027-01-08',
    compareTo: '2027-01-08',
    compareMode: 'same_weekday',
    timezone,
  },
  totals: [{ currency: 'MXN', current: cifras(48_250, { unpaid: 6_240 }), compare: cifras(45_562) }],
  series: [
    {
      unit: 'hour',
      currency: 'MXN',
      points: [
        { key: '04', current: 0, compare: 0 },
        { key: '13', current: 30_250, compare: 25_562 },
        { key: '14', current: -500, compare: 20_000 },
        { key: '15', current: 18_500, compare: null },
        { key: '16', current: 0, compare: 0 },
      ],
    },
  ],
  organizations: [
    { id: 'a', name: 'Negocio Norte' },
    { id: 'b', name: 'Negocio Sur' },
  ],
  venues: [CENTRO, JARDIN, PUERTO],
  venueOptions: [CENTRO, JARDIN, PUERTO].map(opcion),
  venuesTotal: 3,
  truncated: false,
  incomplete: [],
  alerts: { items: [], total: 0 },
  topProducts: [{ organizationId: 'a', name: 'Paleta de limón', venues: 2, quantity: 61, revenue: 2_440, currency: 'MXN' }],
  ...o,
})

/** El SERVIDOR no contestó en 30 s. */
const PLAZO_VENCIDO = { code: 'ECONNABORTED' }
const responde = (p: PanelDeNegocios) => m.get.mockResolvedValue({ data: { success: true, data: p } })
/** Una respuesta que llega cuando la prueba lo dice. */
const enCamino = () => {
  let resolver: (v: unknown) => void = () => {}
  m.get.mockReturnValue(new Promise(resolve => (resolver = resolve)))
  return (p: PanelDeNegocios) => act(async () => resolver({ data: { success: true, data: p } }))
}

function montar(scope: PanelScope = TODOS, onOpenVenue?: (slug: string, destino: string) => void, en = '/') {
  const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  const pagina = (s: PanelScope) => (
    <QueryClientProvider client={cliente}>
      <MemoryRouter initialEntries={[en]}>
        <BusinessPanel scope={s} onOpenVenue={onOpenVenue} />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender } = render(pagina(scope))
  return { cliente, cambiarDe: (s: PanelScope) => rerender(pagina(s)) }
}

async function abrir(p: Partial<PanelDeNegocios> = {}, scope: PanelScope = TODOS, onOpenVenue?: (slug: string, destino: string) => void) {
  responde(panel(p))
  const montado = montar(scope, onOpenVenue)
  await screen.findByRole('region', { name: 'Rendimiento' })
  return montado
}

const rendimiento = () => within(screen.getByRole('region', { name: 'Rendimiento' }))
const avisos = () => within(screen.getByRole('region', { name: 'Necesita tu atención' }))
const tabla = () => within(screen.getByRole('region', { name: /^Tus (negocios|sucursales)$/ }))
/** El renglón de la tabla que trae ese nombre. */
const renglon = (nombre: string) => tabla().getByText(nombre).closest('tr')!
const enLista = () => userEvent.click(tabla().getByRole('tab', { name: 'Todas en una lista' }))
const nombresEnOrden = (...nombres: string[]) => {
  const filas = tabla()
    .getAllByRole('row')
    .map(f => f.textContent ?? '')
  return nombres.map(n => filas.findIndex(f => f.startsWith(n)))
}

/** El aviso que junta las sucursales sin vender, en el orden en que las manda el SERVIDOR. */
const muchasSinVentas = (count: number, of: number, venues: string[] = ['id-jardin', 'id-centro']): PanelAlert => ({
  type: 'MANY_NO_SALES',
  count,
  of,
  venues: venues.map(venueId => ({ venueId, since: '2027-01-15T17:40:00Z' })),
})
const sinVentas = (venueId = 'id-jardin'): PanelAlert => ({ type: 'NO_SALES', venueId, since: '2027-01-15T17:40:00Z', expected: 9 })

beforeAll(() => {
  // Radix Select los pide y jsdom no los trae.
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
})
beforeEach(async () => {
  // El día de las cifras es «hoy»: si no, el panel las da por viejas.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T22:02:00Z') })
  m.user = null
  m.sesion = DE_LA_SESION
  await i18n.changeLanguage('es')
})
afterEach(() => {
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

describe('BusinessPanel', () => {
  it('enseña ventas netas, «▲ 5.9 %», «contra el viernes pasado, hasta las 4:02 p. m.» y «$6,240 sin cobrar»', async () => {
    await abrir()

    expect(screen.getByRole('heading', { level: 1, name: 'Todos mis negocios' })).toBeInTheDocument()
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument()
    expect(rendimiento().getAllByText('▲ 5.9 %')[0]).toBeInTheDocument()
    expect(rendimiento().getByText('$6,240 sin cobrar')).toBeInTheDocument()
    expect(screen.getByText('contra el viernes pasado, hasta las 4:02 p. m.')).toBeInTheDocument()
    expect(screen.getByText(/Actualizado a las 4:02 p\. m\./)).toBeInTheDocument()
    expect(m.get.mock.calls[0].slice(0, 2)).toMatchObject(['/api/v1/dashboard/my-businesses/overview', { params: { period: 'today' } }])
  })

  it('con sucursales en dos zonas dice «hasta la misma hora de cada sucursal»', async () => {
    await abrir({ venues: [CENTRO, PUERTO, { ...JARDIN, timezone: 'America/Tijuana' }] })

    expect(screen.getByText('contra el viernes pasado, hasta la misma hora de cada sucursal')).toBeInTheDocument()
    // La hora de las cifras dice de dónde es: la de la mayoría.
    expect(screen.getByText(/Actualizado a las 4:02 p\. m\., hora de Ciudad de México/)).toBeInTheDocument()
    // Y la última venta de Jardín va en SU hora (17:40 UTC = 9:40 a. m. en Tijuana).
    await enLista()
    expect(within(renglon('Jardín')).getAllByText(/9:40 a\. m\./)[0]).toBeInTheDocument()
  })

  it('sin periodo anterior dice «Nuevo», nunca «+100 %»', async () => {
    await abrir({ totals: [{ currency: 'MXN', current: cifras(48_250), compare: cifras(0, { transactions: 0, averageSale: 0 }) }] })

    expect(rendimiento().getAllByText('Nuevo').length).toBeGreaterThan(0)
    // Aquí sólo lo que baja lleva color.
    expect(rendimiento().getAllByText('Nuevo')[0].className).not.toContain('emerald')
    expect(document.body.textContent).not.toMatch(/100 ?%/)
  })

  // Un día en que sólo entró un abono trae un cobro y ninguna venta. Un SERVIDOR viejo no manda `salesCount`: ahí cuentan los cobros.
  it.each<[string, Partial<Cifras>, string]>([
    ['sólo un abono', { transactions: 1, salesCount: 0, averageSale: 0 }, '—'],
    ['nada, con un SERVIDOR viejo', { transactions: 0, averageSale: 0 }, '—'],
    ['una venta que no cobró nada ese día', { transactions: 0, salesCount: 1, averageSale: 300, salesAmount: 300 }, '$300'],
    ['ventas, con un SERVIDOR viejo', { transactions: 2, averageSale: 300, collected: 600 }, '$300'],
  ])('«Venta media» de un periodo con %s: lo mismo arriba, en el negocio, en su sucursal y en el total', async (_, hoy, dice) => {
    const current = cifras(0, hoy)
    await abrir({ venues: [{ ...CENTRO, current }], totals: [{ currency: 'MXN', current, compare: cifras(48_250) }] })

    const arriba = rendimiento().getByText('Venta media').parentElement!
    // Sin ventas tampoco hay flecha: «▼ 100 %» hablaría de un promedio que no existe.
    expect(arriba.textContent).toBe(`Venta media${dice}${dice === '—' ? '' : '▲ 200 %subió 200 %'}`)
    const media = (nombre: string) => within(renglon(nombre)).getAllByRole('cell')[3].textContent
    expect([media('Negocio Norte'), media('Total')]).toEqual([dice, dice])
    await enLista()
    expect([media('Centro'), media('Total')]).toEqual([dice, dice])
  })

  it('alerts null: «No se pudo cargar» y «Reintentar»; alerts vacío: «Todo en orden»', async () => {
    await abrir({ alerts: null })
    expect(avisos().getByText('No se pudo cargar')).toBeInTheDocument()
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()

    responde(panel())
    await userEvent.click(avisos().getByRole('button', { name: 'Reintentar' }))
    expect(await avisos().findByText('Todo en orden')).toBeInTheDocument()
    expect(avisos().queryByText('No se pudo cargar')).not.toBeInTheDocument()
  })

  it('con 9 avisos enseña 5 y «Ver los 9»', async () => {
    const nueve = Array.from({ length: 9 }, (_, i) => sucursal(`Aviso ${'abcdefghi'[i]}`))
    await abrir({ venues: nueve, alerts: { items: nueve.map(v => sinVentas(v.venueId)), total: 9 } })

    expect(avisos().getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(avisos().getByRole('button', { name: 'Ver los 9' }))
    expect(avisos().getAllByRole('listitem')).toHaveLength(9)
    // El botón ya no está: el foco sigue en el primer aviso nuevo, no se pierde.
    expect(avisos().getAllByRole('listitem')[5]).toHaveFocus()
  })

  it('una sucursal en incomplete: su renglón dice «N/D» y el total «Falta Centro», sin flecha', async () => {
    await abrir({
      venues: [{ ...CENTRO, current: null, compare: null }, JARDIN, PUERTO],
      incomplete: ['id-centro'],
      totals: [{ currency: 'MXN', current: cifras(28_250), compare: cifras(27_562) }],
    })

    expect(rendimiento().getByText('$28,250')).toBeInTheDocument()
    expect(rendimiento().getByText('Falta Centro')).toBeInTheDocument()
    expect(rendimiento().queryByText(/[▲▼]/)).not.toBeInTheDocument()
    expect(renglon('Total').textContent).toContain('Falta Centro')
    expect(renglon('Total').textContent).not.toMatch(/[▲▼]/)
    // Con una sin leer, los avisos vacíos no alcanzan para decir que todo está en orden.
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()

    // Su negocio tampoco tiene suma: N/D, nunca una suma corta.
    expect(within(renglon('Negocio Norte')).getByText('N/D')).toBeInTheDocument()
    await enLista()
    expect(within(renglon('Centro')).getByText('N/D')).toBeInTheDocument()
    expect(renglon('Centro').textContent).not.toMatch(/\$|[▲▼]/)
    expect(within(renglon('Jardín')).getByText('▼ 16.7 %')).toBeInTheDocument()
  })

  it('si no se leyó ninguna sucursal, el total dice «N/D», nunca $0', async () => {
    await abrir({
      venues: [{ ...CENTRO, current: null, compare: null }],
      incomplete: ['id-centro'],
      totals: [{ currency: 'MXN', current: null, compare: null }],
      series: [],
      topProducts: null,
    })

    expect(rendimiento().getAllByText('N/D').length).toBeGreaterThan(0)
    expect(within(renglon('Total')).getByText('N/D')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('$')
  })

  it('abre un negocio y enseña sus sucursales; «Todas en una lista» y buscar conserva el foco', async () => {
    await abrir()
    expect(tabla().queryByText('Centro')).not.toBeInTheDocument()

    const norte = tabla().getByRole('button', { name: /Negocio Norte/ })
    expect(norte).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(norte)
    expect(norte).toHaveAttribute('aria-expanded', 'true')
    expect(tabla().getByRole('link', { name: 'Centro' })).toHaveAttribute('href', '/venues/centro/home')
    expect(tabla().queryByText('Puerto')).not.toBeInTheDocument()

    await enLista()
    const buscador = tabla().getByRole('searchbox', { name: 'Buscar sucursal' })
    await userEvent.type(buscador, 'jardin')
    expect(buscador).toHaveFocus()
    expect(buscador).toHaveValue('jardin')
    expect(tabla().getByRole('link', { name: 'Jardín' })).toBeInTheDocument()
    expect(tabla().queryByText('Centro')).not.toBeInTheDocument()

    await userEvent.type(buscador, 'zzz')
    expect(await tabla().findByText('Ninguna sucursal se llama así')).toBeInTheDocument()
  })

  it('buscar una que falta por abrir lo dice, en vez de negar que existe', async () => {
    const nueva = sucursal('Jardín Nuevo', { state: 'never_sold', lastSaleAt: null, current: cifras(0), compare: cifras(0) })
    await abrir({ venues: [CENTRO, JARDIN, PUERTO, nueva] })
    await enLista()
    const buscador = tabla().getByRole('searchbox', { name: 'Buscar sucursal' })

    await userEvent.type(buscador, 'jardin')
    expect(tabla().getByRole('link', { name: 'Jardín' })).toBeInTheDocument()
    expect(tabla().getByText('Jardín Nuevo: por abrir')).toBeInTheDocument()

    await userEvent.type(buscador, ' nuevo')
    expect(tabla().queryByRole('link')).not.toBeInTheDocument()
    expect(tabla().getByText('Jardín Nuevo: por abrir')).toBeInTheDocument()
    expect(tabla().queryByText('Ninguna sucursal se llama así')).not.toBeInTheDocument()
  })

  it('buscar no repinta la gráfica en cada tecla', async () => {
    await abrir()
    await enLista()
    const antes = m.graficaPintada.mock.calls.length
    expect(antes).toBeGreaterThan(0)
    await userEvent.type(tabla().getByRole('searchbox', { name: 'Buscar sucursal' }), 'cen')
    expect(tabla().queryByText('Puerto')).not.toBeInTheDocument()
    expect(m.graficaPintada).toHaveBeenCalledTimes(antes)
  })

  it('en el teléfono la gráfica ni se monta', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      query =>
        ({
          matches: query === '(max-width: 767px)',
          media: query,
          addEventListener() {},
          removeEventListener() {},
        }) as Partial<MediaQueryList> as MediaQueryList,
    )
    await abrir()
    expect(m.graficaPintada).not.toHaveBeenCalled()
  })

  // Los productos van con los avisos: en la computadora son la misma columna, y así se ven. En el teléfono salen al final (Playwright).
  it('con teclado y lector de pantalla los avisos van antes de la tabla', async () => {
    await abrir()
    const orden = screen.getAllByRole('region').map(r => within(r).getAllByRole('heading')[0].textContent)
    expect(orden).toEqual(['Rendimiento', 'Necesita tu atención', 'Productos y servicios más vendidos hoy', 'Tus negocios'])
  })

  it('la lectura caída no enseña $0 en ningún lado', async () => {
    m.get.mockRejectedValue(PLAZO_VENCIDO)
    montar()

    expect(await screen.findByText('No se pudo cargar')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('$')
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()

    responde(panel())
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await screen.findByRole('region', { name: 'Rendimiento' })
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument()
  })

  it('dos monedas: dos números, cada uno con su moneda', async () => {
    const frontera = sucursal('Frontera', { currency: 'USD', current: cifras(1_200), compare: cifras(1_000) })
    await abrir({
      venues: [CENTRO, JARDIN, PUERTO, frontera],
      totals: [
        { currency: 'MXN', current: cifras(48_250), compare: cifras(45_562) },
        { currency: 'USD', current: cifras(1_200), compare: cifras(1_000) },
      ],
    })

    expect(rendimiento().getAllByText('$48,250 MXN')[0]).toBeInTheDocument()
    expect(rendimiento().getAllByText('$1,200 USD')[0]).toBeInTheDocument()
    // El mismo negocio sale dos veces, una por moneda, y nada suma pesos con dólares.
    expect(tabla().getAllByRole('button', { name: /Negocio Norte/ })).toHaveLength(2)
    expect(document.body.textContent).not.toContain('49,450')
  })

  it('fuera de hoy, el bloque de avisos no se pinta (nunca «Todo en orden»)', async () => {
    const { alerts: _alerts, ...ayer } = panel()
    responde({ ...ayer, period: { ...ayer.period, kind: 'yesterday', from: '2027-01-14', to: '2027-01-14', untilSameTime: false } })
    montar()

    await screen.findByRole('region', { name: 'Rendimiento' })
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument()
    expect(screen.queryByText('Necesita tu atención')).not.toBeInTheDocument()
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()
    expect(screen.queryByText(/hasta las/)).not.toBeInTheDocument()
    // Con «Ayer», «el viernes pasado» se entendería como ayer mismo.
    expect(screen.getByText('contra el viernes anterior')).toBeInTheDocument()
  })

  it('una cerrada sale con su etiqueta y sin enlace', async () => {
    await abrir({
      venues: [CENTRO, { ...JARDIN, state: 'closed' }, { ...PUERTO, state: 'suspended' }],
      alerts: { items: [sinVentas()], total: 1 },
    })
    await enLista()

    expect(within(renglon('Jardín')).getByText('Cerrada')).toBeInTheDocument()
    expect(within(renglon('Jardín')).queryByRole('link')).not.toBeInTheDocument()
    expect(avisos().queryByRole('link')).not.toBeInTheDocument()
    expect(within(renglon('Puerto')).getByText('Suspendida')).toBeInTheDocument()
    expect(within(renglon('Puerto')).getByRole('link', { name: 'Puerto' })).toBeInTheDocument()
  })

  it('«Sucursales: Todas» acota a las elegidas; vacío no se puede aplicar', async () => {
    await abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Sucursales Todas' }))
    const aplicar = screen.getByRole('button', { name: 'Aplicar' })

    await userEvent.click(screen.getByRole('checkbox', { name: /Seleccionar todos/ }))
    expect(aplicar).toBeDisabled()
    expect(screen.getByText('Elige al menos una')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('checkbox', { name: /Centro/ }))
    responde(panel({ venues: [CENTRO], series: [], totals: [{ currency: 'MXN', current: cifras(20_000), compare: cifras(18_000) }] }))
    await userEvent.click(aplicar)

    await waitFor(() => expect(m.get).toHaveBeenCalledTimes(2))
    expect(m.get.mock.calls[1][1]).toMatchObject({ params: { period: 'today', venueIds: 'id-centro' } })
    expect(await rendimiento().findByText('$20,000')).toBeInTheDocument()
    // La respuesta sólo trae a Centro, pero el filtro sigue ofreciendo todas.
    await userEvent.click(screen.getByRole('button', { name: 'Sucursales Centro' }))
    expect(screen.getByRole('checkbox', { name: /Puerto/ })).not.toBeChecked()

    // Todas elegidas es «Todas»: no viaja la lista.
    await userEvent.click(screen.getByRole('checkbox', { name: /Seleccionar todos/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(await screen.findByRole('button', { name: 'Sucursales Todas' })).toBeInTheDocument()
  })

  it('tocar el aviso agrupado abre «Todas en una lista» ordenada por última venta', async () => {
    await abrir({ alerts: { items: [muchasSinVentas(2, 3)], total: 1 } })
    expect(avisos().getByText('2 de 3 sucursales llevan 2 horas o más sin vender')).toBeInTheDocument()

    await userEvent.click(avisos().getByRole('button', { name: /Ver cuáles/ }))
    expect(tabla().getByRole('tab', { name: 'Todas en una lista' })).toHaveAttribute('aria-selected', 'true')
    expect(tabla().getByRole('combobox', { name: 'Ordenar' })).toHaveTextContent('Más tiempo sin vender')
    const [jardin, centro] = nombresEnOrden('Jardín', 'Centro')
    expect(jardin).toBeGreaterThan(0)
    expect(jardin).toBeLessThan(centro)
  })

  it('«Ver cuáles» pone arriba las del aviso, con su hora; al cambiar el orden o la fecha, ya no', async () => {
    // Muelle cobró antes que nadie, pero acaba de abrir una cuenta: el SERVIDOR no la avisa.
    const MUELLE = sucursal('Muelle', { lastSaleAt: '2027-01-15T15:00:00Z', current: cifras(500) })
    await abrir({
      venues: [CENTRO, JARDIN, PUERTO, MUELLE],
      alerts: { items: [muchasSinVentas(3, 4, ['id-puerto', 'id-centro', 'id-jardin'])], total: 1 },
    })
    const enOrden = () => nombresEnOrden('Puerto', 'Centro', 'Jardín', 'Muelle')
    const verCuales = () => userEvent.click(avisos().getByRole('button', { name: /Ver cuáles/ }))
    const conHora = () => tabla().queryAllByText('Sin ventas desde las 11:40 a. m.')

    await verCuales()
    expect(enOrden()).toEqual([1, 2, 3, 4])
    expect(conHora()).toHaveLength(3)
    expect(renglon('Muelle').textContent).not.toContain('Sin ventas desde')

    await userEvent.click(tabla().getByRole('combobox', { name: 'Ordenar' }))
    await userEvent.click(screen.getByRole('option', { name: 'Más ventas' }))
    expect(enOrden()).toEqual([2, 1, 3, 4])
    expect(conHora()).toHaveLength(0)

    await verCuales()
    expect(conHora()).toHaveLength(3)
    for (const dia of ['Ayer', 'Hoy']) {
      await userEvent.click(screen.getByRole('button', { name: /^Fecha/ }))
      await userEvent.click(screen.getByRole('button', { name: dia }))
    }
    expect(enOrden()[3]).toBe(1)
    expect(conHora()).toHaveLength(0)
  })

  it('truncated: dice «Se muestran 500 de 501» y pide elegir un negocio', async () => {
    const muchas = Array.from({ length: 500 }, (_, i) => sucursal('Local', { venueId: `v${i}`, slug: `v${i}` }))
    await abrir({ venues: muchas, venuesTotal: 501, truncated: true })

    expect(screen.getByText(/Se muestran 500 de 501/)).toHaveTextContent(/[Ee]lige un negocio/)
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()
  })

  it('truncated dentro de un solo negocio: no pide elegir un negocio', async () => {
    await abrir({ venuesTotal: 501, truncated: true }, NORTE)

    expect(screen.getByText(/Se muestran 3 de 501/)).not.toHaveTextContent(/negocio/)
  })

  it('si falla el refresco, las cifras se quedan y junto a su hora dice «No se pudo actualizar · Reintentar»', async () => {
    const { cliente } = await abrir()
    m.get.mockRejectedValue(PLAZO_VENCIDO)
    await act(() => cliente.refetchQueries())

    const aviso = (await screen.findByText('No se pudo actualizar')).parentElement!
    expect(within(aviso).getByText(/Actualizado a las 4:02 p\. m\./)).toBeInTheDocument()
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument()

    // Con la respuesta lenta: el toque se nota, y otro toque no la cancela ni pide de nuevo.
    m.get.mockClear()
    const llega = enCamino()
    const boton = within(aviso).getByRole('button', { name: 'Reintentar' })
    await userEvent.dblClick(boton)
    expect(boton).toBeDisabled()
    expect(boton).toHaveTextContent('Cargando…')
    expect(m.get).toHaveBeenCalledTimes(1)

    await llega(panel({ asOf: '2027-01-15T22:07:00Z' }))
    expect(await screen.findByText(/Actualizado a las 4:07 p\. m\./)).toBeInTheDocument()
    expect(screen.queryByText('No se pudo actualizar')).not.toBeInTheDocument()
  })

  it('avisos o productos sin leer: su «Reintentar» también se apaga y dice «Cargando…»', async () => {
    await abrir({ alerts: null, topProducts: null })
    const llega = enCamino()
    await userEvent.click(avisos().getByRole('button', { name: 'Reintentar' }))

    expect(screen.getAllByRole('button', { name: 'Cargando…' })).toHaveLength(2)
    for (const boton of screen.getAllByRole('button', { name: 'Cargando…' })) expect(boton).toBeDisabled()
    await llega(panel())
    expect(await avisos().findByText('Todo en orden')).toBeInTheDocument()
  })

  it('cifras de anoche vistas hoy: la hora lleva su día y el cuerpo se atenúa hasta que llega lo nuevo', async () => {
    const DE_NOCHE = '2027-01-16T05:50:00Z' // vie 15, 11:50 p. m.
    vi.setSystemTime(new Date(DE_NOCHE))
    focusManager.setFocused(false)
    await abrir({ asOf: DE_NOCHE })
    const cuerpo = screen.getByTestId('panel-cuerpo')
    expect(screen.getByText(/Actualizado a las 11:50 p\.\sm\./)).toBeInTheDocument()
    expect(cuerpo).not.toHaveClass('opacity-50')

    vi.setSystemTime(new Date('2027-01-16T15:00:00Z')) // sáb 16, 9:00 a. m.
    const llega = enCamino()
    act(() => focusManager.setFocused(true))
    expect(await screen.findByText(/Actualizado el vie 15 ene a las 11:50 p\.\sm\./)).toBeInTheDocument()
    expect(cuerpo).toHaveClass('opacity-50')
    expect(rendimiento().queryByText('Hoy')).not.toBeInTheDocument()
    expect(rendimiento().getAllByText(/vie 15 ene/).length).toBeGreaterThan(0)

    await llega(panel({ asOf: '2027-01-16T15:00:00Z', period: { ...panel().period, from: '2027-01-16', to: '2027-01-16' } }))
    expect(await screen.findByText(/Actualizado a las 9:00 a\.\sm\./)).toBeInTheDocument()
    expect(cuerpo).not.toHaveClass('opacity-50')
  })

  it('cifras de anoche vistas hoy: avisos, productos y última venta tampoco hablan de hoy', async () => {
    vi.setSystemTime(new Date('2027-01-16T15:00:00Z')) // sáb 16, 9:00 a. m.
    await abrir({ asOf: '2027-01-16T05:50:00Z', alerts: { items: [sinVentas()], total: 1 } })

    expect(
      avisos().getByText(
        'No nos ha llegado ninguna venta hecha después del vie 15 ene a las 11:40 a. m. El viernes anterior, en ese rato, llevaba 9.',
      ),
    ).toBeInTheDocument()
    const vendido = within(screen.getByRole('region', { name: 'Productos y servicios más vendidos' }))
    expect(vendido.getByText('vie 15 ene')).toBeInTheDocument()
    await enLista()
    expect(within(renglon('Puerto')).getByText('15 ene')).toBeInTheDocument() // no «3:58 p. m.»
  })

  it.each<[string, Partial<PanelDeNegocios>, string]>([
    [
      'el aviso agrupado',
      { alerts: { items: [muchasSinVentas(3, 5)], total: 1 } },
      'El vie 15 ene, 3 de 5 sucursales llevaban 2 horas o más sin vender',
    ],
    ['«Todo en orden»', {}, 'El vie 15 ene todo estaba en orden.'],
    ['«Sin avisos», con una sin leer', { incomplete: ['id-centro'] }, 'El vie 15 ene no había avisos en las sucursales que sí se leyeron.'],
  ])('cifras de anoche vistas hoy: %s dice de qué día habla, y en pasado', async (_, o, texto) => {
    vi.setSystemTime(new Date('2027-01-16T15:00:00Z')) // sáb 16, 9:00 a. m.
    await abrir({ asOf: '2027-01-16T05:50:00Z', ...o })
    expect(avisos().getByText(texto)).toBeInTheDocument()
  })

  it('unas fechas elegidas dicen su periodo, y la hora de sus cifras lleva su día', async () => {
    vi.setSystemTime(new Date('2027-01-16T15:00:00Z'))
    const period = { ...panel().period, kind: 'custom', from: '2027-01-01', to: '2027-01-07', untilSameTime: false } as const
    await abrir({ asOf: '2027-01-16T05:50:00Z', period })

    expect(screen.getByText(/Actualizado el vie 15 ene a las 11:50 p\.\sm\./)).toBeInTheDocument()
    const vendido = within(screen.getByRole('region', { name: 'Productos y servicios más vendidos' }))
    expect(vendido.getByText('1 ene – 7 ene')).toBeInTheDocument()
  })

  it('sin red y sin que nadie toque nada, al cambiar el día de negocio también lo dice', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2027-01-16T09:59:00Z') }) // 3:59 a. m.: aún es viernes
    await abrir({ asOf: '2027-01-16T05:50:00Z' })
    act(() => onlineManager.setOnline(false))
    expect(screen.getByText(/Actualizado a las 11:50 p\.\sm\./)).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(90_000)) // 4:00 a. m.: ya es sábado
    expect(screen.getByText(/Actualizado el vie 15 ene a las 11:50 p\.\sm\./)).toBeInTheDocument()
    expect(screen.getByTestId('panel-cuerpo')).toHaveClass('opacity-50')
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument()
  })

  it.each<[string, Partial<PanelDeNegocios['period']>, string, boolean]>([
    ['lo de «Hoy»', {}, '', true],
    ['unas fechas que ahí iban a la mitad', { kind: 'custom', from: '2027-01-10' }, '?from=2027-01-10&to=2027-01-14', true],
    ['unas fechas ya cerradas en las dos zonas', { kind: 'custom', to: '2027-01-13' }, '?from=2027-01-10&to=2027-01-13', false],
  ])('si el día ya cambió sólo en una de las zonas, %s ¿ya cambió?', async (_, period, busqueda, yaCambio) => {
    // Ciudad de México, 3:58 a. m.; en Tijuana, donde están las más, 1:58.
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date('2027-01-15T09:58:00Z') })
    const enTijuana = { timezone: 'America/Tijuana' }
    responde(
      panel({
        asOf: '2027-01-15T09:58:00Z',
        venues: [CENTRO, { ...JARDIN, ...enTijuana }, { ...PUERTO, ...enTijuana }],
        period: { ...panel().period, from: '2027-01-14', to: '2027-01-14', ...enTijuana, ...period },
      }),
    )
    montar(TODOS, undefined, `/${busqueda}`)
    await screen.findByRole('region', { name: 'Rendimiento' })
    act(() => onlineManager.setOnline(false))
    expect(screen.getByTestId('panel-cuerpo')).not.toHaveClass('opacity-50')
    if (!busqueda) expect(avisos().getByText('Todo en orden')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(180_000)) // 4:01 a. m. en Ciudad de México
    expect(screen.getByTestId('panel-cuerpo').classList.contains('opacity-50')).toBe(yaCambio)
    expect(screen.queryByText('Todo en orden')).not.toBeInTheDocument()
    expect(rendimiento().queryByText('Hoy')).not.toBeInTheDocument()
  })

  it('al cambiar de fecha, lo de antes se ve atenuado hasta que llega lo nuevo', async () => {
    await abrir()
    const cuerpo = screen.getByTestId('panel-cuerpo')
    expect(cuerpo).toHaveAttribute('aria-busy', 'false')

    const llega = enCamino()
    await userEvent.click(screen.getByRole('button', { name: /^Fecha/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ayer' }))

    await waitFor(() => expect(cuerpo).toHaveAttribute('aria-busy', 'true'))
    expect(cuerpo).toHaveClass('opacity-50')
    expect(m.get.mock.calls[1][1]).toMatchObject({ params: { period: 'yesterday' } })

    const { alerts: _alerts, ...ayer } = panel()
    await llega({ ...ayer, period: { ...ayer.period, kind: 'yesterday' } })
    await waitFor(() => expect(cuerpo).not.toHaveClass('opacity-50'))
  })

  it('unas fechas de más de 366 días, o que todavía no llegan, no se piden: se dicen', async () => {
    await abrir()
    const abrirFechas = () => fireEvent.click(screen.getByText('Fecha'))
    const dias = () => [...document.querySelectorAll<HTMLElement>('button[name="day"]:not(.day-outside)')]
    const tocar = (meses: number, dia: string) => {
      // Sin `getByRole`: recorrer el calendario entero por rol en cada mes tarda segundos.
      for (let i = 0; i < Math.abs(meses); i++) fireEvent.click(screen.getByLabelText(`Go to ${meses < 0 ? 'previous' : 'next'} month`))
      fireEvent.click(dias().find(d => d.textContent === dia)!)
    }
    const alServidor = async (veces: number, from: string, to: string) => {
      await waitFor(() => expect(m.get).toHaveBeenCalledTimes(veces))
      expect(m.get.mock.calls[veces - 1][1]).toMatchObject({ params: { period: 'custom', from, to } })
    }

    // Lo dice la ventana, que sigue abierta, y el día que no se aceptó no queda marcado.
    const rechazado = (dia: string, texto: string) => {
      const aviso = screen.getByRole('alert')
      expect(aviso).toHaveTextContent(texto)
      expect(aviso.closest('[role="dialog"]')).not.toBeNull()
      expect(dias().find(d => d.textContent === dia)).not.toHaveAttribute('aria-selected', 'true')
    }

    abrirFechas()
    tocar(-13, '10') // el primer toque ya es ese día
    await alServidor(2, '2025-12-10', '2025-12-10')
    tocar(13, '15') // 10 dic 2025 – 15 ene 2027
    rechazado('15', 'Elige un año como máximo (366 días).')
    expect(m.get).toHaveBeenCalledTimes(2)
    tocar(-1, '10') // el primer toque sigue valiendo
    await alServidor(3, '2025-12-10', '2026-12-10')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    abrirFechas() // en diciembre de 2025
    tocar(13, '15')
    await alServidor(4, '2027-01-15', '2027-01-15')
    tocar(1, '10') // 15 ene – 10 feb: ya empezó, sí se pide
    await alServidor(5, '2027-01-15', '2027-02-10')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    abrirFechas()
    tocar(1, '12') // sólo el 12 de febrero
    rechazado('12', 'Ese día todavía no llega.')
    abrirFechas() // cierra: el aviso se va con la ventana, y al volver a abrirla ya no está
    expect(dias()).toHaveLength(0)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    abrirFechas()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    tocar(1, '12')
    rechazado('12', 'Ese día todavía no llega.')
    expect(m.get).toHaveBeenCalledTimes(5)
    tocar(-1, '14') // el 12 no quedó como primer toque: ahora es sólo el 14
    await alServidor(6, '2027-01-14', '2027-01-14')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('la última venta que no se pudo leer dice «N/D»; la que nunca ha vendido, «Sin ventas»', async () => {
    const { lastSaleAt: _leida, ...sinLeer } = PUERTO
    await abrir({ venues: [CENTRO, sinLeer, { ...JARDIN, lastSaleAt: null }] })
    expect(within(renglon('Negocio Sur')).getAllByText(/N\/D/).length).toBeGreaterThan(0)
    // La de un negocio es la más reciente de las suyas.
    expect(within(renglon('Negocio Norte')).getAllByText(/hace 4 min/).length).toBeGreaterThan(0)

    await enLista()
    expect(within(renglon('Puerto')).getAllByText(/N\/D/).length).toBeGreaterThan(0)
    // En la tarjeta del teléfono no hay título de columna: un «N/D» suelto no se entiende.
    expect(within(renglon('Puerto')).getByText(/última\sventa\sN\/D/)).toBeInTheDocument()
    expect(within(renglon('Jardín')).getAllByText(/Sin ventas/).length).toBeGreaterThan(0)
    expect(renglon('Jardín').textContent).not.toContain('N/D')
  })

  it('la última venta de esta madrugada dice su hora, aunque sea del día de negocio de ayer', async () => {
    vi.setSystemTime(new Date('2027-01-15T16:00:00Z')) // vie 15, 10:00 a. m.; en Tijuana, 8:00
    const antenoche = { ...PUERTO, lastSaleAt: '2027-01-15T05:59:00Z' } // jue 14, 11:59 p. m.
    // En Ciudad de México ya es viernes, 1:30 a. m.; allá todavía es jueves, 11:30 p. m.
    const enTijuana = { ...JARDIN, timezone: 'America/Tijuana', lastSaleAt: '2027-01-15T07:30:00Z' }
    await abrir({ asOf: '2027-01-15T16:00:00Z', venues: [{ ...CENTRO, lastSaleAt: '2027-01-15T09:48:00Z' }, antenoche, enTijuana] })
    await enLista()
    expect(within(renglon('Centro')).getAllByText(/3:48 a\.\sm\./).length).toBeGreaterThan(0)
    expect(within(renglon('Puerto')).getAllByText(/14 ene/).length).toBeGreaterThan(0)
    expect(within(renglon('Jardín')).getAllByText(/14 ene/).length).toBeGreaterThan(0)
  })

  it('las cifras de miles llevan coma también en la tarjeta del teléfono', async () => {
    await abrir({ venues: [{ ...CENTRO, current: cifras(20_000, { transactions: 12_345 }) }, JARDIN, PUERTO] })
    await enLista()
    expect(within(renglon('Centro')).getByText(/12,345 transacciones/)).toBeInTheDocument()
  })

  it('más reembolsos que ventas sale en negativo, también en las barras', async () => {
    await abrir({ totals: [{ currency: 'MXN', current: cifras(-250), compare: cifras(100) }] })

    expect(rendimiento().getByText('-$250')).toBeInTheDocument()
    const barras = within(rendimiento().getByRole('table'))
    // `\s`: según la versión de Node, «p. m.» lleva un espacio duro.
    expect(barras.getByRole('row', { name: /2 p\.\sm\. -\$500 \$20,000/ })).toBeInTheDocument()
    expect(barras.getByRole('row', { name: /3 p\.\sm\. \$18,500 N\/D/ })).toBeInTheDocument()
    // Las horas sin nada de las orillas no se dibujan.
    expect(barras.queryByText('4 a. m.')).not.toBeInTheDocument()
  })

  it.each<[string, string, Partial<Cifras>, Partial<Cifras>]>([
    ['nada en ninguno de los dos periodos', 'Sin ventas en este periodo', {}, {}],
    ['una venta y su reembolso', 'Ventas netas en cero', { grossSales: 100, refunds: 100 }, {}],
    ['una venta y su reembolso en el periodo comparado', 'Ventas netas en cero', {}, { grossSales: 100, refunds: 100 }],
    ['sólo un reembolso, que otra venta de antes compensa', 'Ventas netas en cero', { refunds: 100 }, {}],
  ])('barras en cero con %s: «%s»', async (_, texto, actual, anterior) => {
    const nada = { grossSales: 0, transactions: 0, averageSale: 0, collected: 0 }
    await abrir({
      totals: [{ currency: 'MXN', current: cifras(0, { ...nada, ...actual }), compare: cifras(0, { ...nada, ...anterior }) }],
      series: [{ unit: 'hour', currency: 'MXN', points: [{ key: '13', current: 0, compare: 0 }] }],
    })
    for (const t of ['Sin ventas en este periodo', 'Ventas netas en cero']) {
      expect(rendimiento().queryAllByText(t)).toHaveLength(t === texto ? 1 : 0)
    }
  })

  it('por mes, si el periodo comparado no se alinea, la gráfica no lo nombra; si sólo falta un mes, sí', async () => {
    const porMes = (compare: (number | null)[]): Partial<PanelDeNegocios> => ({
      period: {
        kind: 'custom',
        from: '2026-10-10',
        to: '2027-01-15',
        untilSameTime: false,
        compareFrom: '2026-07-04',
        compareTo: '2026-10-09',
        compareMode: 'previous_period',
        timezone,
      },
      series: [
        {
          unit: 'month',
          currency: 'MXN',
          points: ['2026-10', '2026-11', '2026-12'].map((key, i) => ({ key, current: 1_000 * (i + 1), compare: compare[i] })),
        },
      ],
    })
    const { cambiarDe } = await abrir(porMes([null, null, null]))
    const columnas = () =>
      within(rendimiento().getByRole('table'))
        .getAllByRole('columnheader')
        .map(c => c.textContent)

    expect(columnas()).toHaveLength(2)
    expect(rendimiento().getByRole('table').textContent).not.toContain('N/D')
    expect(rendimiento().queryByText(/4 jul/)).not.toBeInTheDocument()
    // El total comparado sí llegó: las cifras grandes conservan su cambio.
    expect(rendimiento().getAllByText('▲ 5.9 %')[0]).toBeInTheDocument()

    responde(panel(porMes([500, 600, null])))
    cambiarDe({ kind: 'ORGANIZATION', organizationId: 'a' })
    await waitFor(() => expect(columnas()).toHaveLength(3))
    expect(rendimiento().getAllByText(/4 jul/).length).toBeGreaterThan(1) // la leyenda y la tabla
  })

  it('los avisos y renglones enlazan a su sucursal; abrirla pasa por un solo lugar', async () => {
    const onOpenVenue = vi.fn()
    const caja: PanelAlert = { type: 'TERMINAL_OFFLINE', venueId: 'id-centro', terminalName: 'Caja 2', since: '2027-01-15T18:10:00Z' }
    await abrir({ alerts: { items: [sinVentas(), caja], total: 2 } }, TODOS, onOpenVenue)

    expect(
      avisos().getByText('No nos ha llegado ninguna venta hecha después de las 11:40 a. m. El viernes pasado, en ese rato, llevaba 9.'),
    ).toBeInTheDocument()
    expect(
      avisos().getByText('La terminal «Caja 2» no se conecta desde las 12:10 p. m., y la sucursal siguió cobrando.'),
    ).toBeInTheDocument()
    const verSucursal = avisos().getByRole('link', { name: /Ver sucursal.*Jardín/ })
    expect(verSucursal).toHaveAttribute('href', '/wl/venues/jardin/home')
    const verTerminal = avisos().getByRole('link', { name: /Ver terminal.*Centro/ })
    expect(verTerminal).toHaveAttribute('href', '/venues/centro/devices')

    fireEvent.click(verSucursal, { metaKey: true }) // otra pestaña: la abre el navegador
    expect(onOpenVenue).not.toHaveBeenCalled()
    await userEvent.click(verSucursal)
    await userEvent.click(verTerminal)
    await enLista()
    await userEvent.click(tabla().getByRole('link', { name: 'Puerto' }))
    expect(onOpenVenue.mock.calls).toEqual([
      ['jardin', 'inicio', undefined],
      ['centro', 'dispositivos', undefined],
      ['puerto', 'inicio', undefined],
    ])
    expect(within(renglon('Jardín')).getByText('Sin ventas desde las 11:40 a. m.')).toBeInTheDocument()
  })

  it('un solo negocio: «Todas mis sucursales», directo a su lista, con las que faltan por abrir al final', async () => {
    m.user = {
      businessPanel: { entry: { kind: 'ORGANIZATION', organizationId: 'a' }, organizations: [{ id: 'a', name: 'Negocio Norte' }] },
    }
    const nueva = sucursal('Nueva', { state: 'never_sold', lastSaleAt: null, current: cifras(0), compare: cifras(0) })
    await abrir({ venues: [CENTRO, JARDIN, nueva], organizations: [{ id: 'a', name: 'Negocio Norte' }] }, NORTE)

    expect(screen.getByRole('heading', { level: 1, name: 'Todas mis sucursales' })).toBeInTheDocument()
    expect(m.get.mock.calls[0][0]).toBe('/api/v1/dashboard/organizations/a/panel')
    expect(tabla().queryByRole('tab')).not.toBeInTheDocument()
    expect(tabla().getByRole('link', { name: 'Centro' })).toBeInTheDocument()
    expect(tabla().queryByText('Nueva')).not.toBeInTheDocument()
    expect(tabla().getByText('1 sucursal por abrir')).toBeInTheDocument()
  })

  it('uno de varios negocios lleva su nombre; «Todas mis sucursales» sólo para quien no tiene otro', async () => {
    const titulo = () => screen.getByRole('heading', { level: 1 })
    const organizations = [{ id: 'a', name: 'Negocio Norte' }]
    m.user = { businessPanel: { entry: { kind: 'ALL' }, organizations: [...organizations, { id: 'b', name: 'Negocio Sur' }] } }
    m.get.mockRejectedValue(PLAZO_VENCIDO)
    const { cambiarDe } = montar(NORTE)
    expect(titulo()).toHaveTextContent('Negocio Norte') // aun sin la lectura

    // Sin su lista de negocios (no se leyó, o es superadmin), el nombre llega con las cifras.
    m.user = { businessPanel: null }
    responde(panel({ organizations: [{ id: 'b', name: 'Negocio Sur' }] }))
    cambiarDe({ kind: 'ORGANIZATION', organizationId: 'b' })
    expect(titulo()).toHaveTextContent('Sucursales')
    await waitFor(() => expect(titulo()).toHaveTextContent('Negocio Sur'))
  })

  it('con otro negocio que todavía no vende, el SERVIDOR lo manda al que sí: cada panel lleva su nombre', async () => {
    const titulo = () => screen.getByRole('heading', { level: 1 })
    const organizations = [
      { id: 'a', name: 'Negocio Norte' },
      { id: 'b', name: 'Negocio Sur' },
    ]
    m.user = { businessPanel: { entry: { kind: 'ORGANIZATION', organizationId: 'a' }, organizations } }
    const { cambiarDe } = await abrir({}, NORTE)
    expect(titulo()).toHaveTextContent('Negocio Norte')
    cambiarDe({ kind: 'ORGANIZATION', organizationId: 'b' })
    expect(titulo()).toHaveTextContent('Negocio Sur')
  })

  it('lo más vendido: null lo dice y no sale vacío', async () => {
    await abrir({ topProducts: null })
    const vendido = () => within(screen.getByRole('region', { name: 'Productos y servicios más vendidos hoy' }))
    expect(vendido().getByText('No se pudo cargar')).toBeInTheDocument()

    responde(panel())
    await userEvent.click(vendido().getByRole('button', { name: 'Reintentar' }))
    expect(await vendido().findByText('Paleta de limón')).toBeInTheDocument()
    expect(vendido().getByText('Negocio Norte · 2 sucursales · 61 vendidos')).toBeInTheDocument()
    expect(vendido().getByText('$2,440')).toBeInTheDocument()
  })

  it('dos presentaciones con el mismo nombre: al refrescar no se queda un renglón de más', async () => {
    const [limon] = panel().topProducts!
    const cafe = { ...limon, name: 'Café' }
    const { cliente } = await abrir({ topProducts: [limon, { ...limon, revenue: 900 }, cafe] })
    responde(panel({ topProducts: [cafe, limon] }))
    await act(() => cliente.invalidateQueries())
    const vendido = within(screen.getByRole('region', { name: 'Productos y servicios más vendidos hoy' }))
    const nombres = () => vendido.getAllByRole('listitem').map(li => li.querySelector('p')!.textContent)
    await waitFor(() => expect(nombres()[0]).toBe('Café'))
    expect(nombres()).toEqual(['Café', 'Paleta de limón'])
  })

  it('lo que se vende por peso conserva sus decimales; con ventas pero sin productos, no dice que no hubo ventas', async () => {
    const [limon] = panel().topProducts!
    const { cambiarDe } = await abrir({ topProducts: [{ ...limon, quantity: 2.375 }] })
    expect(screen.getByText(/2\.375 vendidos/)).toBeInTheDocument()

    responde(panel({ topProducts: [] }))
    cambiarDe(NORTE)
    expect(await screen.findByText('Todavía no hay productos ni servicios vendidos.')).toBeInTheDocument()
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument() // se cobró por importe libre, o fueron paquetes

    responde(panel({ topProducts: [], period: { ...panel().period, kind: 'yesterday' } }))
    cambiarDe({ kind: 'ORGANIZATION', organizationId: 'b' })
    expect(await screen.findByText('No se vendieron productos ni servicios.')).toBeInTheDocument()
  })

  it.each([
    [
      'es',
      'No nos ha llegado ninguna venta hecha después de la 1:00 p. m. El viernes pasado, en ese rato, llevaba 9.',
      'La terminal «Caja 2» no se conecta desde la 1:00 p. m., y la sucursal siguió cobrando.',
    ],
    [
      'en',
      'No sales made after 1:00 PM have reached us. Last Friday, over the same stretch, it had 9.',
      "Terminal “Caja 2” hasn't connected since 1:00 PM, and the location kept charging customers.",
    ],
  ])('los dos avisos, con la una de la tarde, en %s', async (idioma, sinVenta, sinConexion) => {
    await i18n.changeLanguage(idioma)
    const since = '2027-01-15T19:00:00Z'
    const caja: PanelAlert = { type: 'TERMINAL_OFFLINE', venueId: 'id-centro', terminalName: 'Caja 2', since }
    responde(panel({ alerts: { items: [{ ...sinVentas(), since } as PanelAlert, caja], total: 2 } }))
    montar()
    expect(await screen.findByText(sinVenta)).toBeInTheDocument()
    expect(screen.getByText(sinConexion)).toBeInTheDocument()
  })

  it('en inglés salen las mismas llaves y no se cuela el español', async () => {
    const llaves = (o: object, antes = ''): string[] =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? llaves(v, `${antes}${k}.`) : `${antes}${k}`))
    expect(llaves(en).sort()).toEqual(llaves(es).sort())

    await i18n.changeLanguage('en')
    responde(panel())
    montar()
    expect(await screen.findByText('vs. last Friday, through 4:02 PM')).toBeInTheDocument()
    expect(screen.getByText('$6,240 unpaid', { selector: '[data-testid="sin-cobrar"] *' })).toBeInTheDocument()
  })
})

describe('otra persona en la misma pestaña', () => {
  it('no ve las cifras ni las sucursales de la anterior mientras llegan las suyas', async () => {
    m.user = { id: 'ana' }
    const { cambiarDe } = await abrir()
    expect(screen.getAllByText('$48,250').length).toBeGreaterThan(0)

    enCamino()
    m.user = { id: 'beto' }
    cambiarDe(TODOS)
    expect(screen.queryByText('$48,250')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Sucursales/ })).not.toBeInTheDocument()
  })
})

describe('la dirección guarda lo que el dueño estaba viendo', () => {
  const DeUnNegocio = () => <BusinessPanel scope={{ kind: 'ORGANIZATION', organizationId: useParams().orgId! }} />
  const enSuPagina = (panel: React.ReactNode) => (
    <main>
      <KeepScroll />
      {panel}
    </main>
  )
  const entrar = async (...rutas: string[]) => {
    const router = createMemoryRouter(
      [
        { path: '/my-businesses', element: enSuPagina(<BusinessPanel scope={TODOS} />) },
        { path: '/organizations/:orgId', element: enSuPagina(<DeUnNegocio />) },
        { path: '/venues/:slug/home', element: <main /> },
      ],
      { initialEntries: rutas },
    )
    const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
    const { unmount } = render(
      <QueryClientProvider client={cliente}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await screen.findByTestId('panel-cuerpo')
    return { router, unmount, direccion: () => router.state.location.pathname + decodeURIComponent(router.state.location.search) }
  }
  const pedidos = () => m.get.mock.calls.map(([ruta, { params }]) => [ruta.split('/').slice(-2).join('/'), params])
  const negocio = (nombre: string) => tabla().getByRole('button', { name: nombre })
  const elegirAyer = async () => {
    await userEvent.click(screen.getByRole('button', { name: /^Fecha/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Ayer' }))
  }

  it('«atrás» y recargar regresan a las mismas fechas, lista y negocios abiertos, a la misma altura', async () => {
    responde(panel())
    const { router, direccion, unmount } = await entrar('/my-businesses')
    expect(direccion()).toBe('/my-businesses') // lo de siempre no se escribe
    await elegirAyer()
    await userEvent.click(negocio('Negocio Norte'))
    const main = document.querySelector('main')!
    main.scrollTop = 700
    await userEvent.click(negocio('Negocio Sur'))
    expect(main.scrollTop).toBe(700) // abrir un negocio no la manda hasta arriba
    expect(direccion()).toBe('/my-businesses?period=yesterday&open=a:MXN,b:MXN')

    await act(() => router.navigate('/venues/centro/home'))
    await act(() => router.navigate(-1))
    const comoEstaba = () => {
      expect(screen.getByRole('button', { name: /^Fecha/ })).toHaveTextContent('14 ene')
      expect(negocio('Negocio Norte')).toHaveAttribute('aria-expanded', 'true')
      expect(tabla().getByRole('link', { name: 'Puerto' })).toBeInTheDocument()
    }
    comoEstaba()
    expect(document.querySelector('main')!.scrollTop).toBe(700)

    unmount()
    m.get.mockClear()
    await entrar(direccion())
    comoEstaba()
    expect(pedidos()).toEqual([['my-businesses/overview', { period: 'yesterday' }]])
  })

  it('antes de la primera respuesta, el día sale de la zona de sus sucursales, aunque ahí sus fichas sean de ADMIN', async () => {
    vi.setSystemTime(new Date('2027-01-16T09:30:00Z')) // 4:30 a. m. en Cancún; en Ciudad de México todavía es viernes 15
    m.sesion = DE_LA_SESION.map(v => ({ ...v, role: 'ADMIN', timezone: 'America/Cancun' }))
    const organizationMemberships = panel().organizations.map(o => ({ organizationId: o.id, role: 'OWNER' }))
    m.user = { role: 'OWNER', organizationMemberships, businessPanel: { entry: null, organizations: panel().organizations } }
    enCamino()
    montar()
    expect(screen.getByRole('button', { name: /^Fecha/ })).toHaveTextContent('16 ene')
  })

  it('las fechas salen de la zona con que las calculó el SERVIDOR, no de la de las que se ven', async () => {
    vi.setSystemTime(new Date('2027-01-15T11:00:00Z')) // 5:00 a. m. en Ciudad de México; en Tijuana, 3:00: todavía es jueves 14
    const suya = { timezone: 'America/Tijuana', from: '2027-01-13', to: '2027-01-13' }
    responde(panel({ asOf: '2027-01-15T11:00:00Z', period: { ...panel().period, kind: 'yesterday', ...suya } }))
    await entrar('/my-businesses?period=yesterday')
    expect(screen.getByRole('button', { name: /^Fecha/ })).toHaveTextContent('13 ene')
    // Las tres que se ven son de Ciudad de México: la hora dice que es de otro lado.
    expect(screen.getByText(/Actualizado a las 3:00 a\.\sm\., hora de Tijuana/)).toBeInTheDocument()
  })

  it('«atrás» sale del panel: no va deshaciendo filtros', async () => {
    responde(panel())
    const { router, direccion } = await entrar('/venues/centro/home', '/my-businesses')
    await elegirAyer()
    await userEvent.click(negocio('Negocio Norte'))
    await act(() => router.navigate(-1))
    expect(direccion()).toBe('/venues/centro/home')
  })

  it('la lista y su orden también; al volver a lo de siempre, la dirección queda limpia', async () => {
    responde(panel({ alerts: { items: [muchasSinVentas(2, 3)], total: 1 } }))
    const { direccion } = await entrar('/my-businesses?utm_source=correo')
    await userEvent.click(avisos().getByRole('button', { name: /Ver cuáles/ }))
    expect(direccion()).toBe('/my-businesses?utm_source=correo&view=list&sort=lastSale')
    await userEvent.click(tabla().getByRole('combobox', { name: 'Ordenar' }))
    await userEvent.click(screen.getByRole('option', { name: 'Más ventas' }))
    await userEvent.click(tabla().getByRole('tab', { name: 'Por negocio' }))
    await userEvent.click(negocio('Negocio Sur'))
    await userEvent.click(negocio('Negocio Sur'))
    expect(direccion()).toBe('/my-businesses?utm_source=correo')
  })

  it('con unas fechas elegidas, se piden ésas', async () => {
    responde(panel())
    await entrar('/my-businesses?from=2027-01-01&to=2027-01-07&view=list&sort=change')
    expect(pedidos()).toEqual([['my-businesses/overview', { period: 'custom', from: '2027-01-01', to: '2027-01-07' }]])
    expect(tabla().getByRole('combobox', { name: 'Ordenar' })).toHaveTextContent('Las que más bajan')
  })

  it.each([
    'period=mes',
    'from=2027-01-01',
    'from=2027-02-30&to=2027-03-01',
    'from=2027-1-1&to=2027-01-07',
    'from=2027-01-01T00:00&to=2027-01-07',
    'from=2027-01-07&to=2027-01-01',
    'from=2025-01-01&to=2027-01-01', // más de 366 días
    'from=2099-01-01&to=2099-01-02', // todavía no llega
    'from=2027-01-16&to=2027-01-16', // mañana
    'venues=,&open=,&view=otra&sort=nombre',
  ])('una dirección mal escrita no llega al SERVIDOR: «%s»', async busqueda => {
    responde(panel())
    await entrar(`/my-businesses?${busqueda}`)
    expect(pedidos()).toEqual([['my-businesses/overview', { period: 'today' }]])
    expect(negocio('Negocio Norte')).toHaveAttribute('aria-expanded', 'false')
  })

  it('si en una de sus sucursales ya es el día siguiente, ese día sí se pide', async () => {
    vi.setSystemTime(new Date('2027-01-16T09:30:00Z')) // 4:30 a. m. en Cancún; en Ciudad de México, 3:30: todavía es viernes 15
    m.sesion = [...DE_LA_SESION, { id: 'id-playa', organizationId: 'b', timezone: 'America/Cancun', role: 'OWNER' }]
    responde(panel())
    await entrar('/my-businesses?from=2027-01-16&to=2027-01-16')
    expect(pedidos()).toEqual([['my-businesses/overview', { period: 'custom', from: '2027-01-16', to: '2027-01-16' }]])
  })

  it.each<[string, string, Partial<PanelDeNegocios['period']>, boolean]>([
    ['unas fechas ya cerradas', 'from=2027-01-01&to=2027-01-07', { kind: 'custom', from: '2027-01-01', to: '2027-01-07' }, false],
    // El SERVIDOR contesta `yesterday` y `today` cuando el día elegido resulta ser ése.
    [
      'un día del calendario que era ayer',
      'from=2027-01-14&to=2027-01-14',
      { kind: 'yesterday', from: '2027-01-14', to: '2027-01-14' },
      false,
    ],
    ['el atajo «Ayer»', 'period=yesterday', { kind: 'yesterday', from: '2027-01-14', to: '2027-01-14' }, true],
    ['un día del calendario que era hoy', 'from=2027-01-15&to=2027-01-15', {}, true],
    ['«Este mes», que iba a la mitad', 'from=2027-01-01&to=2027-01-15', { kind: 'custom', from: '2027-01-01' }, true],
  ])('cifras de anoche vistas hoy: %s, ¿ya cambió?', async (_, eligio, period, yaCambio) => {
    vi.setSystemTime(new Date('2027-01-16T15:00:00Z')) // sáb 16, 9:00 a. m.
    responde(panel({ asOf: '2027-01-16T05:50:00Z', period: { ...panel().period, ...period } }))
    await entrar(`/my-businesses?${eligio}`)
    expect(screen.getByTestId('panel-cuerpo').classList.contains('opacity-50')).toBe(yaCambio)
  })

  it('cambiar de negocio empieza limpio', async () => {
    responde(panel())
    const { router } = await entrar('/organizations/a?period=yesterday&venues=id-centro&sort=change')
    expect(screen.getByRole('button', { name: /^Sucursales/ })).toBeInTheDocument()
    m.get.mockClear()
    const llega = enCamino()
    await act(() => router.navigate('/organizations/b'))
    await waitFor(() => expect(pedidos()).toEqual([['b/panel', { period: 'today' }]]))
    expect(screen.queryByRole('button', { name: /^Sucursales/ })).not.toBeInTheDocument() // las del primero no se ofrecen aquí
    await llega(panel())
    await screen.findByRole('region', { name: 'Rendimiento' })
    expect(tabla().getByRole('combobox', { name: 'Ordenar' })).toHaveTextContent('Más ventas')
  })

  describe('el filtro de sucursales', () => {
    // Ya cerró: hoy no trae cifras; ayer, sí.
    const BODEGA = sucursal('Bodega', { state: 'closed' })
    const DE_NORTE = [CENTRO, JARDIN, BODEGA]
    const TODAS = [...DE_NORTE, PUERTO]
    /** Como el SERVIDOR: suma las pedidas, y con una sola ajena no contesta nada. */
    const comoElServidor = (suyas = TODAS) =>
      m.get.mockImplementation(async (_, { params }) => {
        const ids: string[] = params.venueIds?.split(',') ?? suyas.map(v => v.venueId)
        if (ids.some(id => !suyas.some(v => v.venueId === id))) throw { response: { status: 403 } }
        const venues = suyas.filter(v => ids.includes(v.venueId) && (v !== BODEGA || params.period === 'yesterday'))
        const vendio = venues.reduce((n, v) => n + v.current!.netSales, 0)
        const totals = [{ currency: 'MXN', current: cifras(vendio), compare: null }]
        return { data: { data: panel({ venues, totals, series: [], venueOptions: suyas.map(opcion) }) } }
      })
    const pedidas = () => pedidos().map(([, p]) => p.venueIds)
    const abrirFiltro = async (cuales: string) => userEvent.click(await screen.findByRole('button', { name: `Sucursales ${cuales}` }))
    const aplicar = async (...marcar: string[]) => {
      for (const nombre of marcar) await userEvent.click(screen.getByRole('checkbox', { name: new RegExp(nombre) }))
      await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    }

    it('con una elegida ofrece todas las suyas, la cerrada con «Cerrada», y abrirlo no pide nada', async () => {
      comoElServidor()
      const { direccion } = await entrar('/my-businesses?venues=id-centro')
      await abrirFiltro('Centro')
      const casillas = screen.getAllByRole('checkbox').map(c => c.closest('label')!.textContent)
      expect(casillas.slice(1)).toEqual([
        'Centro · Negocio Norte',
        'Jardín · Negocio Norte',
        'Bodega · Negocio Norte · Cerrada',
        'Puerto · Negocio Sur',
      ])
      expect(pedidas()).toEqual(['id-centro'])
      await aplicar('Puerto')
      expect(direccion()).toBe('/my-businesses?venues=id-centro,id-puerto')
    })

    it('sin la cerrada no es «Todas», aunque hoy no salga: «Aplicar» sin tocar nada la deja fuera', async () => {
      comoElServidor()
      const { direccion } = await entrar('/my-businesses?venues=id-centro,id-jardin,id-puerto')
      await abrirFiltro('3')
      await aplicar()
      expect(direccion()).toBe('/my-businesses?venues=id-centro,id-jardin,id-puerto')

      await abrirFiltro('3')
      await aplicar('Bodega')
      expect(direccion()).toBe('/my-businesses')
      expect(await screen.findByRole('button', { name: 'Sucursales Todas' })).toBeInTheDocument()
    })

    it('la cerrada elegida sigue elegida al recargar, al aplicar sin tocar nada, al ir y volver y al cambiar de fechas', async () => {
      comoElServidor()
      const { router, direccion } = await entrar('/my-businesses?venues=id-bodega')
      expect(screen.getByText('No hay sucursales que mostrar en estas fechas.')).toBeInTheDocument()
      await abrirFiltro('Bodega')
      await aplicar()
      expect(direccion()).toBe('/my-businesses?venues=id-bodega')

      await act(() => router.navigate('/venues/centro/home'))
      await act(() => router.navigate(-1))
      expect(await screen.findByRole('button', { name: 'Sucursales Bodega' })).toBeInTheDocument()

      await elegirAyer()
      expect(direccion()).toBe('/my-businesses?venues=id-bodega&period=yesterday')
      await userEvent.click(await screen.findByRole('tab', { name: 'Todas en una lista' }))
      expect(renglon('Bodega')).toBeInTheDocument()
      expect(tabla().queryByText('Centro')).not.toBeInTheDocument()
    })

    it('los espacios de la dirección no cuentan: marca las dos, como las suma el SERVIDOR', async () => {
      comoElServidor()
      await entrar('/my-businesses?venues=id-centro,%20id-puerto')
      expect(pedidas()).toEqual(['id-centro,id-puerto'])
      expect(screen.getByRole('button', { name: 'Sucursales 2' })).toBeInTheDocument()
    })

    const VER_TODAS = { name: 'Ver todas las sucursales' }
    const noSePudo = () => screen.findByText('No se pudo cargar', {}, { timeout: 5_000 })

    // 403: una no es suya. 400: en la zona de las elegidas esas fechas todavía no empiezan. Ninguno cambia por volver a preguntar.
    it.each([403, 400])('lo elegido contesta %s: no se quita nada solo; «Ver todas las sucursales» lo quita', async status => {
      m.get.mockRejectedValue({ response: { status } })
      montar(TODOS, undefined, '/my-businesses?venues=id-centro,id-ajena')
      await noSePudo()
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
      expect(document.body.textContent).not.toContain('$')
      expect(pedidas()).toEqual(['id-centro,id-ajena'])

      comoElServidor()
      await userEvent.click(screen.getByRole('button', VER_TODAS))
      expect(await screen.findByRole('button', { name: 'Sucursales Todas' })).toBeInTheDocument()
      expect(pedidas()).toEqual(['id-centro,id-ajena', undefined])
    })

    it('si vuelve el acceso, «Reintentar» trae lo elegido', async () => {
      comoElServidor([JARDIN])
      montar(TODOS, undefined, '/my-businesses?venues=id-centro')
      await noSePudo()
      comoElServidor()
      await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(await screen.findByRole('button', { name: 'Sucursales Centro' })).toBeInTheDocument()
      expect(rendimiento().getByText('$20,000')).toBeInTheDocument()
      expect(pedidas()).toEqual(['id-centro', 'id-centro'])
    })

    it('sin nada elegido, el error sólo ofrece «Reintentar»', async () => {
      m.get.mockRejectedValue({ response: { status: 403 } })
      montar()
      await noSePudo()
      expect(screen.queryByRole('button', VER_TODAS)).not.toBeInTheDocument()
    })
  })

  it.each([
    ['sin `businessPanel` (el SERVIDOR de antes)', '/', { id: 'ana', role: 'OWNER' }],
    ['con `businessPanel`', '/organizations/a', { id: 'ana', role: 'OWNER', businessPanel: null }],
  ])('si el panel de un negocio contesta 404, una sesión %s termina en «%s»', async (_, destino, user) => {
    m.user = user
    m.get.mockRejectedValue({ response: { status: 404 } })
    const router = createMemoryRouter(
      [
        { path: '/', element: <p>Su sucursal</p> },
        { path: '/organizations/:orgId', element: <DeUnNegocio /> },
      ],
      { initialEntries: ['/organizations/a'] },
    )
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    // Los reintentos de la lectura tardan 3 s.
    expect(await screen.findByText(destino === '/' ? 'Su sucursal' : 'No se pudo cargar', {}, { timeout: 5_000 })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(destino)
  })

  it('«atrás» tras un buen rato en la sucursal: sus cifras siguen ahí, sin pasar por «cargando», y conserva la altura', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2027-01-15T22:02:00Z') })
    responde(panel())
    const { router } = await entrar('/my-businesses')
    document.querySelector('main')!.scrollTop = 700
    await act(() => router.navigate('/venues/centro/home'))
    await act(() => vi.advanceTimersByTimeAsync(45 * 60_000))
    enCamino()
    await act(() => router.navigate(-1))
    expect(rendimiento().getByText('$48,250')).toBeInTheDocument()
    expect(document.querySelector('main')!.scrollTop).toBe(700)
  })
})

describe('quien ve sucursales que no son suyas', () => {
  const TODO = ['home:read', 'reports:read', 'tpv:read', 'shifts:read', 'activity:read', 'menu:read', 'inventory:read', 'billing:*']
  const ficha = (v: RenglonDeSucursal, o: object = {}) => ({
    id: v.venueId,
    slug: v.slug,
    organizationId: v.organizationId,
    timezone,
    role: 'MANAGER',
    roleDisplayName: 'Gerente',
    permissions: TODO,
    ...o,
  })
  const entra = (venues: ReturnType<typeof ficha>[], o: object = {}) => {
    m.user = { id: 'gina', role: 'MANAGER', zonePanel: { venues: venues.length }, venues, ...o }
    m.sesion = venues
  }
  /** Gerente en las dos de Negocio Norte. */
  const SOLO_NORTE = {
    venues: [CENTRO, JARDIN],
    venueOptions: [CENTRO, JARDIN].map(opcion),
    organizations: [{ id: 'a', name: 'Negocio Norte' }],
    managed: ['id-centro', 'id-jardin'],
  }
  /** Dueña de Negocio Norte y administradora de Puerto. */
  const DE_LAS_DOS = { managed: ['id-puerto'] }
  const entraDeLasDos = (enPuerto: object = {}) =>
    entra(
      [ficha(CENTRO, { role: 'OWNER' }), ficha(JARDIN, { role: 'OWNER' }), ficha(PUERTO, { roleDisplayName: 'Encargada', ...enPuerto })],
      {
        role: 'OWNER',
        businessPanel: { entry: { kind: 'ORGANIZATION', organizationId: 'a' }, organizations: [{ id: 'a', name: 'Negocio Norte' }] },
      },
    )

  it('de un solo negocio: «Todas mis sucursales», y ya se ven, sin un renglón que abrir', async () => {
    entra([ficha(CENTRO), ficha(JARDIN)])
    await abrir(SOLO_NORTE)
    expect(screen.getByRole('heading', { level: 1, name: 'Todas mis sucursales' })).toBeInTheDocument()
    expect(tabla().queryByRole('tab')).not.toBeInTheDocument()
    expect(tabla().getByRole('link', { name: 'Centro' })).toHaveAttribute('href', '/venues/centro/home')
    // Todas son de gerente: no hay de cuáles distinguirlas.
    expect(tabla().queryByText(/Tu puesto/)).not.toBeInTheDocument()
  })

  it('dueña de dos sucursales de un negocio ajeno: igual, ya se ven', async () => {
    entra([ficha(CENTRO, { role: 'OWNER' }), ficha(JARDIN, { role: 'OWNER' })], {
      role: 'OWNER',
      zonePanel: undefined,
      businessPanel: { entry: { kind: 'ALL' }, organizations: SOLO_NORTE.organizations },
    })
    await abrir({ ...SOLO_NORTE, managed: undefined })
    expect(screen.getByRole('heading', { level: 1, name: 'Todas mis sucursales' })).toBeInTheDocument()
    expect(tabla().getByRole('heading', { name: 'Tus sucursales' })).toBeInTheDocument()
    expect(tabla().queryByRole('tab')).not.toBeInTheDocument()
    expect(tabla().getByRole('link', { name: 'Centro' })).toBeInTheDocument()
  })

  it('de dos negocios: se agrupan, pero no dice que son suyos', async () => {
    entra([ficha(CENTRO), ficha(PUERTO)])
    await abrir({ venues: [CENTRO, PUERTO], managed: ['id-centro', 'id-puerto'] })
    expect(tabla().getByRole('heading', { name: 'Tus sucursales' })).toBeInTheDocument()
    expect(tabla().getByRole('tab', { name: 'Por negocio' })).toBeInTheDocument()
  })

  it('dueña de unas y con otro puesto en otras: el renglón de las que no son suyas dice cuál', async () => {
    entraDeLasDos()
    await abrir(DE_LAS_DOS)
    expect(screen.getByRole('heading', { level: 1, name: 'Todas donde trabajo' })).toBeInTheDocument()
    expect(tabla().getByRole('heading', { name: 'Tus sucursales' })).toBeInTheDocument() // una no es su negocio
    await enLista()
    expect(renglon('Puerto')).toHaveTextContent('Negocio Sur · Tu puesto: Encargada')
    expect(renglon('Centro')).not.toHaveTextContent('Tu puesto')
  })

  it('al filtrar a un solo negocio de los dos, la tabla no cambia: siguen sus pestañas y su título', async () => {
    entraDeLasDos()
    await abrir({ ...DE_LAS_DOS, venues: [CENTRO, JARDIN], organizations: [{ id: 'a', name: 'Negocio Norte' }] })
    expect(tabla().getByRole('tab', { name: 'Por negocio' })).toBeInTheDocument()
    expect(tabla().getByRole('heading', { name: 'Tus sucursales' })).toBeInTheDocument()
  })

  it.each([
    [1, '1 sucursal más no sale aquí: su plan no incluye verlas juntas.'],
    [3, '3 sucursales más no salen aquí: su plan no incluye verlas juntas.'],
  ])('las que su plan no deja ver juntas (%d): lo dice al pie de la tabla, sin liga de compra', async (venues, texto) => {
    entra([ficha(CENTRO), ficha(JARDIN)])
    await abrir({ ...SOLO_NORTE, withoutPlan: { venues } })
    expect(tabla().getByText(texto)).toBeInTheDocument()
    expect(document.body.innerHTML).not.toContain('settings/billing')
  })

  describe('una liga sale sólo si su puesto ahí abre esa pantalla', () => {
    const DE_AYER = { venueId: 'id-puerto', day: '2027-01-14', staffId: 's1', staffName: 'Ana', activity: true }
    const AVISOS: Partial<PanelDeNegocios> = {
      ...DE_LAS_DOS,
      alerts: {
        items: [
          sinVentas('id-puerto'),
          { type: 'TERMINAL_OFFLINE', venueId: 'id-puerto', terminalName: 'Uno', since: '2027-01-15T18:10:00Z' },
        ],
        total: 2,
      },
      review: {
        items: [
          { type: 'CASH_DIFFERENCE', venueId: 'id-puerto', day: '2027-01-14', sessionId: 'c1', registerName: null, amount: -50 },
          { type: 'VOIDS', ...DE_AYER, count: 2, amount: 90, kinds: { cancelled: 1, voided: 0, comped: 0, discounted: 1 } },
          { type: 'PRODUCTS_OUT', venueId: 'id-puerto', count: 2 },
          { type: 'SUPPLIES_OUT', venueId: 'id-puerto', count: 2 },
        ],
        total: 4,
        unread: [],
        withoutPlan: { sales: [], cash: [] },
      },
    }
    const LIGAS: [string, string][] = [
      ['home:read', 'Ver sucursal Puerto'],
      ['tpv:read', 'Ver terminal Puerto'],
      ['shifts:read', 'Ver corte Puerto'],
      ['activity:read', 'Ver actividad Puerto'],
      ['reports:read', 'Ver descuentos Puerto'],
      ['menu:read', 'Ver productos Puerto'],
      ['inventory:read', 'Ver insumos Puerto'],
    ]
    const ligas = () => {
      const ver = avisos().queryByRole('button', { name: 'Ver los 6' })
      if (ver) fireEvent.click(ver)
      return avisos()
        .queryAllByRole('link')
        .map(a => a.textContent)
    }

    it.each(LIGAS)('sin %s no hay «%s»; las demás siguen', async (permiso, liga) => {
      entraDeLasDos({ permissions: TODO.filter(p => p !== permiso) })
      await abrir(AVISOS)
      const hay = ligas()
      expect(hay).not.toContain(liga)
      expect(hay).toHaveLength(LIGAS.length - 1)
      // El aviso sigue: sólo le falta la liga.
      expect(avisos().getAllByRole('listitem')).toHaveLength(6)
    })

    it('un comodín también abre; y en las suyas no se pregunta', async () => {
      entraDeLasDos({ permissions: ['*:read'] })
      await abrir(AVISOS)
      expect(ligas()).toHaveLength(LIGAS.length)
    })

    it('sin sus permisos no se ofrece ninguna', async () => {
      entraDeLasDos({ permissions: null })
      await abrir(AVISOS)
      expect(ligas()).toEqual([])
    })

    it('el nombre en la tabla deja de ser liga si no abre el Inicio; el de una suya sigue', async () => {
      entraDeLasDos({ permissions: ['reports:read'] })
      await abrir(DE_LAS_DOS)
      await enLista()
      expect(tabla().getByText('Puerto')).toBeInTheDocument()
      expect(tabla().queryByRole('link', { name: 'Puerto' })).not.toBeInTheDocument()
      expect(tabla().getByRole('link', { name: 'Centro' })).toBeInTheDocument()
    })

    it('el plan de una que no es suya no se contrata, aunque vea la facturación', async () => {
      entraDeLasDos()
      await abrir({ ...DE_LAS_DOS, review: { items: [], total: 0, unread: [], withoutPlan: { sales: ['id-puerto'], cash: [] } } })
      expect(document.body.innerHTML).not.toContain('settings/billing')
    })
  })

  describe('le quitan el permiso con la pantalla abierta', () => {
    const niega = (code: string) => m.get.mockRejectedValue({ response: { status: 403, data: { code } } })
    /** Como en la app: el panel vive en /my-businesses y «/» la lleva a su sucursal. */
    const entrarAlPanel = async (en = '/my-businesses') => {
      entra([ficha(CENTRO), ficha(JARDIN)])
      responde(panel(SOLO_NORTE))
      const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
      const router = createMemoryRouter(
        [
          { path: '/', element: <p>Su sucursal</p> },
          { path: '/my-businesses', element: <BusinessPanel scope={TODOS} /> },
        ],
        { initialEntries: [en] },
      )
      render(
        <QueryClientProvider client={cliente}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      )
      await screen.findByRole('region', { name: 'Rendimiento' })
      return { cliente, router, vuelveALeer: () => act(() => cliente.refetchQueries({ queryKey: ['business-panel'] })) }
    }

    it.each([
      ['relee su sesión', () => Promise.resolve({})],
      ['la sesión no se pudo releer', () => Promise.reject(new Error('sin red'))],
    ])('le queda una sola: lo dice sin cifras, y su botón la lleva a su sucursal cuando %s', async (_, termina) => {
      const { cliente, vuelveALeer } = await entrarAlPanel()
      const sesion = vi.fn(async () => ({}))
      await cliente.prefetchQuery({ queryKey: ['status'], queryFn: sesion })
      niega('SIN_VARIAS_SUCURSALES')
      await vuelveALeer()
      expect(await screen.findByRole('alert')).toHaveTextContent('Ya no tienes varias sucursales para ver juntas')
      expect(document.body.textContent).not.toContain('$')
      expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()

      // Con la sesión de antes, «/» podría abrir la que le quitaron: espera a la nueva.
      let contesta = () => {}
      sesion.mockImplementation(() => new Promise<void>(listo => (contesta = listo)).then(termina))
      const boton = screen.getByRole('button', { name: 'Ir a mi sucursal' })
      await userEvent.click(boton)
      await waitFor(() => expect(boton).toBeDisabled())
      expect(sesion).toHaveBeenCalledTimes(2)
      expect(screen.queryByText('Su sucursal')).not.toBeInTheDocument()

      await act(async () => contesta())
      expect(await screen.findByText('Su sucursal')).toBeInTheDocument()
    })

    it('ya no ve una de las elegidas: lo dice, y «Ver todas las sucursales» enseña las que le quedan', async () => {
      const { vuelveALeer } = await entrarAlPanel('/my-businesses?venues=id-centro,id-jardin')
      niega('SUCURSAL_AJENA')
      await vuelveALeer()
      expect(await screen.findByRole('alert')).toHaveTextContent('Ya no puedes ver una de esas sucursales')
      expect(document.body.textContent).not.toContain('$')
      expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()

      responde(panel(SOLO_NORTE))
      await userEvent.click(screen.getByRole('button', { name: 'Ver todas las sucursales' }))
      expect(await screen.findByRole('region', { name: 'Rendimiento' })).toBeInTheDocument()
      expect(m.get.mock.lastCall![1].params).toEqual({ period: 'today' })
    })
  })

  it.each([
    ['con el panel leído', { venues: 2 }],
    ['si no se pudo leer', null],
  ])('antes de la primera respuesta, el día sale de la zona de las que ve juntas, no de donde no ve reportes (%s)', (_, zonePanel) => {
    vi.setSystemTime(new Date('2027-01-16T09:30:00Z')) // 4:30 a. m. en Cancún; en Ciudad de México todavía es viernes 15
    const enCancun = [CENTRO, JARDIN].map(v => ficha(v, { timezone: 'America/Cancun' }))
    const sinReportes = [PUERTO, sucursal('Lago'), sucursal('Muelle')].map(v => ficha(v, { role: 'CASHIER', permissions: ['orders:read'] }))
    entra([...enCancun, ...sinReportes], { zonePanel })
    enCamino()
    montar()
    expect(screen.getByRole('button', { name: /^Fecha/ })).toHaveTextContent('16 ene')
  })
})
