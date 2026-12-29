// El tablero: lo que la persona ve y lo que se le pide al SERVIDOR. Un SERVIDOR chico guarda en qué columna va cada pieza, pagina y mueve como el de
// verdad. Textos reales de es/.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import { workOrderKeys } from '@/hooks/use-work-orders'
import type { AjustesVista, ColumnaDelTablero, TarjetaDelTablero } from '@/types/workOrder'

const srv = vi.hoisted(() => ({
  getWorkOrderBoard: vi.fn(),
  getWorkOrderColumn: vi.fn(),
  moveWorkOrderItem: vi.fn(),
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

const CARGA = 20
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
      ...p,
    }))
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
})
const pagina = async (_v: string, key: string, { page, pageSize }: { page: number; pageSize: number }) => ({
  cards: tarjetasDe(key).slice((page - 1) * pageSize, page * pageSize),
  total: tarjetasDe(key).length,
  page,
  pageSize,
})
const mover = async (_v: string, id: string, itemId: string, to: string) => {
  piezas = { ...piezas, [itemId]: { ...piezas[itemId], en: to } }
  return { id, version: 7 }
}
const rechazo = (status: number, code: string | undefined, message: string) => ({ response: { status, data: { code, message } } })
const SIN_RED = new Error('Network Error')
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
    .map(li => within(li).getByRole('link').textContent!.replace('E-0142', ''))
/** El total que se lee en el encabezado de la columna. */
const total = (name: string) => within(col(name)).getByRole('heading').parentElement!.textContent!.replace(name, '')
const resumen = (...nombres: string[]) => nombres.map(n => `${n} ${total(n)}: ${tarjetas(n).join(', ')}`)
const botonDe = (pieza: string) => screen.getByRole('button', { name: `Mover a: ${pieza}` })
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
  etapas = [
    { id: 's1', name: 'Por empezar' },
    { id: 's2', name: 'En taller' },
  ]
  archivadas = {}
  piezas = { Cotizada: { en: 'quoted', pieces: 3 }, Mesa: { en: 's1' }, Silla: { en: 's1' }, Banco: { en: 's2' }, Lámpara: { en: 'ready' } }
  srv.getWorkOrderBoard.mockImplementation(tablero)
  srv.getWorkOrderColumn.mockImplementation(pagina)
  srv.moveWorkOrderItem.mockImplementation(mover)
  srv.listWorkOrders.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, counts: { today: 0, tomorrow: 0, overdue: 0 } })
})
afterEach(() => vi.useRealTimers())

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
      Mesa: { en: 's1', promisedOn: '2027-01-08', promisedTime: '17:30', pieces: 3, changePending: true },
      Lámpara: { en: 'ready', promisedOn: '2027-01-08' },
      Cotizada: { en: 'quoted', promisedOn: '2027-01-08', pieces: 3 },
    }
    const { router } = pintar()
    await abierto()
    const mesa = within(col('Por empezar')).getByRole('listitem')
    expect(mesa).toHaveTextContent(/E-0142Mesa.*Cliente de Mesa.*Con 2 más en el encargo.*Con un cambio pendiente.*8 ene, 5:30.*Atrasado/)
    // Lo que ya está listo o todavía no se aprueba no va tarde.
    expect(within(col('Listo')).getByRole('listitem')).not.toHaveTextContent('Atrasado')
    expect(within(col('Cotizado')).getByRole('listitem')).toHaveTextContent(/Cotizada y 2 más/)
    expect(within(col('Cotizado')).getByRole('listitem')).not.toHaveTextContent('Atrasado')
    fireEvent.click(within(mesa).getByRole('link'))
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders/o-Mesa')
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

  it('lo cotizado no se mueve, y sin permiso no se mueve nada', async () => {
    const { cliente } = pintar()
    await abierto()
    expect(within(col('Cotizado')).queryByRole('button', { name: /Mover a/ })).not.toBeInTheDocument()
    expect(botonDe('Mesa')).toBeInTheDocument()
    cliente.clear()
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
      A: { en: 's2', promisedOn: '2027-01-15' },
      B: { en: 's2', promisedOn: '2027-01-25' },
      C: { en: 's2', promisedOn: null },
    }
    srv.moveWorkOrderItem.mockReturnValue(new Promise(() => undefined))
    pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    expect(tarjetas('En taller')).toEqual(['A', 'Mesa', 'B', 'C'])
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

  it('sin respuesta no dice que falló: vuelve a leer y, si sí se movió, sigue como si nada', async () => {
    srv.moveWorkOrderItem.mockImplementation(async (...a: Parameters<typeof mover>) => {
      await mover(...a)
      throw SIN_RED
    })
    pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: '«Mesa» pasó a «En taller»' }]]))
    await waitFor(() => expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 1: Silla', 'En taller 2: Mesa, Banco']))
  })

  it('sin respuesta y no se ve movida: dice que no se sabe, nunca que falló', async () => {
    srv.getWorkOrderBoard.mockImplementation(async () => (await new Promise(listo => setTimeout(listo, 5)), tablero()))
    srv.moveWorkOrderItem.mockRejectedValue(SIN_RED)
    pintar()
    await abierto()
    await moverA('Mesa', 'En taller')
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0]).toMatchObject({
      title: 'No sabemos si se movió «Mesa»',
      description: 'Revisa en el tablero en qué etapa quedó antes de repetirlo.',
    })
    expect(resumen('Por empezar', 'En taller')).toEqual(['Por empezar 2: Mesa, Silla', 'En taller 1: Banco'])
    expect(srv.getWorkOrderBoard).toHaveBeenCalledTimes(2)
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
    expect(srv.getWorkOrderColumn.mock.calls[0]).toEqual(['v1', 's1', { page: 2, pageSize: 20 }])
    const vistas = tarjetas('Por empezar')
    expect(new Set(vistas).size).toBe(vistas.length)
    // El total que llegó ya no es el del tablero: se vuelve a leer y los dos dicen lo mismo.
    await waitFor(() => expect(total('Por empezar')).toBe('46'))
    fireEvent.click(mas())
    await waitFor(() => expect(tarjetas('Por empezar')).toHaveLength(46))
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument()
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
    srv.getWorkOrderColumn.mockRejectedValueOnce(SIN_RED).mockRejectedValueOnce(SIN_RED)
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
