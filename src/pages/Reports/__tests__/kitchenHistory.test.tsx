// Historial de cocina (hz:nube0000:na45839e): cifras, estados de cada comanda, detalle por tiempo, filtros, vacíos y fallos.
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import printStations from '@/locales/es/printStations.json'
import reports from '@/locales/es/reports.json'
import KitchenHistory from '../KitchenHistory'

const m = vi.hoisted(() => ({ fetch: vi.fn(), config: undefined as any, venueId: 'v1', hasAccess: true, can: true }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: m.venueId, fullBasePath: '/venues/demo' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => p === 'reports:read' || (m.can && p === 'printers:read') }),
}))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: m.hasAccess }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDateTime: (v: string) => `D ${v.slice(11, 16)}`, formatTime: (v: string) => v.slice(11, 16) }),
  getLast7Days: () => ({ from: new Date('2026-11-09T10:00:00Z'), to: new Date('2026-11-16T09:59:59.999Z') }),
}))
const periodo = (dias: number) => {
  const from = new Date('2026-08-01T10:00:00Z')
  return { from, to: new Date(from.getTime() + dias * 86_400_000 - 1) }
}
vi.mock('@/components/date-range-picker', () => ({
  DateRangePicker: ({ onUpdate }: { onUpdate: (v: unknown) => void }) => (
    <>
      {[7, 92, 93].map(d => (
        <button key={d} type="button" onClick={() => onUpdate({ range: periodo(d) })}>{`${d} días`}</button>
      ))}
    </>
  ),
}))
vi.mock('@/components/LeyendaDelCorte', () => ({ LeyendaDelCorte: () => null }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('@/services/reports/kitchenHistory.service', () => ({
  // El plazo y la cancelación van aparte: `m.fetch` sólo ve qué se pidió.
  fetchKitchenHistory: (v: string, f: unknown, config: unknown) => {
    m.config = config
    return m.fetch(v, f)
  },
  kitchenHistoryKeys: { report: (v: string, f: unknown) => ['kitchen-history', v, f] },
}))
vi.mock('react-i18next', () => {
  const leer = (key: string) => key.split('.').reduce<any>((obj, part) => obj?.[part], reports)
  const t = (key: string, opts?: Record<string, unknown>) => {
    const raw = leer(opts?.count === undefined ? key : `${key}_${opts.count === 1 ? 'one' : 'other'}`)
    return typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (_, p) => String(opts?.[p] ?? '')) : key
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})

const producto = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  nombre: 'Enchiladas',
  cantidad: 2,
  cancelados: 0,
  modificadores: [],
  notas: null,
  tiempo: null,
  empezo: null,
  lista: '2026-11-15T14:19:00.000Z',
  segundos: 840,
  ...extra,
})

const comanda = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  orderId: `o-${id}`,
  folio: `F-${id}`,
  cuenta: `Mesa ${id}`,
  sePidioEn: null,
  tipo: 'DINE_IN',
  estacion: 'Cocina',
  entro: '2026-11-15T14:05:00.000Z',
  estado: 'LISTA',
  lista: '2026-11-15T14:19:00.000Z',
  segundos: 840,
  deGolpe: false,
  productos: [producto(), producto({ id: 'p2', nombre: 'Agua', cantidad: 1 })],
  ...extra,
})

const reporte = (extra: Record<string, unknown> = {}) => ({
  from: '2026-11-09T10:00:00.000Z',
  to: '2026-11-16T09:59:59.999Z',
  conPantalla: true,
  estaciones: [
    { id: 's1', name: 'Barra' },
    { id: 's2', name: 'Cocina' },
  ],
  resumen: {
    comandas: 120,
    listas: 100,
    canceladas: 1,
    enCocina: 3,
    enPapel: 0,
    sinMarcar: 7,
    deGolpe: 9,
    tiempoTipico: { segundos: 600, de: 80 },
  },
  rows: [comanda('12')],
  pagination: { page: 1, pageSize: 50, total: 120, totalPages: 3 },
  ...extra,
})

const sinComandas = () => reporte({ rows: [], pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 } })
const CUALQUIER_VACIO = /^No (entraron|hay) comandas/

const diferida = () => {
  let resolve!: (v: unknown) => void
  let reject!: (e: unknown) => void
  const promise = new Promise((ok, mal) => {
    resolve = ok
    reject = mal
  })
  return { promise, resolve, reject }
}

function renderPage() {
  const qc = new QueryClient()
  const arbol = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <KitchenHistory />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const vista = render(arbol())
  return { ...vista, repintar: () => vista.rerender(arbol()) }
}

const renglon = async (cuenta: string) => (await screen.findByText(cuenta)).closest('tr')!
const buscar = (texto: string) =>
  fireEvent.change(screen.getByPlaceholderText('Buscar por mesa, nombre o folio'), { target: { value: texto } })
const opcionesDeEstacion = () => screen.getAllByRole('option').map(o => o.getAttribute('value'))
const elegirEstacion = (id: string) => fireEvent.change(screen.getByRole('combobox', { name: 'station' }), { target: { value: id } })
const atenuada = () => document.querySelector('[aria-busy="true"]')
const esqueleto = () => document.querySelector('.animate-pulse')
/** Va el esqueleto y no queda nada de la respuesta anterior: ni un renglón, ni una cifra, ni un «no hay». */
const soloEsqueleto = () => {
  expect(esqueleto()).toBeInTheDocument()
  expect(screen.queryByText('Mesa 12')).not.toBeInTheDocument()
  expect(screen.queryByText('120')).not.toBeInTheDocument()
  expect(screen.queryByText(CUALQUIER_VACIO)).not.toBeInTheDocument()
}
/** Contesta y le da su turno a la página para pintarlo: sin eso, «no cambió nada» se afirmaría antes de tiempo. */
const contestar = (espera: ReturnType<typeof diferida>, respuesta: unknown) =>
  act(async () => {
    espera.resolve(respuesta)
    await new Promise(r => setTimeout(r, 20))
  })

const redDeVerdad = api.defaults.adapter

describe('KitchenHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.venueId = 'v1'
    m.hasAccess = true
    m.can = true
    m.fetch.mockResolvedValue(reporte())
  })
  afterEach(() => {
    vi.useRealTimers()
    act(() => onlineManager.setOnline(true))
    api.defaults.adapter = redDeVerdad
  })

  it('enseña las cuatro cifras con sus aclaraciones', async () => {
    renderPage()
    expect(await screen.findByText('120')).toBeInTheDocument()
    expect(screen.getByText('3 en cocina')).toBeInTheDocument()
    expect(screen.getByText('1 cancelada')).toBeInTheDocument()
    expect(screen.getByText('10 min')).toBeInTheDocument()
    expect(screen.getByText('de 80 comandas de todas las estaciones')).toBeInTheDocument()
    expect(screen.getByText('Marcadas de golpe').parentElement!.parentElement).toHaveTextContent('9')
    expect(screen.getByRole('button', { name: reports.kitchenHistory.cards.unmarkedInfo })).toBeInTheDocument()
    expect(screen.getByText('Página 1 de 3 · 120 comandas')).toBeInTheDocument()
    expect(m.fetch).toHaveBeenCalledWith('v1', {
      from: '2026-11-09T10:00:00.000Z',
      to: '2026-11-16T09:59:59.999Z',
      page: 1,
      pageSize: 50,
    })
  })

  it.each([
    [0, ['3 en cocina', '1 cancelada']],
    [1, ['3 en cocina', '1 en papel', '1 cancelada']],
    [12, ['3 en cocina', '12 en papel', '1 cancelada']],
  ])('la tarjeta «Comandas» dice cuántas salieron en papel, sólo si hay (%i)', async (enPapel, notas) => {
    m.fetch.mockResolvedValue(reporte({ resumen: { ...reporte().resumen, enPapel } }))
    renderPage()
    const tarjeta = (await screen.findByText('Comandas')).parentElement!.parentElement!
    const [, , ...debajo] = within(tarjeta).getAllByRole('paragraph')
    expect(debajo.map(p => p.textContent)).toEqual(notas)
  })

  it('una comanda lista: cuenta, productos en dos renglones a lo más, hora y minutos', async () => {
    renderPage()
    const fila = await renglon('Mesa 12')
    expect(within(fila).getByText('3 · Enchiladas, Agua')).toHaveClass('line-clamp-2')
    expect(within(fila).getByText('D 14:05')).toBeInTheDocument()
    expect(within(fila).getByText('14:19')).toBeInTheDocument()
    expect(within(fila).getByText('14 min')).toBeInTheDocument()
  })

  it.each([
    [30, 'menos de 1 min'],
    [3599, '1 h 0 min'],
    [6120, '1 h 42 min'],
  ])('%i segundos se lee «%s»', async (segundos, texto) => {
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12', { segundos })] }))
    renderPage()
    expect(within(await renglon('Mesa 12')).getByText(texto)).toBeInTheDocument()
  })

  it('sin mesa ni nombre, la cuenta es el folio; lo cancelado no suma a los productos', async () => {
    m.fetch.mockResolvedValue(
      reporte({
        rows: [
          comanda('9', {
            cuenta: null,
            productos: [producto({ cantidad: 3, cancelados: 1 }), producto({ id: 'p3', nombre: 'Café', cantidad: 1, cancelados: 1 })],
          }),
        ],
      }),
    )
    renderPage()
    expect(within(await renglon('F-9')).getByText('2 · Enchiladas')).toBeInTheDocument()
  })

  it.each([
    ['SIN_MARCAR', 'Sin marcar'],
    ['CANCELADA', 'Cancelada'],
    ['EN_COCINA', 'En cocina'],
    ['EN_PAPEL', 'En papel'],
  ])('%s: lo dice, sin ningún «min» y con «Sin dato» en lo que no se sabe', async (estado, texto) => {
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12', { estado, lista: null, segundos: null })] }))
    renderPage()
    const fila = await renglon('Mesa 12')
    expect(within(fila).getByText(texto)).toBeInTheDocument()
    expect(fila).not.toHaveTextContent('min')
    expect(within(fila).getByText('Sin dato')).toHaveClass('sr-only')
  })

  it('«En papel» lleva su «i», que al tocarla dice por qué no hay hora; los demás estados no la llevan', async () => {
    const { onPaperInfo } = reports.kitchenHistory.status
    const sinHora = (id: string, estado: string) => comanda(id, { estado, lista: null, segundos: null })
    m.fetch.mockResolvedValue(
      reporte({ rows: [sinHora('1', 'EN_PAPEL'), sinHora('2', 'SIN_MARCAR'), sinHora('3', 'EN_COCINA'), sinHora('4', 'CANCELADA')] }),
    )
    renderPage()
    const lista = (await renglon('Mesa 1')).cells[3]
    expect(lista).toHaveTextContent(/^En papel$/)
    expect(screen.getAllByRole('button', { name: onPaperInfo })).toHaveLength(1)
    fireEvent.click(within(lista).getByRole('button', { name: onPaperInfo }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent(onPaperInfo)
  })

  it('en papel con una pieza marcada: su hora sale al abrirla y la comanda sigue «En papel»', async () => {
    const productos = [producto(), producto({ id: 'p2', nombre: 'Agua', lista: null, segundos: null })]
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12', { estado: 'EN_PAPEL', lista: null, segundos: null, productos })] }))
    renderPage()
    const fila = await renglon('Mesa 12')
    const sigueEnPapel = () => {
      expect(fila.cells[3]).toHaveTextContent(/^En papel$/)
      expect(fila).not.toHaveTextContent('14:19')
    }
    sigueEnPapel()
    // Con una pieza ya marcada, «Nadie la marcó» se contradiría con su hora.
    expect(within(fila).getByRole('button', { name: /Nadie la terminó de marcar/ })).toBeInTheDocument()
    fireEvent.click(within(fila).getByRole('button', { name: 'Ver los productos de Mesa 12' }))
    const [marcada, sinMarcar] = within(fila.nextElementSibling as HTMLElement).getAllByRole('listitem')
    expect(marcada).toHaveTextContent('14:19')
    expect(marcada).toHaveTextContent('14 min')
    expect(within(sinMarcar).getAllByText('Sin dato')).toHaveLength(1)
    sigueEnPapel()
  })

  it('lista sin hora escrita: «Sin dato» en «Lista» y en «Tardó»', async () => {
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12', { lista: null, segundos: null })] }))
    renderPage()
    expect(within(await renglon('Mesa 12')).getAllByText('Sin dato')).toHaveLength(2)
  })

  it('de golpe: «De golpe» con su explicación', async () => {
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12', { deGolpe: true })] }))
    renderPage()
    const fila = await renglon('Mesa 12')
    expect(within(fila).getByText('De golpe')).toBeInTheDocument()
    expect(within(fila).getByRole('button', { name: reports.kitchenHistory.cards.allAtOnceInfo })).toBeInTheDocument()
  })

  it('tocar una «i» abre su explicación', async () => {
    renderPage()
    const { typicalInfo } = reports.kitchenHistory.cards
    fireEvent.click(await screen.findByRole('button', { name: typicalInfo }))
    expect(await screen.findByRole('tooltip')).toHaveTextContent(typicalInfo)
  })

  it('varios tiempos: sin «Tardó» en la comanda; al abrirla, cada producto con su hora, minutos y «Empezó»', async () => {
    m.fetch.mockResolvedValue(
      reporte({
        rows: [
          comanda('12', {
            segundos: null,
            lista: '2026-11-15T14:40:00.000Z',
            productos: [
              producto({ modificadores: ['Sin crema'], notas: 'bien doradas' }),
              producto({
                id: 'p2',
                nombre: 'Pastel',
                cantidad: 1,
                tiempo: 'Segundo tiempo',
                empezo: '2026-11-15T14:25:00.000Z',
                lista: '2026-11-15T14:40:00.000Z',
                segundos: 900,
              }),
              producto({ id: 'p3', nombre: 'Café', cantidad: 1, cancelados: 1, tiempo: 'Segundo tiempo', lista: null, segundos: null }),
            ],
          }),
        ],
      }),
    )
    renderPage()
    const fila = await renglon('Mesa 12')
    expect(within(fila).getByText('Sin dato')).toBeInTheDocument()
    expect(within(fila).getByText('2 tiempos')).toBeInTheDocument()

    const abrir = within(fila).getByRole('button', { name: 'Ver los productos de Mesa 12' })
    expect(abrir).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(abrir)
    expect(abrir).toHaveAttribute('aria-expanded', 'true')

    const detalle = fila.nextElementSibling as HTMLElement
    const [enchiladas, pastel, cafe] = within(detalle).getAllByRole('listitem')
    expect(enchiladas).toHaveTextContent('2 × Enchiladas')
    expect(enchiladas).toHaveTextContent('Sin crema')
    expect(enchiladas).toHaveTextContent('bien doradas')
    expect(enchiladas).toHaveTextContent('14:19')
    expect(enchiladas).toHaveTextContent('14 min')
    expect(enchiladas).not.toHaveTextContent('Empezó')
    expect(pastel).toHaveTextContent('Empezó 14:25')
    expect(pastel).toHaveTextContent('14:40')
    expect(pastel).toHaveTextContent('15 min')
    expect(cafe).toHaveTextContent('1 cancelado')
    expect(cafe).not.toHaveTextContent('min')
    expect(within(detalle).getAllByText('Segundo tiempo')).toHaveLength(1)

    fireEvent.click(abrir)
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
  })

  it('«N tiempos» sólo con dos o más grupos vivos: un tiempo cancelado entero no cuenta', async () => {
    const flan = producto({ id: 'p2', nombre: 'Flan', tiempo: 'Segundo tiempo' })
    m.fetch.mockResolvedValue(
      reporte({
        rows: [
          comanda('12', { productos: [producto(), { ...flan, cancelados: 2 }] }),
          comanda('7', { productos: [flan] }),
          comanda('8', { productos: [producto(), flan] }),
        ],
      }),
    )
    renderPage()
    expect(await renglon('Mesa 12')).not.toHaveTextContent(/tiempos?/)
    expect(await renglon('Mesa 7')).not.toHaveTextContent(/tiempos?/)
    expect(await renglon('Mesa 8')).toHaveTextContent('2 tiempos')
  })

  it('en el detalle, sin hora ni duración sale un solo «Sin dato»; si falta una, el suyo', async () => {
    m.fetch.mockResolvedValue(
      reporte({
        rows: [
          comanda('12', { productos: [producto({ lista: null, segundos: null }), producto({ id: 'p2', nombre: 'Agua', segundos: null })] }),
        ],
      }),
    )
    renderPage()
    const fila = await renglon('Mesa 12')
    fireEvent.click(within(fila).getByRole('button', { name: 'Ver los productos de Mesa 12' }))
    const [sinNada, sinDuracion] = within(fila.nextElementSibling as HTMLElement).getAllByRole('listitem')
    expect(within(sinNada).getAllByText('Sin dato')).toHaveLength(1)
    expect(within(sinDuracion).getAllByText('Sin dato')).toHaveLength(1)
    expect(sinDuracion).toHaveTextContent('14:19')
  })

  it('con estación elegida y sin comandas suyas, el vacío habla de los filtros, haya o no búsqueda', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    m.fetch.mockResolvedValue(reporte({ rows: [], pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 } }))
    fireEvent.change(screen.getByRole('combobox', { name: 'station' }), { target: { value: 's1' } })
    expect(await screen.findByText('No hay comandas con esos filtros en el periodo.')).toBeInTheDocument()
    buscar('zzz')
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ q: 'zzz', stationId: 's1' })))
    expect(await screen.findByText('No hay comandas con esos filtros en el periodo.')).toBeInTheDocument()
  })

  it('un solo resultado: «1 comanda»', async () => {
    m.fetch.mockResolvedValue(reporte({ pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 } }))
    renderPage()
    expect(await screen.findByText('Página 1 de 1 · 1 comanda')).toBeInTheDocument()
  })

  it('si falla la página 2, hay salida de regreso a la 1', async () => {
    m.fetch.mockImplementation((_v: string, f: { page: number }) =>
      f.page === 1 ? Promise.resolve(reporte()) : Promise.reject({ response: { status: 400 } }),
    )
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    fireEvent.click(await screen.findByRole('button', { name: 'loadFailure.backToFirstPage' }, { timeout: 4000 }))
    expect(await screen.findByText('Mesa 12')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('cambiar el periodo regresa a la página 1', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ page: 2 })))
    fireEvent.click(screen.getByRole('button', { name: '92 días' }))
    await waitFor(() =>
      expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ from: '2026-08-01T10:00:00.000Z', page: 1 })),
    )
  })

  it('sin tiempo típico: «Sin dato» y por qué', async () => {
    m.fetch.mockResolvedValue(reporte({ resumen: { ...reporte().resumen, tiempoTipico: null } }))
    renderPage()
    expect(await screen.findByText('Faltan comandas marcadas para calcularlo')).toBeInTheDocument()
    expect(screen.getByText('Tiempo típico').parentElement!.parentElement).toHaveTextContent('—Sin dato')
  })

  it('periodo sin comandas, y búsqueda sin resultados', async () => {
    m.fetch.mockResolvedValue(reporte({ rows: [], pagination: { page: 1, pageSize: 50, total: 0, totalPages: 1 } }))
    renderPage()
    expect(await screen.findByText('No entraron comandas a la pantalla de cocina en el periodo.')).toBeInTheDocument()
    buscar('zzz')
    expect(await screen.findByText('No hay comandas con esa búsqueda en el periodo.')).toBeInTheDocument()
  })

  it.each([
    ['trae comandas', () => reporte(), 'Mesa 12'],
    ['tampoco trae', sinComandas, 'No hay comandas con esa búsqueda en el periodo.'],
  ])('tras una búsqueda en cero, la siguiente no dice «no hay» hasta saberlo (%s)', async (_, respuesta, alFinal) => {
    m.fetch.mockResolvedValue(sinComandas())
    renderPage()
    const buscador = await screen.findByPlaceholderText('Buscar por mesa, nombre o folio')
    buscar('zzz')
    await screen.findByText('No hay comandas con esa búsqueda en el periodo.')

    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    buscar('mesa 12')
    expect(screen.queryByText(CUALQUIER_VACIO)).not.toBeInTheDocument()
    expect(document.querySelector('.animate-pulse')).toBeInTheDocument()
    expect(m.fetch).toHaveBeenCalledTimes(2) // todavía no la pide
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(3))
    expect(screen.queryByText(CUALQUIER_VACIO)).not.toBeInTheDocument()

    await act(async () => espera.resolve(respuesta()))
    expect(await screen.findByText(alFinal)).toBeInTheDocument()
    expect(document.querySelector('.animate-pulse')).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Buscar por mesa, nombre o folio')).toBe(buscador)
  })

  it.each([
    ['otra estación', () => fireEvent.change(screen.getByRole('combobox', { name: 'station' }), { target: { value: 's1' } })],
    ['otras fechas', () => fireEvent.click(screen.getByRole('button', { name: '92 días' }))],
  ])('sin comandas, al pedir %s tampoco dice «no hay» hasta saberlo', async (_, cambiar) => {
    m.fetch.mockResolvedValue(sinComandas())
    renderPage()
    await screen.findByText(CUALQUIER_VACIO)
    m.fetch.mockReturnValue(diferida().promise)
    cambiar()
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(2))
    soloEsqueleto()
  })

  it('más de 92 días: no pide nada y lo dice; al corregirlo, carga', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    fireEvent.click(screen.getByRole('button', { name: '93 días' }))
    expect(screen.getByText('Elige un periodo de hasta 3 meses.')).toBeInTheDocument()
    expect(screen.queryByText('Mesa 12')).not.toBeInTheDocument()
    expect(m.fetch).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '92 días' }))
    expect(await screen.findByText('Mesa 12')).toBeInTheDocument()
    expect(screen.queryByText('Elige un periodo de hasta 3 meses.')).not.toBeInTheDocument()
    expect(m.fetch).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('sin pantalla de cocina: lo explica y no hay tabla (enlace: %s)', async can => {
    m.can = can
    m.fetch.mockResolvedValue(reporte({ conPantalla: false, rows: [], estaciones: [] }))
    renderPage()
    expect(await screen.findByText('Todavía no usas la pantalla de cocina')).toBeInTheDocument()
    expect(screen.getByText(reports.kitchenHistory.empty.noDisplayText)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText('Comandas')).not.toBeInTheDocument()
    const enlace = screen.queryByRole('link', { name: `Ir a ${printStations.title}` })
    if (can) expect(enlace).toHaveAttribute('href', '/venues/demo/print-stations')
    else expect(enlace).not.toBeInTheDocument()
  })

  it('sin pantalla de cocina, el cartel no parpadea mientras se vuelve a preguntar', async () => {
    m.fetch.mockResolvedValue({ ...sinComandas(), conPantalla: false, estaciones: [] })
    renderPage()
    const cartel = await screen.findByText('Todavía no usas la pantalla de cocina')
    m.fetch.mockReturnValue(diferida().promise)
    vi.setSystemTime(Date.now() + 31_000)
    act(() => onlineManager.setOnline(false))
    act(() => onlineManager.setOnline(true)) // al volver la red se pregunta otra vez
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(2))
    expect(cartel).toBeInTheDocument()
    expect(esqueleto()).not.toBeInTheDocument()
  })

  it('sin el plan no pide nada', () => {
    m.hasAccess = false
    renderPage()
    expect(m.fetch).not.toHaveBeenCalled()
  })

  it('cambiar de estación regresa a la página 1, y la elegida se conserva aunque ya no venga ninguna', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ page: 2 })))
    m.fetch.mockResolvedValue(reporte({ estaciones: [] }))
    const selector = screen.getByRole('combobox', { name: 'station' })
    fireEvent.change(selector, { target: { value: 's1' } })
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ stationId: 's1', page: 1 })))
    await screen.findByText('Mesa 12')
    expect(screen.getByRole('combobox', { name: 'station' })).toHaveValue('s1')
    expect(opcionesDeEstacion()).toEqual(['', 'all', 's1'])
  })

  it('con una sola estación no sale el selector, ni su nombre en cada comanda, ni «todas las estaciones»', async () => {
    m.fetch.mockResolvedValue(reporte({ estaciones: [{ id: 's2', name: 'Cocina' }] }))
    renderPage()
    expect((await renglon('Mesa 12')).cells[1]).toHaveTextContent(/^Mesa 12$/)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText('de 80 comandas')).toBeInTheDocument()
  })

  it('el tiempo típico dice que es de todas las estaciones; al elegir una, ya no', async () => {
    renderPage()
    expect(await screen.findByText('de 80 comandas de todas las estaciones')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('combobox', { name: 'station' }), { target: { value: 's2' } })
    expect(await screen.findByText('de 80 comandas')).toBeInTheDocument()
  })

  it('si la cuenta cambió de mesa, dice en cuál se pidió: en su renglón, tras la estación si también sale', async () => {
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12', { sePidioEn: 'Mesa 7' }), comanda('5')] }))
    renderPage()
    const cuenta = async (mesa: string) => (await renglon(mesa)).cells[1]
    expect(within(await cuenta('Mesa 12')).getByText('Se pidió en Mesa 7')).toBeInTheDocument()
    expect(await cuenta('Mesa 12')).toHaveTextContent(/^Mesa 12CocinaSe pidió en Mesa 7$/)
    expect(await cuenta('Mesa 5')).toHaveTextContent(/^Mesa 5Cocina$/)

    fireEvent.change(screen.getByRole('combobox', { name: 'station' }), { target: { value: 's2' } })
    expect(await cuenta('Mesa 12')).toHaveTextContent(/^Mesa 12Se pidió en Mesa 7$/)
  })

  it('con varias estaciones, cada comanda dice la suya o «Sin estación» bajo la cuenta; al elegir una, ya no', async () => {
    m.fetch.mockResolvedValue(reporte({ rows: [comanda('12'), comanda('7', { estacion: 'Barra' }), comanda('3', { estacion: null })] }))
    renderPage()
    const cuenta = async (mesa: string) => (await renglon(mesa)).cells[1]
    expect(within(await cuenta('Mesa 12')).getByText('Cocina')).toBeInTheDocument()
    expect(within(await cuenta('Mesa 7')).getByText('Barra')).toBeInTheDocument()
    expect(await cuenta('Mesa 3')).toHaveTextContent(/^Mesa 3Sin estación$/)

    elegirEstacion('s2')
    expect(await cuenta('Mesa 12')).toHaveTextContent(/^Mesa 12$/)
    expect(await cuenta('Mesa 3')).toHaveTextContent(/^Mesa 3$/)
  })

  it('con una sola estación, «Sin estación» sale sólo en la comanda que no lleva ninguna', async () => {
    m.fetch.mockResolvedValue(
      reporte({ estaciones: [{ id: 's2', name: 'Cocina' }], rows: [comanda('12'), comanda('3', { estacion: null })] }),
    )
    renderPage()
    expect((await renglon('Mesa 12')).cells[1]).toHaveTextContent(/^Mesa 12$/)
    expect((await renglon('Mesa 3')).cells[1]).toHaveTextContent(/^Mesa 3Sin estación$/)
  })

  it('en un negocio sin estaciones, ninguna comanda dice «Sin estación»', async () => {
    m.fetch.mockResolvedValue(reporte({ estaciones: [], rows: [comanda('3', { estacion: null })] }))
    renderPage()
    expect((await renglon('Mesa 3')).cells[1]).toHaveTextContent(/^Mesa 3$/)
  })

  it('buscar espera 300 ms, regresa a la página 1 y nunca pide la búsqueda nueva con la página vieja', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(2))
    buscar('me')
    buscar('mesa 7')
    await act(() => new Promise(r => setTimeout(r, 200)))
    expect(m.fetch).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(3))
    expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ q: 'mesa 7', page: 1 }))
  })

  it.each<[string, () => void, Record<string, unknown>]>([
    ['otra estación', () => elegirEstacion('s1'), { stationId: 's1' }],
    ['otras fechas', () => fireEvent.click(screen.getByRole('button', { name: '92 días' })), { from: '2026-08-01T10:00:00.000Z' }],
    ['otra búsqueda', () => buscar('barra'), { q: 'barra' }],
  ])('con %s no queda nada de lo anterior desde que se toca hasta que llega lo suyo', async (_, cambiar, pedido) => {
    renderPage()
    await screen.findByText('Mesa 12')
    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    cambiar()
    soloEsqueleto()
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining(pedido)))
    soloEsqueleto()

    await contestar(espera, reporte({ rows: [comanda('7')], resumen: { ...reporte().resumen, comandas: 44 } }))
    expect(screen.getByText('Mesa 7')).toBeInTheDocument()
    expect(screen.getByText('44')).toBeInTheDocument()
    expect(esqueleto()).not.toBeInTheDocument()
  })

  it('al regresar a «Todas» nunca dice «de todas las estaciones» con el tiempo de una sola', async () => {
    renderPage()
    await screen.findByText('de 80 comandas de todas las estaciones')
    m.fetch.mockResolvedValue(reporte({ resumen: { ...reporte().resumen, tiempoTipico: { segundos: 1260, de: 30 } } }))
    elegirEstacion('s1')
    expect(await screen.findByText('de 30 comandas')).toBeInTheDocument()

    // Recién contestada, la de todas sale al instante y sin pedirla otra vez.
    elegirEstacion('all')
    expect(screen.getByText('10 min')).toBeInTheDocument()
    expect(screen.getByText('de 80 comandas de todas las estaciones')).toBeInTheDocument()
    expect(m.fetch).toHaveBeenCalledTimes(2)

    // Con otras fechas no está guardada: se espera.
    elegirEstacion('s1')
    fireEvent.click(screen.getByRole('button', { name: '92 días' }))
    await screen.findByText('de 30 comandas')
    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    elegirEstacion('all')
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(4))
    soloEsqueleto()
    expect(screen.queryByText(/de todas las estaciones/)).not.toBeInTheDocument()
    await contestar(espera, reporte())
    expect(screen.getByText('de 80 comandas de todas las estaciones')).toBeInTheDocument()
  })

  it('la respuesta de un filtro que ya se quitó no cambia nada, llegue antes o después que la del nuevo', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    const [primera, segunda, ultima] = [diferida(), diferida(), diferida()]
    for (const espera of [primera, segunda, ultima]) m.fetch.mockReturnValueOnce(espera.promise)
    elegirEstacion('s1')
    fireEvent.click(screen.getByRole('button', { name: '92 días' }))
    elegirEstacion('s2')
    expect(m.fetch).toHaveBeenCalledTimes(4)

    await contestar(primera, reporte({ rows: [comanda('1')] }))
    soloEsqueleto()
    expect(screen.queryByText('Mesa 1')).not.toBeInTheDocument()
    await contestar(ultima, reporte({ rows: [comanda('3')] }))
    expect(screen.getByText('Mesa 3')).toBeInTheDocument()
    await contestar(segunda, reporte({ rows: [comanda('2')] }))
    expect(screen.getByText('Mesa 3')).toBeInTheDocument()
    expect(screen.queryByText('Mesa 2')).not.toBeInTheDocument()
  })

  it('al pasar de página, la de antes se queda atenuada hasta que llega la otra', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ page: 2 })))
    expect(atenuada()).toContainElement(screen.getByText('Mesa 12'))
    expect(atenuada()).toContainElement(screen.getByText('120'))
    expect(esqueleto()).not.toBeInTheDocument()

    await contestar(espera, reporte({ rows: [comanda('7')], pagination: { page: 2, pageSize: 50, total: 120, totalPages: 3 } }))
    expect(screen.getByText('Mesa 7')).toBeInTheDocument()
    expect(atenuada()).toBeNull()
  })

  it('mientras llega una búsqueda, y también si falla, el buscador conserva el foco y el selector sus estaciones', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    const selector = screen.getByRole('combobox', { name: 'station' })
    const buscador = screen.getByRole('searchbox')
    const siguenAhi = () => {
      expect(buscador).toHaveFocus()
      expect(screen.getByRole('combobox', { name: 'station' })).toBe(selector)
      expect(opcionesDeEstacion()).toEqual(['', 'all', 's1', 's2'])
    }
    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    buscador.focus()
    buscar('barra')
    siguenAhi()
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(2))
    siguenAhi()
    await act(async () => espera.reject({ response: { status: 400 } }))
    await screen.findByRole('alert', {}, { timeout: 4000 })
    siguenAhi()
  })

  it('un periodo sin comandas que se vuelve a pedir no quita el selector antes de saberlo', async () => {
    const ponerFechas = (dias: string) => fireEvent.click(screen.getByRole('button', { name: dias }))
    renderPage()
    await screen.findByText('Mesa 12')
    m.fetch.mockResolvedValueOnce({ ...sinComandas(), estaciones: [] })
    ponerFechas('92 días')
    await screen.findByText(CUALQUIER_VACIO)
    expect(screen.queryByRole('combobox', { name: 'station' })).not.toBeInTheDocument()
    ponerFechas('7 días')
    await screen.findByText('Mesa 12')

    vi.setSystemTime(Date.now() + 31_000)
    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    ponerFechas('92 días')
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(4))
    soloEsqueleto()
    expect(opcionesDeEstacion()).toEqual(['', 'all', 's1', 's2'])
    await contestar(espera, { ...sinComandas(), estaciones: [] })
    expect(screen.getByText(CUALQUIER_VACIO)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'station' })).not.toBeInTheDocument()
  })

  it('mientras llega la búsqueda va el esqueleto; si falla, sale el aviso y no los datos de antes', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    const espera = diferida()
    m.fetch.mockReturnValue(espera.promise)
    buscar('barra')
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(2))
    soloEsqueleto()
    await act(async () => espera.reject({ response: { status: 400 } }))
    expect(await screen.findByRole('button', { name: /reintentar|retry/i }, { timeout: 4000 })).toBeInTheDocument()
    expect(esqueleto()).not.toBeInTheDocument()
    expect(screen.queryByText('Mesa 12')).not.toBeInTheDocument()
    expect(screen.queryByText('120')).not.toBeInTheDocument()
  })

  it('borrar la búsqueda antes de que conteste regresa a lo de antes, y su respuesta ya no cambia nada', async () => {
    renderPage()
    await screen.findByText('Mesa 12')
    const espera = diferida()
    m.fetch.mockReturnValueOnce(espera.promise)
    buscar('barra')
    await waitFor(() => expect(m.fetch).toHaveBeenLastCalledWith('v1', expect.objectContaining({ q: 'barra' })))
    soloEsqueleto()
    const sigueLoDeAntes = () => {
      expect(screen.getByText('Mesa 12')).toBeInTheDocument()
      expect(screen.getByText('120')).toBeInTheDocument()
      expect(esqueleto()).not.toBeInTheDocument()
    }
    buscar('')
    await screen.findByText('Mesa 12')
    sigueLoDeAntes()
    await contestar(espera, reporte({ rows: [comanda('7')], resumen: { ...reporte().resumen, comandas: 44 } }))
    sigueLoDeAntes()
    expect(screen.queryByText('Mesa 7')).not.toBeInTheDocument()
  })

  it('con un servidor que nunca contesta, a los 30 s sale el aviso con «Reintentar» y ya no hay esqueleto', async () => {
    vi.useFakeTimers()
    // El servicio y el cliente HTTP son los de verdad. La red calla: la petición sólo se corta cuando vence el plazo que lleva.
    const servicio = await vi.importActual<typeof import('@/services/reports/kitchenHistory.service')>(
      '@/services/reports/kitchenHistory.service',
    )
    m.fetch.mockImplementation((v, f) => servicio.fetchKitchenHistory(v, f, m.config))
    api.defaults.adapter = config =>
      new Promise((_, cortar) => {
        if (config.timeout) setTimeout(() => cortar(new AxiosError('timeout', AxiosError.ECONNABORTED, config)), config.timeout)
      })
    renderPage()
    await act(() => vi.advanceTimersByTimeAsync(29_900))
    soloEsqueleto()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(200))
    expect(within(screen.getByRole('alert')).getByRole('button', { name: /reintentar|retry/i })).toBeInTheDocument()
    expect(esqueleto()).not.toBeInTheDocument()
  })

  it('un fallo pasajero se repite solo, sin aviso', async () => {
    vi.useFakeTimers()
    m.fetch.mockRejectedValueOnce({ response: { status: 503 } })
    renderPage()
    await act(() => vi.advanceTimersByTimeAsync(400))
    expect(m.fetch).toHaveBeenCalledTimes(1)
    soloEsqueleto()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(700))
    expect(m.fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Mesa 12')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  describe('una búsqueda que no dio nada y se repite pasados 30 s', () => {
    const SIN_RESULTADOS = 'No hay comandas con esa búsqueda en el periodo.'
    /** «zzz» ya contestó cero, se borró y pasaron 31 s. Sólo se mueve la fecha: los 300 ms del buscador siguen siendo de verdad. */
    const ceroVencido = async () => {
      m.fetch.mockImplementation((_v: string, f: { q?: string }) => Promise.resolve(f.q ? sinComandas() : reporte()))
      renderPage()
      await screen.findByText('Mesa 12')
      buscar('zzz')
      await screen.findByText(SIN_RESULTADOS)
      buscar('')
      await screen.findByText('Mesa 12')
      vi.setSystemTime(Date.now() + 31_000)
    }

    it.each([
      ['trae una comanda', () => reporte({ rows: [comanda('7')] }), 'Mesa 7'],
      ['vuelve en cero', sinComandas, SIN_RESULTADOS],
    ])('no dice «no hay» hasta que llega la respuesta (%s)', async (_, respuesta, alFinal) => {
      await ceroVencido()
      const espera = diferida()
      m.fetch.mockReturnValue(espera.promise)
      buscar('zzz')
      await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(3))
      soloEsqueleto()
      await contestar(espera, respuesta())
      expect(screen.getByText(alFinal)).toBeInTheDocument()
      expect(esqueleto()).not.toBeInTheDocument()
    })

    it.each([
      ['falla', () => m.fetch.mockRejectedValue({ response: { status: 500 } })],
      ['no hay red', () => act(() => onlineManager.setOnline(false))],
    ])('si %s, sale el aviso: ni «no hay» ni el esqueleto puesto', async (_, estropear) => {
      await ceroVencido()
      estropear()
      buscar('zzz')
      expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toBeInTheDocument()
      expect(screen.queryByText(CUALQUIER_VACIO)).not.toBeInTheDocument()
      expect(esqueleto()).not.toBeInTheDocument()
    })
  })

  it.each([
    ['la búsqueda nueva', () => buscar('barra')],
    ['la página siguiente', () => fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))],
  ])('sin red, %s no enseña lo de antes como su respuesta ni se queda cargando', async (_, pedir) => {
    renderPage()
    await screen.findByText('Mesa 12')
    act(() => onlineManager.setOnline(false))
    pedir()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('Mesa 12')).not.toBeInTheDocument()
    expect(esqueleto()).not.toBeInTheDocument()
  })

  it('sin red desde la primera carga, sale el aviso y no el esqueleto; al volver, carga sola', async () => {
    act(() => onlineManager.setOnline(false))
    renderPage()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(esqueleto()).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    expect(await screen.findByText('Mesa 12')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('403: el aviso, y ni cifras ni estaciones ni tabla', async () => {
    m.fetch.mockRejectedValue({ response: { status: 403 } })
    renderPage()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByText('Comandas')).not.toBeInTheDocument()
    expect(m.fetch).toHaveBeenCalledTimes(1)
  })

  it('al cambiar de sucursal no se ve nada de la anterior, aunque su respuesta llegue después', async () => {
    const vista = renderPage()
    await screen.findByText('Mesa 12')
    const deA = diferida()
    const deB = diferida()
    m.fetch.mockImplementation((venueId: string) => (venueId === 'v1' ? deA.promise : deB.promise))
    elegirEstacion('s1')
    await waitFor(() => expect(m.fetch).toHaveBeenCalledTimes(2))

    m.venueId = 'v2'
    vista.repintar()
    expect(screen.queryByText('Mesa 12')).not.toBeInTheDocument()
    expect(screen.queryByText('120')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(atenuada()).toBeNull()
    expect(m.fetch).toHaveBeenLastCalledWith('v2', expect.not.objectContaining({ stationId: 's1' }))

    await act(async () =>
      deB.resolve(
        reporte({
          rows: [comanda('B')],
          estaciones: [
            { id: 'b1', name: 'Uno' },
            { id: 'b2', name: 'Dos' },
          ],
          resumen: { ...reporte().resumen, comandas: 44 },
        }),
      ),
    )
    await screen.findByText('Mesa B')
    await act(async () => deA.resolve(reporte()))
    expect(screen.getByText('Mesa B')).toBeInTheDocument()
    expect(screen.getByText('44')).toBeInTheDocument()
    expect(screen.queryByText('Mesa 12')).not.toBeInTheDocument()
    expect(opcionesDeEstacion()).toEqual(['', 'all', 'b1', 'b2'])
  })
})
