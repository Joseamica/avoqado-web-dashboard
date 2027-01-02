// El tablero: lo que la persona ve y lo que se le pide al SERVIDOR. Un SERVIDOR chico guarda en qué columna va cada pieza, pagina y mueve como el de
// verdad. Textos reales de es/.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import { workOrderKeys } from '@/hooks/use-work-orders'
import type { AjustesVista, ColumnaDelTablero, FichaVista, TarjetaDelTablero } from '@/types/workOrder'

const srv = vi.hoisted(() => ({
  getWorkOrderBoard: vi.fn(),
  getWorkOrderColumn: vi.fn(),
  moveWorkOrderItem: vi.fn(),
  getWorkOrder: vi.fn(),
  listWorkOrders: vi.fn(),
}))
const h = vi.hoisted(() => ({ sin: [] as string[] }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), ...srv }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }), toast }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !h.sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))

import { Tablero } from './Tablero'

type Guardada = Partial<TarjetaDelTablero> & { en: string }
let piezas: Record<string, Guardada>
let etapas: { id: string; name: string }[]
let archivadas: Record<string, string>

/** Tarjetas por columna: las decide el SERVIDOR. */
let CARGA = 20
const tarjetasDe = (key: string): TarjetaDelTablero[] =>
  Object.entries(piezas)
    .filter(([, p]) => (key === 'archived' ? p.en in archivadas : p.en === key))
    .map(([id, { en, ...p }]) => ({
      stageName: archivadas[en] ?? null,
      workOrderId: `o-${id}`,
      itemId: key === 'quoted' ? null : id,
      folio: 'E-0142',
      customerName: `Cliente de ${id}`,
      title: id,
      pieces: 1,
      promisedOn: '2027-02-14',
      promisedTime: null,
      changePending: false,
      when: null,
      ...p,
    }))
    .sort(
      (a, b) =>
        (a.promisedOn ?? '9999').localeCompare(b.promisedOn ?? '9999') ||
        Number(b.folio.replace('E-', '')) - Number(a.folio.replace('E-', '')),
    )
const columna = (key: string, name: string | null): ColumnaDelTablero => {
  const suyas = tarjetasDe(key)
  return { key, name, total: suyas.length, cards: suyas.slice(0, CARGA) }
}
const tablero = async () => ({
  columns: [
    columna('quoted', null),
    ...etapas.map(e => columna(e.id, e.name)),
    ...(tarjetasDe('archived').length ? [columna('archived', null)] : []),
    columna('ready', null),
  ],
  pageSize: CARGA,
})
const pagina = async (_v: string, key: string, { page, pageSize }: { page: number; pageSize: number }) => ({
  cards: tarjetasDe(key).slice((page - 1) * pageSize, page * pageSize),
  total: tarjetasDe(key).length,
  page,
  pageSize,
})
/** La ficha de un encargo: dónde está de verdad cada una de sus piezas. Una lista conserva la etapa en la que terminó. */
const ficha = async (_v: string, id: string) =>
  ({
    id,
    version: 7,
    items: Object.entries(piezas)
      .filter(([pieza, p]) => (p.workOrderId ?? `o-${pieza}`) === id)
      .map(([pieza, { en }]) => ({ id: pieza, title: pieza, ready: en === 'ready', stageId: en === 'ready' ? 's2' : en })),
  }) as FichaVista
const mover = async (v: string, id: string, itemId: string, to: string) => {
  piezas = { ...piezas, [itemId]: { ...piezas[itemId], en: to } }
  return ficha(v, id)
}
const rechazo = (status: number, code: string | undefined, message: string) => ({ response: { status, data: { code, message } } })
/** No contestó en su plazo: así llega de axios, y `leerConPlazoTotal` no lo repite. */
const SIN_RED = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })
/** El SERVIDOR colgado: recibe la petición y nunca contesta. Sólo termina si quien pregunta le puso plazo. */
const colgado = (...args: unknown[]) =>
  new Promise<never>((_, no) => {
    const plazo = (args[args.length - 1] as { timeout?: number } | undefined)?.timeout
    if (plazo) setTimeout(() => no(SIN_RED), plazo)
  })
/** El reloj se detiene y sólo lo mueve `pasan`, a pasos: React no pinta hasta que cada uno termina. */
const reloj = () => vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: Date.now() })
async function pasan(ms: number) {
  for (let i = 0; i < ms; i += 250) await act(() => vi.advanceTimersByTimeAsync(250))
}
function aplazada() {
  let listo!: () => void
  let fallar!: (e: unknown) => void
  const promesa = new Promise<void>((si, no) => ((listo = si), (fallar = no)))
  return { promesa, listo, fallar }
}

const AJUSTES = { enabled: true, hasLive: true, itemNoun: 'mueble', stages: [] } as unknown as AjustesVista
function pintar(ruta = '/encargos#tablero', mas: { hasLive?: boolean; onCrear?: () => void } = {}) {
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, workOrders } },
  })
  const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
  const router = createMemoryRouter(
    [
      {
        path: '/encargos',
        element: <Tablero venueId="v1" ajustes={{ ...AJUSTES, hasLive: mas.hasLive ?? true }} onCrear={mas.onCrear} />,
      },
      { path: '/venues/demo/work-orders/:id', element: <p>La ficha</p> },
    ],
    { initialEntries: [ruta] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { router, cliente }
}
const col = (name: string) => screen.getByRole('region', { name })
const tarjetas = (name: string) =>
  within(col(name))
    .queryAllByRole('listitem')
    .map(li =>
      within(li)
        .getByRole('link')
        .textContent!.replace(/^E-\d+/, ''),
    )
/** El total que se lee en el encabezado de la columna. */
const total = (name: string) => within(col(name)).getByRole('heading').parentElement!.textContent!.replace(name, '')
const resumen = (...nombres: string[]) => nombres.map(n => `${n} ${total(n)}: ${tarjetas(n).join(', ')}`)
const botonDe = (pieza: string) =>
  within(screen.getByRole('link', { name: new RegExp(`${pieza}$`) }).closest('li')!).getByRole('button', {
    name: /^(Mover a: |Moviendo…$)/,
  })
async function opcionesDe(pieza: string) {
  fireEvent.keyDown(botonDe(pieza), { key: 'Enter' })
  return (await screen.findAllByRole('menuitem')).map(o => o.textContent)
}
async function moverA(pieza: string, destino: string) {
  await opcionesDe(pieza)
  fireEvent.click(screen.getByRole('menuitem', { name: destino }))
}
const abierto = () => screen.findByRole('region', { name: 'Listo' })
const reposo = (ms = 20) => act(() => new Promise<void>(listo => setTimeout(listo, ms)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T18:00:00Z') })
  h.sin = []
  CARGA = 20
  etapas = [
    { id: 's1', name: 'Por empezar' },
    { id: 's2', name: 'En taller' },
  ]
  archivadas = {}
  piezas = { Cotizada: { en: 'quoted', pieces: 3 }, Mesa: { en: 's1' }, Silla: { en: 's1' }, Banco: { en: 's2' }, Lámpara: { en: 'ready' } }
  srv.getWorkOrderBoard.mockImplementation(tablero)
  srv.getWorkOrderColumn.mockImplementation(pagina)
  srv.moveWorkOrderItem.mockImplementation(mover)
  srv.getWorkOrder.mockImplementation(ficha)
  srv.listWorkOrders.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, counts: { today: 0, tomorrow: 0, overdue: 0 } })
})
afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('Tablero · lo que se lee', () => {
  it('una columna por etapa, entre «Cotizado» y «Listo», con el total del SERVIDOR', async () => {
    piezas = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`P${i}`, { en: 's1' }]))
    pintar()
    await abierto()
    expect(screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))).toEqual(['Cotizado', 'Por empezar', 'En taller', 'Listo'])
    expect(total('Por empezar')).toBe('45')
    expect(tarjetas('Por empezar')).toHaveLength(20)
    expect(within(col('En taller')).getByText('Nada por aquí')).toBeInTheDocument()
  })

  it('cada tarjeta: folio, pieza, cliente y entrega; y abre su ficha', async () => {
    piezas = {
      Mesa: { en: 's1', promisedOn: '2027-01-08', promisedTime: '17:30', pieces: 3, changePending: true, when: 'late' },
      Lámpara: { en: 'ready', promisedOn: '2027-01-10', when: 'today' },
      Cotizada: { en: 'quoted', promisedOn: '2027-01-08', pieces: 3 },
    }
    const { router } = pintar()
    await abierto()
    const mesa = within(col('Por empezar')).getByRole('listitem')
    expect(mesa).toHaveTextContent(/E-0142Mesa.*Cliente de Mesa.*Con 2 más en el encargo.*Con un cambio pendiente.*8 ene, 5:30.*Atrasado/)
    expect(within(col('Listo')).getByRole('listitem')).toHaveTextContent(/10 ene.*Hoy/)
    expect(within(col('Cotizado')).getByRole('listitem')).toHaveTextContent(/Cotizada y 2 más/)
    expect(within(col('Cotizado')).getByRole('listitem')).not.toHaveTextContent(/Atrasado|Hoy/)
    fireEvent.click(within(mesa).getByRole('link'))
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders/o-Mesa')
  })

  it('«Hoy» y «Atrasado» los dice el SERVIDOR: el reloj de esta computadora no cuenta', async () => {
    piezas = {
      Mesa: { en: 's1', promisedOn: '2027-03-01', when: 'late' },
      Silla: { en: 's1', promisedOn: '2027-01-02' },
      Banco: { en: 's1', promisedOn: '2027-01-10' },
    }
    pintar()
    await abierto()
    const tarjeta = (pieza: string) => botonDe(pieza).closest('li')
    expect(tarjeta('Mesa')).toHaveTextContent('Atrasado')
    expect(
      within(tarjeta('Mesa')!)
        .getByText(/Atrasado/)
        .closest('p'),
    ).toHaveClass('text-destructive')
    expect(tarjeta('Silla')).not.toHaveTextContent(/Atrasado|Hoy/)
    expect(tarjeta('Banco')).not.toHaveTextContent(/Atrasado|Hoy/)
  })

  it('lo de etapas archivadas sale junto, cada una con el nombre de la suya, y no se puede mover ahí', async () => {
    archivadas = { v1: 'Grabado', v2: 'Pulido' }
    piezas = { ...piezas, Reloj: { en: 'v1' }, Cadena: { en: 'v2' } }
    pintar()
    await abierto()
    expect(
      within(col('Etapas archivadas'))
        .getAllByRole('listitem')
        .map(li => li.textContent),
    ).toEqual([expect.stringContaining('Grabado'), expect.stringContaining('Pulido')])
    expect(await opcionesDe('Mesa')).toEqual(['En taller', 'Listo'])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await moverA('Reloj', 'En taller')
    await waitFor(() => expect(tarjetas('En taller')).toContain('Reloj'))
    expect(within(col('En taller')).queryByText('Grabado')).not.toBeInTheDocument()
    await reposo()
    await moverA('Cadena', 'Listo')
    expect(screen.queryByRole('region', { name: 'Etapas archivadas' })).not.toBeInTheDocument()
  })

  it('sin nada archivado no sale esa columna; con una sola etapa también se puede avanzar', async () => {
    etapas = etapas.slice(0, 1)
    piezas = { Mesa: { en: 's1' } }
    pintar()
    await abierto()
    expect(screen.queryByRole('region', { name: 'Etapas archivadas' })).not.toBeInTheDocument()
    expect(await opcionesDe('Mesa')).toEqual(['Listo'])
  })

  it('«Falta el anticipo», sólo en la que lo dice el SERVIDOR', async () => {
    piezas = { Mesa: { en: 's1', depositMissing: true }, Silla: { en: 's1', depositMissing: false }, Banco: { en: 's2' } }
    pintar()
    await abierto()
    expect(screen.getAllByText('Falta el anticipo').map(p => p.closest('li')!.textContent)).toEqual([expect.stringContaining('Mesa')])
  })

  it('lo aprobado se mueve; lo que sólo está cotizado, no', async () => {
    pintar()
    await abierto()
    expect(botonDe('Mesa')).toBeInTheDocument()
    expect(within(col('Cotizado')).queryByRole('button', { name: /Mover a/ })).not.toBeInTheDocument()
  })

  it('sin `work-orders:manage` se ve, pero no hay «Mover a»', async () => {
    h.sin = ['work-orders:manage']
    pintar()
    await abierto()
    expect(tarjetas('Por empezar')).toEqual(['Mesa', 'Silla'])
    expect(screen.queryByRole('button', { name: /Mover a/ })).not.toBeInTheDocument()
  })
})

describe('Tablero · mover', () => {
  it('cambia de columna al momento y ajusta los dos totales; luego se vuelve a leer', async () => {
    const lenta = aplazada()
    srv.moveWorkOrderItem.mockImplementation(async (...a: Parameters<typeof mover>) => (await lenta.promesa, mover(...a)))
    pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    expect(resumen('Por empezar', 'En taller', 'Listo')).toEqual(['Por empezar 1: Silla', 'En taller 2: Banco, Mesa', 'Listo 1: Lámpara'])
    expect(botonDe('Mesa')).toHaveTextContent('Moviendo…')
    expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()
    lenta.listo()
    await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(botonDe('Mesa')).toBeEnabled())
    expect(srv.moveWorkOrderItem.mock.calls).toEqual([['v1', 'o-Mesa', 'Mesa', 's2']])
    expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Mesa, Banco'])
    expect(toast.mock.calls).toEqual([[{ title: '«Mesa» pasó a «En taller»' }]])
  })

  it('mientras se vuelve a leer no regresa de donde salió', async () => {
    pintar()
    await abierto()
    const lenta = aplazada()
    srv.getWorkOrderBoard.mockImplementation(async () => (await lenta.promesa, tablero()))
    await moverA('Mesa', 'En taller')
    await waitFor(() => expect(toast).toHaveBeenCalled())
    await reposo()
    expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Banco, Mesa'])
    expect(botonDe('Mesa')).toHaveTextContent('Mover a')
    lenta.listo()
    await waitFor(() => expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Mesa, Banco']))
  })

  it('se acomoda por su entrega, como la ordena el SERVIDOR', async () => {
    piezas = {
      Mesa: { en: 's1', promisedOn: '2027-01-20' },
      Silla: { en: 's1', promisedOn: '2027-02-01' },
      Banco: { en: 's1', promisedOn: null, folio: 'E-0001' },
      A: { en: 's2', promisedOn: '2027-01-15' },
      B: { en: 's2', promisedOn: '2027-01-25' },
      C: { en: 's2', promisedOn: null },
    }
    srv.moveWorkOrderItem.mockReturnValue(new Promise(() => undefined))
    pintar()
    await abierto()
    for (const pieza of ['Mesa', 'Silla', 'Banco']) await moverA(pieza, 'En taller')
    expect(tarjetas('En taller')).toEqual(['A', 'Mesa', 'B', 'Silla', 'C', 'Banco'])
  })

  it('el mismo día, primero el folio más nuevo; y las del mismo encargo, siempre en el mismo orden', async () => {
    piezas = {
      Mesa: { en: 's1', folio: 'E-9998' },
      'B-pata': { en: 's1', folio: 'E-9998' },
      Nueva: { en: 's2', folio: 'E-10000' },
      Reciente: { en: 's2', folio: 'E-9999' },
      'A-base': { en: 's2', folio: 'E-9998' },
      'C-tapa': { en: 's2', folio: 'E-9998' },
      Vieja: { en: 's2', folio: 'E-0142' },
    }
    srv.moveWorkOrderItem.mockReturnValue(new Promise(() => undefined))
    pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    await moverA('B-pata', 'En taller')
    expect(tarjetas('En taller')).toEqual(['Nueva', 'Reciente', 'A-base', 'B-pata', 'C-tapa', 'Mesa', 'Vieja'])
  })

  it('al pasar a «Listo» deja de ir atrasada; lo de hoy sigue siendo de hoy, y al regresar se queda como venía', async () => {
    piezas = {
      Mesa: { en: 's1', when: 'late' },
      Silla: { en: 's1', when: 'today' },
      Banco: { en: 's1', when: 'late' },
      Lámpara: { en: 'ready' },
    }
    srv.moveWorkOrderItem.mockReturnValue(new Promise(() => undefined))
    pintar()
    await abierto()
    const tarjeta = (pieza: string) => botonDe(pieza).closest('li')
    await moverA('Mesa', 'Listo')
    expect(tarjeta('Mesa')).not.toHaveTextContent(/Atrasado|Hoy/)
    await moverA('Silla', 'Listo')
    expect(tarjeta('Silla')).toHaveTextContent('Hoy')
    await moverA('Banco', 'En taller')
    expect(tarjeta('Banco')).toHaveTextContent('Atrasado')
    await moverA('Lámpara', 'En taller')
    expect(tarjeta('Lámpara')).not.toHaveTextContent(/Atrasado|Hoy/)
  })

  it('dos toques son una petición, y otra pieza sí se puede mover mientras tanto', async () => {
    const lenta = aplazada()
    srv.moveWorkOrderItem.mockImplementation(async (...a: Parameters<typeof mover>) => (await lenta.promesa, mover(...a)))
    pintar()
    await abierto()
    await opcionesDe('Mesa')
    const opcion = screen.getByRole('menuitem', { name: 'En taller' })
    act(() => {
      opcion.click()
      opcion.click()
    })
    expect(botonDe('Mesa')).toBeDisabled()
    await moverA('Silla', 'Listo')
    expect(srv.moveWorkOrderItem.mock.calls.map(c => c.slice(2))).toEqual([
      ['Mesa', 's2'],
      ['Silla', 'ready'],
    ])
    expect(resumen('Por empezar', 'En taller', 'Listo')).toEqual(['Por empezar 0: ', 'En taller 2: Banco, Mesa', 'Listo 2: Lámpara, Silla'])
    lenta.listo()
    await waitFor(() => expect(botonDe('Mesa')).toBeEnabled())
  })

  it('el segundo toque de un doble toque cae en la tarjeta que tapaba el menú: no abre su ficha', async () => {
    const { router } = pintar()
    await abierto()
    const silla = within(col('Por empezar')).getByRole('link', { name: /Silla/ })
    fireEvent.click(silla, { detail: 2 })
    expect(router.state.location.pathname).toBe('/encargos')
    fireEvent.click(silla, { detail: 1 })
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders/o-Silla')
  })

  it('si se relee mientras una va en camino y el SERVIDOR ya la movió, no la cuenta dos veces', async () => {
    const lenta = aplazada()
    srv.moveWorkOrderItem.mockImplementation(async (...a: Parameters<typeof mover>) => {
      const respuesta = await mover(...a)
      if (a[2] === 'Mesa') await lenta.promesa
      return respuesta
    })
    pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    await moverA('Silla', 'Listo') // al contestar ésta se relee todo
    await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(botonDe('Silla')).toBeEnabled())
    await reposo()
    expect(botonDe('Mesa')).toHaveTextContent('Moviendo…')
    expect(resumen('Por empezar', 'En taller', 'Listo')).toEqual(['Por empezar 0: ', 'En taller 2: Mesa, Banco', 'Listo 2: Silla, Lámpara'])
    lenta.listo()
    await waitFor(() => expect(botonDe('Mesa')).toBeEnabled())
  })

  it('la que sale de una etapa archivada deja de decir de cuál era, desde el primer momento', async () => {
    archivadas = { v1: 'Grabado' }
    piezas = { Reloj: { en: 'v1' } }
    srv.moveWorkOrderItem.mockReturnValue(new Promise(() => undefined))
    pintar()
    await abierto()
    expect(screen.getByText('Grabado')).toBeInTheDocument()
    await moverA('Reloj', 'En taller')
    expect(tarjetas('En taller')).toEqual(['Reloj'])
    expect(screen.queryByText('Grabado')).not.toBeInTheDocument()
  })

  it('si el SERVIDOR la rechaza, regresa con sus totales y dice por qué', async () => {
    const lenta = aplazada()
    srv.moveWorkOrderItem.mockImplementation(() => lenta.promesa)
    pintar()
    await abierto()
    await moverA('Mesa', 'Listo')
    expect(resumen('Por empezar', 'Listo')).toEqual(['Por empezar 1: Silla', 'Listo 2: Lámpara, Mesa'])
    // Un encargo que sólo está cotizado: el SERVIDOR lo rechaza sin `code`.
    lenta.fallar(rechazo(409, undefined, 'Este encargo todavía no está aprobado. Sus piezas se mueven cuando se apruebe.'))
    await waitFor(() => expect(resumen('Por empezar', 'Listo')).toEqual(['Por empezar 2: Mesa, Silla', 'Listo 1: Lámpara']))
    expect(toast.mock.calls).toEqual([
      [
        expect.objectContaining({
          variant: 'destructive',
          title: 'No se movió «Mesa»',
          description: 'Este encargo todavía no está aprobado. Sus piezas se mueven cuando se apruebe.',
        }),
      ],
    ])
    expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(botonDe('Mesa')).toBeEnabled())
  })

  it.each([
    ['la etapa ya no se usa', rechazo(409, 'WORK_ORDER_STAGE_ARCHIVED', 'Esa etapa ya no se usa. Elige otra.')],
    ['la pieza ya no está', rechazo(404, 'WORK_ORDER_NOT_FOUND', 'Esa pieza ya no está en el encargo. Vuelve a abrirlo.')],
  ])('%s: el tablero estaba viejo, se vuelve a leer y lo dice', async (_caso, error) => {
    pintar()
    await abierto()
    srv.moveWorkOrderItem.mockRejectedValue(error)
    etapas = etapas.slice(0, 1)
    delete piezas.Mesa
    await moverA('Mesa', 'En taller')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'En taller' })).not.toBeInTheDocument())
    expect(tarjetas('Por empezar')).toEqual(['Silla'])
    expect(toast.mock.calls[0][0].description).toContain('El tablero cambió mientras lo veías; te lo actualizamos.')
    expect(toast.mock.calls[0][0].description).toContain(error.response.data.message)
  })

  describe('sin respuesta', () => {
    const sePierde = async (...a: Parameters<typeof mover>) => {
      await mover(...a)
      throw SIN_RED
    }

    it.each([
      ['En taller', 's2'],
      ['Listo', 'ready'],
    ])('sí pasó a «%s»: lo averigua en SU encargo y sigue como si nada', async (a, llave) => {
      // Cae después de las 20 que trae el tablero: ahí no se vería.
      for (let i = 0; i < 25; i++) piezas[`Q${i}`] = { en: llave, promisedOn: '2027-01-15' }
      srv.moveWorkOrderItem.mockImplementation(sePierde)
      pintar()
      await abierto()
      await moverA('Mesa', a)
      await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: `«Mesa» pasó a «${a}»` }]]))
      expect(srv.getWorkOrder.mock.calls.map(c => c.slice(0, 2))).toEqual([['v1', 'o-Mesa']])
      await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
      await reposo()
      expect(tarjetas('Por empezar')).toEqual(['Silla'])
      expect(total('Por empezar')).toBe('1')
    })

    it('mientras lo averigua sigue «Moviendo…», y el tablero se lee después: no antes de saber', async () => {
      const lenta = aplazada()
      srv.moveWorkOrderItem.mockRejectedValue(SIN_RED)
      // El SERVIDOR la movió tarde: cuando ya se había perdido la respuesta.
      srv.getWorkOrder.mockImplementation(async (v: string, id: string) => (await lenta.promesa, mover(v, id, 'Mesa', 's2')))
      pintar()
      await abierto()
      await moverA('Mesa', 'En taller')
      await reposo()
      expect(botonDe('Mesa')).toHaveTextContent('Moviendo…')
      expect(tarjetas('En taller')).toContain('Mesa')
      expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(1)
      lenta.listo()
      await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Mesa, Banco']))
    })

    it.each([
      ['sigue donde estaba', ficha],
      ['tampoco se pudo leer', async () => Promise.reject(SIN_RED)],
      ['ya no está en el encargo', async () => ({ id: 'o-Mesa', items: [] })],
      [
        'la que ya está ahí es otra pieza de su encargo',
        async () => ({ id: 'o-Mesa', items: [{ id: 'Pata', ready: false, stageId: 's2' }] }),
      ],
      ['el encargo ya no se puede abrir', async () => Promise.reject(rechazo(404, 'WORK_ORDER_NOT_FOUND', 'No encontramos este encargo.'))],
    ])('%s: dice que no se sabe, nunca que falló', async (_caso, leer) => {
      srv.moveWorkOrderItem.mockRejectedValue(SIN_RED)
      srv.getWorkOrder.mockImplementation(leer)
      pintar()
      await abierto()
      await moverA('Mesa', 'En taller')
      await waitFor(() => expect(toast).toHaveBeenCalled())
      expect(toast.mock.calls).toEqual([
        [
          expect.objectContaining({
            title: 'No sabemos si se movió «Mesa»',
            description: 'Revisa en el tablero en qué etapa quedó antes de repetirlo.',
          }),
        ],
      ])
      expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 2: Mesa, Silla', 'En taller 1: Banco'])
      await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
    })

    it('con el SERVIDOR colgado, a los 10 s de no poder averiguarlo lo dice', async () => {
      srv.moveWorkOrderItem.mockRejectedValue(SIN_RED)
      srv.getWorkOrder.mockImplementation(colgado)
      pintar()
      await abierto()
      await opcionesDe('Mesa')
      reloj()
      fireEvent.click(screen.getByRole('menuitem', { name: 'En taller' }))
      await pasan(9_000)
      expect(toast).not.toHaveBeenCalled()
      await pasan(1_500)
      expect(toast.mock.calls[0][0].title).toBe('No sabemos si se movió «Mesa»')
    })

    it('entró otra persona en este navegador: tampoco se sabe, y no se averigua a su nombre', async () => {
      const mensaje = 'Entró otra persona en este navegador. Revisa si se guardó antes de repetirlo.'
      srv.moveWorkOrderItem.mockRejectedValue(rechazo(503, 'GUARDADO_OTRA_SESION', mensaje))
      pintar()
      await abierto()
      await moverA('Mesa', 'En taller')
      await waitFor(() => expect(toast).toHaveBeenCalled())
      expect(toast.mock.calls[0][0]).toMatchObject({ title: 'No sabemos si se movió «Mesa»', description: mensaje })
      expect(srv.getWorkOrder).not.toHaveBeenCalled()
    })
  })

  it('se movió pero ya no se pudo volver a leer: se queda donde la puso y dice que puede estar viejo', async () => {
    pintar()
    await abierto()
    srv.getWorkOrderBoard.mockRejectedValue(SIN_RED)
    await moverA('Mesa', 'En taller')
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar')
    expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Banco, Mesa'])
    srv.getWorkOrderBoard.mockImplementation(tablero)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Mesa, Banco'])
  })

  it('lo que otra persona movió después no se pisa con lo que hizo ésta', async () => {
    const { cliente } = pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    await waitFor(() => expect(botonDe('Mesa')).toBeEnabled())
    piezas.Mesa = { en: 'ready' }
    const lenta = aplazada()
    await act(() => cliente.invalidateQueries({ queryKey: workOrderKeys.board('v1') }))
    await waitFor(() => expect(tarjetas('Listo')).toContain('Mesa'))
    srv.getWorkOrderBoard.mockImplementation(async () => (await lenta.promesa, tablero()))
    void act(() => void cliente.invalidateQueries({ queryKey: workOrderKeys.board('v1') }))
    await reposo()
    expect(tarjetas('Listo')).toContain('Mesa')
    expect(tarjetas('En taller')).toEqual(['Banco'])
    lenta.listo()
    await reposo()
  })

  it('el foco se queda en la tarjeta que se movió: se puede seguir con el teclado', async () => {
    pintar()
    await abierto()
    botonDe('Mesa').focus()
    await moverA('Mesa', 'En taller')
    await waitFor(() => expect(botonDe('Mesa')).toHaveFocus())
  })

  it('no dice que se le avisó al cliente al llegar a «Listo»', async () => {
    pintar()
    await abierto()
    await moverA('Mesa', 'Listo')
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(JSON.stringify(toast.mock.calls)).not.toMatch(/avis|client|mand/i)
  })
})

describe('Tablero · «Cargar más»', () => {
  beforeEach(() => {
    piezas = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`P${String(i).padStart(2, '0')}`, { en: 's1' }]))
  })
  const mas = () => within(col('Por empezar')).getByRole('button', { name: 'Cargar más' })

  it('sólo en la columna que tiene más; pide desde la página 2 y no repite', async () => {
    pintar()
    await abierto()
    expect(screen.getAllByRole('button', { name: 'Cargar más' })).toHaveLength(1)
    piezas = { Nueva: { en: 's1' }, ...piezas } // otra persona agregó una: la última de la página 1 se recorre a la 2
    vi.setSystemTime(Date.now() + 5_000)
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar').length).toBeGreaterThan(20))
    expect(srv.getWorkOrderColumn.mock.calls[0].slice(0, 3)).toEqual(['v1', 's1', { page: 2, pageSize: 20 }])
    const vistas = tarjetas('Por empezar')
    expect(new Set(vistas).size).toBe(vistas.length)
    // El total que llegó ya no es el del tablero: se vuelve a leer y los dos dicen lo mismo.
    await waitFor(() => expect(total('Por empezar')).toBe('46'))
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(46))
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument()
  })

  it('pide de a cuantas trae el tablero, no de a cuantas crea el panel: no se salta ninguna', async () => {
    CARGA = 7
    pintar()
    await abierto()
    expect(tarjetas('Por empezar')).toHaveLength(7)
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(14))
    expect(srv.getWorkOrderColumn.mock.calls[0].slice(0, 3)).toEqual(['v1', 's1', { page: 2, pageSize: 7 }])
    expect(tarjetas('Por empezar')).toEqual(Array.from({ length: 14 }, (_, i) => `P${String(i).padStart(2, '0')}`))
  })

  it('lo que el tablero ya trae en otra columna no sale también en «Cargar más»', async () => {
    // Otra persona las movió entre una lectura y la otra, y entraron otras tantas: el total sigue igual y nada obliga a releer.
    piezas.Banco = { en: 's2', workOrderId: 'o-1' }
    piezas.Cotizada = { en: 'quoted', workOrderId: 'o-2' }
    pintar()
    await abierto()
    srv.getWorkOrderColumn.mockImplementation(async (...a: Parameters<typeof pagina>) => {
      const leida = await pagina(...a)
      const [una, otra] = leida.cards
      const cards = [
        { ...una, itemId: 'Banco', title: 'Banco', workOrderId: 'o-1' },
        { ...otra, title: 'Cotizada', workOrderId: 'o-2' },
      ]
      return { ...leida, cards: [...cards, ...leida.cards.slice(2)] }
    })
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar').length).toBeGreaterThan(20))
    expect(tarjetas('Por empezar')).toHaveLength(38)
    expect(screen.getAllByRole('link', { name: /Banco$/ })).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: /Cotizada$/ })).toHaveLength(1)
    expect(tarjetas('En taller')).toEqual(['Banco'])
  })

  it('mover una que salió con «Cargar más» también la quita de ahí', async () => {
    pintar()
    await abierto()
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))
    await moverA('P30', 'En taller')
    expect(tarjetas('Por empezar')).not.toContain('P30')
    expect(resumen('En taller')).toEqual(['En taller 1: P30'])
    expect(total('Por empezar')).toBe('44')
    await waitFor(() => expect(botonDe('P30')).toBeEnabled())
    expect(total('Por empezar')).toBe('44')
    expect(tarjetas('Por empezar')).toHaveLength(40)
  })

  it('al terminar de releer, el total de donde salió no brinca ni un instante', async () => {
    // Cae después de las 20 de «En taller»: el tablero ya no dice dónde quedó.
    for (let i = 0; i < 25; i++) piezas[`Q${i}`] = { en: 's2', promisedOn: '2027-01-15' }
    pintar()
    await abierto()
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))
    const numero = (name: string) => within(col(name)).getByRole('heading').nextElementSibling!
    const vistos: string[] = []
    const espia = new MutationObserver(cambios => vistos.push(...cambios.map(c => c.oldValue!)))
    for (const n of ['Por empezar', 'En taller'])
      espia.observe(numero(n), { characterData: true, characterDataOldValue: true, subtree: true })
    await moverA('P30', 'En taller')
    await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
    await reposo()
    expect([numero('Por empezar').textContent, numero('En taller').textContent]).toEqual(['44', '26'])
    expect(vistos).toEqual(['45', '25']) // cada uno cambió una vez
    espia.disconnect()
  })

  it('si una viene en el tablero y en «Cargar más», gana la del tablero', async () => {
    pintar()
    await abierto()
    piezas = { Nueva: { en: 's1' }, ...piezas } // P19 se recorre a la segunda página
    srv.getWorkOrderColumn.mockImplementation(async (...a: Parameters<typeof pagina>) => {
      const leida = await pagina(...a)
      return { ...leida, total: 45, cards: leida.cards.map(c => ({ ...c, customerName: 'De la segunda página' })) }
    })
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar').length).toBeGreaterThan(20))
    const de = (pieza: string) => screen.getByRole('link', { name: new RegExp(`${pieza}$`) }).closest('li')
    expect(de('P20')).toHaveTextContent('De la segunda página')
    expect(de('P19')).toHaveTextContent('Cliente de P19')
  })

  it('a medio releer no desaparece ninguna, llegue primero el tablero o lo de «Cargar más»', async () => {
    const { cliente } = pintar()
    await abierto()
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))

    // Al salir P05 la segunda página empieza en P21: si llega antes que el tablero, P20 no está en ninguno de los dos.
    let lenta = aplazada()
    srv.getWorkOrderBoard.mockImplementation(async () => (await lenta.promesa, tablero()))
    await moverA('P05', 'En taller')
    await waitFor(() => expect(srv.getWorkOrderColumn).toHaveBeenCalledTimes(2))
    await reposo()
    expect(tarjetas('Por empezar')).toHaveLength(39)
    expect(tarjetas('Por empezar')).toContain('P20')
    lenta.listo()
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))

    // Otra persona agrega una: P20 se recorre a la segunda página, que todavía no llega.
    srv.getWorkOrderBoard.mockImplementation(tablero)
    lenta = aplazada()
    srv.getWorkOrderColumn.mockImplementation(async (...a: Parameters<typeof pagina>) => (await lenta.promesa, pagina(...a)))
    piezas = { Nueva: { en: 's1' }, ...piezas }
    act(() => void cliente.invalidateQueries({ queryKey: workOrderKeys.all('v1') }))
    await reposo()
    expect(tarjetas('Por empezar')).toContain('P20')
    lenta.listo()
    await waitFor(() => expect(tarjetas('Por empezar')).toContain('Nueva'))
    expect(tarjetas('Por empezar')).toContain('P20')
  })

  it('si falla lo dice en su columna y se puede repetir', async () => {
    pintar()
    await abierto()
    srv.getWorkOrderColumn.mockRejectedValueOnce(SIN_RED)
    fireEvent.click(mas())
    const aviso = await within(col('Por empezar')).findByText('No se pudo cargar')
    expect(aviso).toBeInTheDocument()
    expect(tarjetas('Por empezar')).toHaveLength(20)
    fireEvent.click(within(col('Por empezar')).getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))
  })

  it('al volver de una ficha siguen las que ya se habían cargado, sin pedirlas otra vez ni ofrecer más', async () => {
    const { router } = pintar()
    await abierto()
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(45))
    await act(() => router.navigate('/venues/demo/work-orders/o-P01'))
    expect(screen.getByText('La ficha')).toBeInTheDocument()
    await act(() => router.navigate(-1))
    expect(tarjetas('Por empezar')).toHaveLength(45)
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument()
    expect(srv.getWorkOrderColumn).toHaveBeenCalledTimes(2)
  })

  it('al volver con «atrás», la tarjeta que se abrió tiene el foco: el tablero se desplaza hasta ella', async () => {
    const { router } = pintar()
    await abierto()
    const enlace = () => within(col('Por empezar')).getByRole('link', { name: /P07/ })
    fireEvent.click(enlace())
    expect(screen.getByText('La ficha')).toBeInTheDocument()
    await act(() => router.navigate(-1))
    expect(enlace()).toHaveFocus()
    fireEvent.click(enlace())
    await act(() => router.navigate('/encargos#tablero')) // por el menú: es una visita nueva
    expect(enlace()).not.toHaveFocus()
  })
})

describe('Tablero · al volver a la pestaña que ya estaba abierta', () => {
  const volver = () => {
    vi.setSystemTime(Date.now() + 31_000)
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
  }

  it('se vuelve a leer: lo que otra persona movió ya sale en su columna', async () => {
    pintar()
    await abierto()
    piezas.Mesa = { en: 'ready' }
    volver()
    await waitFor(() => expect(tarjetas('Listo')).toContain('Mesa'))
    expect(tarjetas('Por empezar')).toEqual(['Silla'])
  })

  it('con «Cargar más» ya tocado no desaparece ninguna, llegue primero el tablero o lo demás', async () => {
    piezas = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`P${String(i).padStart(2, '0')}`, { en: 's1' }]))
    pintar()
    await abierto()
    fireEvent.click(within(col('Por empezar')).getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(40))
    // Otra persona agrega una: P19 se recorre a la segunda página, que todavía no llega.
    const lenta = aplazada()
    srv.getWorkOrderColumn.mockImplementation(async (...a: Parameters<typeof pagina>) => (await lenta.promesa, pagina(...a)))
    piezas = { Nueva: { en: 's1' }, ...piezas }
    volver()
    await waitFor(() => expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2))
    await reposo()
    expect(tarjetas('Por empezar')).toContain('P19')
    lenta.listo()
    await waitFor(() => expect(tarjetas('Por empezar')).toContain('Nueva'))
    expect(tarjetas('Por empezar')).toContain('P19')
    expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2)
  })
})

describe('Tablero · con el SERVIDOR colgado', () => {
  it('al abrir: a los 30 s dice que no se pudo y deja reintentar', async () => {
    reloj()
    srv.getWorkOrderBoard.mockImplementation(colgado)
    pintar()
    await pasan(29_000)
    expect(screen.getByRole('status', { name: 'Cargando…' })).toBeInTheDocument()
    await pasan(1_500)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar')
    srv.getWorkOrderBoard.mockImplementation(tablero)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await pasan(100)
    expect(col('Listo')).toBeInTheDocument()
  })

  it('al releer: dice que se está actualizando, y a los 30 s que no se pudo; lo que se veía se queda', async () => {
    const { cliente } = pintar()
    await abierto()
    reloj()
    srv.getWorkOrderBoard.mockImplementation(colgado)
    act(() => void cliente.invalidateQueries({ queryKey: workOrderKeys.all('v1') }))
    await pasan(1_500)
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await pasan(29_500)
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos actualizar')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(tarjetas('Por empezar')).toEqual(['Mesa', 'Silla'])
  })

  it('también lo dice al releer solo porque ya pasó un rato, y sin nada en el tablero', async () => {
    piezas = {}
    const { router } = pintar(undefined, { hasLive: true })
    await screen.findByText('No tienes encargos en curso')
    await act(() => router.navigate('/venues/demo/work-orders/o-x'))
    reloj()
    vi.setSystemTime(Date.now() + 60_000)
    srv.getWorkOrderBoard.mockImplementation(colgado)
    await act(() => router.navigate(-1))
    await pasan(1_500)
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    expect(screen.getByText('No tienes encargos en curso')).toBeInTheDocument()
  })

  it('una sola columna: el tablero la espera, dice que se está actualizando y a los 30 s esa columna dice que no se pudo', async () => {
    piezas = { ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`P${i}`, { en: 's1' }])), Banco: { en: 's2' } }
    const { cliente } = pintar()
    await abierto()
    fireEvent.click(within(col('Por empezar')).getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(25))
    reloj()
    srv.getWorkOrderColumn.mockImplementation(colgado)
    piezas.Banco = { en: 'ready' } // otra persona la terminó
    act(() => void cliente.invalidateQueries({ queryKey: workOrderKeys.all('v1') }))
    await pasan(1_500)
    expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2)
    expect(tarjetas('En taller')).toEqual(['Banco'])
    const aviso = screen.getByText('Actualizando…')
    // Ya va en camino y se rinde sola: no ofrece cortarla.
    expect(within(aviso.closest('[role=status]') as HTMLElement).queryByRole('button')).not.toBeInTheDocument()
    await pasan(29_500)
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
    expect(tarjetas('Listo')).toEqual(['Banco'])
    expect(within(col('Por empezar')).getByRole('alert')).toHaveTextContent('No se pudo cargar')
    expect(within(col('Por empezar')).getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})

describe('Tablero · en el teléfono', () => {
  const selector = () => screen.getByRole('combobox', { name: 'Etapa' })

  it('un selector con cada columna y su total; la elegida se queda en la dirección', async () => {
    const { router } = pintar()
    await abierto()
    expect(selector()).toHaveTextContent('Cotizado1')
    fireEvent.keyDown(selector(), { key: 'Enter' })
    expect((await screen.findAllByRole('option')).map(o => o.textContent)).toEqual(['Cotizado1', 'Por empezar2', 'En taller1', 'Listo1'])
    fireEvent.click(screen.getByRole('option', { name: /Por empezar/ }))
    await waitFor(() => expect(selector()).toHaveTextContent('Por empezar2'))
    expect(router.state.location.search + router.state.location.hash).toBe('?column=s1#tablero')
    await moverA('Mesa', 'En taller')
    expect(selector()).toHaveTextContent('Por empezar1')
  })

  it('una columna que no existe en la dirección abre la primera', async () => {
    pintar('/encargos?column=vieja#tablero')
    await abierto()
    expect(selector()).toHaveTextContent('Cotizado1')
  })
})

describe('Tablero · vacío y con error', () => {
  it('ni un encargo: lo dice y ofrece crear', async () => {
    piezas = {}
    const onCrear = vi.fn()
    pintar(undefined, { hasLive: false, onCrear })
    expect(await screen.findByText('Aún no tienes encargos')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo encargo' }))
    expect(onCrear).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('ya hubo, pero ninguno en curso: no dice que nunca ha tenido', async () => {
    piezas = {}
    srv.listWorkOrders.mockResolvedValue({ items: [], total: 8, page: 1, pageSize: 20, counts: { today: 0, tomorrow: 0, overdue: 0 } })
    pintar(undefined, { hasLive: false, onCrear: vi.fn() })
    expect(await screen.findByText('No tienes encargos en curso')).toBeInTheDocument()
    expect(srv.listWorkOrders.mock.calls[0][1]).toMatchObject({ view: 'all' })
  })

  it('no cargó: «No se pudo cargar» y «Reintentar»', async () => {
    srv.getWorkOrderBoard.mockRejectedValue(SIN_RED)
    pintar()
    expect(await screen.findByText('No se pudo cargar')).toBeInTheDocument()
    expect(screen.queryByText(/Aún no tienes|en curso/)).not.toBeInTheDocument()
    srv.getWorkOrderBoard.mockImplementation(tablero)
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await abierto()
  })

  it('con el tablero a la vista, si no se puede actualizar se queda y lo dice', async () => {
    const { cliente } = pintar()
    await abierto()
    srv.getWorkOrderBoard.mockRejectedValue(SIN_RED)
    await act(() => cliente.invalidateQueries({ queryKey: workOrderKeys.board('v1') }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar')
    expect(tarjetas('Por empezar')).toEqual(['Mesa', 'Silla'])
  })
})
