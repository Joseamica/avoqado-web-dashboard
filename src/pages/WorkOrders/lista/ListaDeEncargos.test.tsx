// La lista: lo que la persona ve y lo que se le pide al SERVIDOR. Se fingen la sesión, los permisos y el servicio, con un SERVIDOR chico que filtra,
// cuenta y pagina como el de verdad. Textos reales de es/.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import { workOrderKeys } from '@/hooks/use-work-orders'
import type { AjustesVista, ListaVista, RenglonDeLista } from '@/types/workOrder'

const srv = vi.hoisted(() => ({ listWorkOrders: vi.fn() }))
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), ...srv }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))

import { ListaDeEncargos } from './ListaDeEncargos'

const AJUSTES = {
  enabled: true,
  hasLive: true,
  itemNoun: 'mueble',
  stages: [
    { id: 's1', name: 'Por empezar', position: 0, pieces: 1 },
    { id: 's2', name: 'En taller', position: 1, pieces: 0 },
  ],
} as AjustesVista

const encargo = (n: number, mas: Partial<RenglonDeLista> = {}): RenglonDeLista => ({
  id: `e${n}`,
  folio: `E-${String(n).padStart(4, '0')}`,
  status: 'ACCEPTED',
  customerName: `Cliente ${n}`,
  title: `Mesa ${n}`,
  pieces: 1,
  ready: 0,
  promisedOn: '2027-02-14',
  promisedTime: null,
  total: 1000 + n,
  changePending: false,
  when: null,
  createdAt: '2027-01-07T18:00:00.000Z',
  ...mas,
})

type Peticion = { view: string; stageId?: string; q?: string; page: number; pageSize: number }
let encargos: RenglonDeLista[]
let cuentas: ListaVista['counts']
const contestar = async (_v: string, { view, q, page, pageSize }: Peticion): Promise<ListaVista> => {
  const hallados = encargos.filter(
    e =>
      (view === 'all' ||
        (view === 'active' ? ['QUOTED', 'ACCEPTED'].includes(e.status) : view === 'cancelled' && e.status === 'CANCELLED')) &&
      (!q || `${e.customerName} ${e.title} ${e.folio}`.toLowerCase().includes(q.toLowerCase())),
  )
  return { items: hallados.slice((page - 1) * pageSize, page * pageSize), total: hallados.length, page, pageSize, counts: cuentas }
}
const pedidas = () => srv.listWorkOrders.mock.calls.map(([, p]) => p as Peticion)
const ultimaPedida = () => pedidas().pop()
/** No contestó en su plazo: así llega de axios, y `leerConPlazoTotal` no lo repite. */
const SIN_RED = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })
/** El SERVIDOR colgado: recibe la petición y nunca contesta. Sólo termina si quien pregunta le puso plazo. */
const colgado = (_v: string, _p: Peticion, config?: { timeout?: number }) =>
  new Promise<never>((_, no) => {
    if (config?.timeout) setTimeout(() => no(SIN_RED), config.timeout)
  })
/** El reloj se detiene y sólo lo mueve `pasan`, a pasos: React no pinta hasta que cada uno termina. */
const reloj = () => vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: Date.now() })
async function pasan(ms: number) {
  for (let i = 0; i < ms; i += 250) await act(() => vi.advanceTimersByTimeAsync(250))
}
function aplazada<T>() {
  let listo!: (v: T) => void
  let fallar!: (e: unknown) => void
  const promesa = new Promise<T>((si, no) => ((listo = si), (fallar = no)))
  return { promesa, listo, fallar }
}

function pintar(ruta = '/encargos', mas: { ajustes?: Partial<AjustesVista>; onCrear?: () => void } = {}) {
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
      { path: '/encargos', element: <ListaDeEncargos venueId="v1" ajustes={{ ...AJUSTES, ...mas.ajustes }} onCrear={mas.onCrear} /> },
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
  return { router, cliente, direccion: () => router.state.location.search + router.state.location.hash }
}
const boton = (name: string | RegExp) => screen.getByRole('button', { name })
const renglones = () => screen.getAllByRole('listitem').map(li => within(li).getByRole('link').textContent)
const buscador = () => screen.getByRole('textbox', { name: 'Cliente, mueble, folio o teléfono' })
const escribir = (texto: string) => fireEvent.change(buscador(), { target: { value: texto } })
const buscarDesdeCero = (texto: string) => {
  fireEvent.click(boton('Buscar'))
  escribir(texto)
}
const reposo = (ms = 20) => act(() => new Promise<void>(listo => setTimeout(listo, ms)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T18:00:00Z') })
  encargos = [encargo(3), encargo(2), encargo(1)]
  cuentas = { today: 2, tomorrow: 0, overdue: 5 }
  srv.listWorkOrders.mockImplementation(contestar)
})
afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
})

describe('Lista · lo que se lee', () => {
  it('cada renglón: folio, cliente, lo que es, entrega, estado y total; y abre su ficha', async () => {
    encargos = [
      encargo(9, { promisedOn: '2027-01-08', promisedTime: '17:30', pieces: 2, ready: 1, when: 'late' }),
      encargo(8, { promisedOn: '2027-01-10', pieces: 3, ready: 1, when: 'today' }),
      encargo(7, { pieces: 2, ready: 2, changePending: true }),
      encargo(6, { status: 'QUOTED', promisedOn: null }),
      encargo(5, { promisedOn: '2027-01-10', pieces: 2, ready: 2, when: 'today' }),
    ]
    const { router } = pintar()
    const [tarde, hoy, conCambio, cotizado, listo] = await screen.findAllByRole('listitem')
    expect(tarde).toHaveTextContent(/E-0009.*Cliente 9.*Mesa 9 y 1 más.*8 ene, 5:30.*Atrasado.*Aprobado.*1 de 2 en «Listo»/)
    expect(tarde).toHaveTextContent('$1,009.00')
    expect(hoy).toHaveTextContent(/Mesa 8 y 2 más.*10 ene.*Hoy.*Aprobado.*1 de 3 en «Listo»/)
    expect(conCambio).toHaveTextContent(/Aprobado, con un cambio pendiente/) // la misma palabra que en su ficha
    expect(listo).toHaveTextContent(/10 ene.*Hoy.*Listo/) // se entrega hoy, aunque ya esté listo
    expect(cotizado).toHaveTextContent(/sin fecha.*Cotizado/)
    // Sola en su celda empieza con mayúscula; en el celular va después de «Entrega: ».
    expect(within(cotizado).getByText('sin fecha')).toHaveClass('inline-block', 'md:first-letter:uppercase')
    fireEvent.click(within(tarde).getByRole('link', { name: 'E-0009' }))
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders/e9')
  })

  it('«Hoy» y «Atrasado» los dice el SERVIDOR: el reloj de esta computadora no cuenta', async () => {
    encargos = [
      encargo(3, { promisedOn: '2027-03-01', when: 'late' }),
      encargo(2, { promisedOn: '2027-01-02' }),
      encargo(1, { promisedOn: '2027-01-10' }),
    ]
    pintar()
    const [tarde, pasado, deHoy] = await screen.findAllByRole('listitem')
    expect(tarde).toHaveTextContent('Atrasado')
    expect(pasado).not.toHaveTextContent(/Atrasado|Hoy/)
    expect(deHoy).not.toHaveTextContent(/Atrasado|Hoy/)
  })

  it('«Hoy», «Mañana» y «Atrasados» enseñan lo que contó el SERVIDOR, aunque la lista esté filtrada', async () => {
    pintar('/encargos?q=mesa%202')
    expect(await screen.findByRole('listitem')).toHaveTextContent('Mesa 2')
    expect(boton('Hoy 2')).toBeInTheDocument()
    expect(boton('Mañana 0')).toBeInTheDocument()
    expect(boton('Atrasados 5')).toBeInTheDocument()
  })
})

describe('Lista · filtros', () => {
  it('abre en «Activos» y dice cuál está puesta; al tocar otra pide la página 1 de ésa y la deja en la dirección', async () => {
    encargos = Array.from({ length: 45 }, (_, i) => encargo(45 - i))
    const { direccion } = pintar('/encargos#lista')
    await screen.findByText('Mostrando 20 de 45')
    expect(boton('Activos')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(boton('Cargar más'))
    await screen.findByText('Mostrando 40 de 45')
    srv.listWorkOrders.mockClear()
    fireEvent.click(boton('Todos'))
    await screen.findByText('Mostrando 20 de 45')
    expect(pedidas()).toEqual([{ view: 'all', page: 1, pageSize: 20 }])
    expect(boton('Todos')).toHaveAttribute('aria-pressed', 'true')
    expect(boton('Activos')).toHaveAttribute('aria-pressed', 'false')
    expect(direccion()).toBe('?view=all#lista')
  })

  it('por etapa: se elige de las que se usan, y se quita', async () => {
    const { direccion } = pintar()
    await screen.findAllByRole('listitem')
    fireEvent.click(boton('Etapa'))
    fireEvent.click(await screen.findByRole('button', { name: 'En taller' }))
    await waitFor(() => expect(ultimaPedida()).toEqual({ view: 'active', stageId: 's2', page: 1, pageSize: 20 }))
    expect(direccion()).toBe('?stage=s2')
    fireEvent.click(await screen.findByRole('button', { name: /Clear Etapa/ }))
    expect(direccion()).toBe('')
  })

  it('una dirección con valores que no existen abre lo de siempre', async () => {
    pintar('/encargos?view=nada&stage=vieja')
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    expect(pedidas()).toEqual([{ view: 'active', page: 1, pageSize: 20 }])
  })

  it('escribir no pierde el foco, no pide letra por letra y siempre manda la página 1', async () => {
    const { direccion } = pintar('/encargos#lista')
    await screen.findAllByRole('listitem')
    srv.listWorkOrders.mockClear()
    buscarDesdeCero('m')
    const campo = buscador()
    expect(campo).toHaveFocus()
    for (const texto of ['me', 'mes', 'mesa', 'mesa ', 'mesa 2']) {
      await reposo(40)
      escribir(texto)
    }
    await waitFor(() => expect(renglones()).toEqual(['E-0002']))
    expect(pedidas()).toEqual([{ view: 'active', q: 'mesa 2', page: 1, pageSize: 20 }])
    expect(direccion()).toBe('?q=mesa+2#lista')
    escribir('zzz')
    expect(await screen.findByText('No encontramos encargos con «zzz»')).toBeInTheDocument()
    expect(buscador()).toBe(campo)
    expect(campo).toHaveFocus()
    expect(campo).toHaveValue('zzz')
  })

  it('una pausa a media frase no se come el espacio que se acaba de escribir', async () => {
    pintar()
    await screen.findAllByRole('listitem')
    buscarDesdeCero('mesa ')
    await waitFor(() => expect(ultimaPedida()?.q).toBe('mesa'))
    await reposo()
    expect(buscador()).toHaveValue('mesa ')
  })

  it('gana lo último que se escribió aunque lo anterior conteste después', async () => {
    pintar()
    await screen.findAllByRole('listitem')
    const lenta = aplazada<void>()
    srv.listWorkOrders.mockImplementation(async (v, p: Peticion) => {
      if (p.q === 'mesa 1') await lenta.promesa
      return contestar(v, p)
    })
    buscarDesdeCero('mesa 1')
    await waitFor(() => expect(ultimaPedida()?.q).toBe('mesa 1'))
    escribir('mesa 3')
    await waitFor(() => expect(renglones()).toEqual(['E-0003']))
    lenta.listo()
    await reposo()
    expect(renglones()).toEqual(['E-0003'])
    expect(buscador()).toHaveValue('mesa 3')
  })

  it('si alguien toca una vista antes de que salga lo que escribió, no se pierde ni una ni otra', async () => {
    const { direccion } = pintar()
    await screen.findAllByRole('listitem')
    buscarDesdeCero('mesa')
    fireEvent.click(boton('Todos'))
    await waitFor(() => expect(direccion()).toBe('?view=all&q=mesa'))
  })

  it('mientras llega la búsqueda nueva se queda lo anterior, sin decir que no hay nada', async () => {
    pintar('/encargos?q=mesa')
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
    const lenta = aplazada<void>()
    srv.listWorkOrders.mockImplementation(async (v, p) => (await lenta.promesa, contestar(v, p)))
    escribir('zzz')
    expect(await screen.findByText('Actualizando…', undefined, { timeout: 3_000 })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByText(/Mostrando|No encontramos/)).not.toBeInTheDocument()
    lenta.listo()
    expect(await screen.findByText('No encontramos encargos con «zzz»')).toBeInTheDocument()
  })

  it('con la búsqueda en la dirección, el buscador abre con ella y sin quitarle el foco a nadie; borrarla la quita', async () => {
    const { direccion } = pintar('/encargos?q=mesa%203#lista')
    expect(await screen.findByRole('listitem')).toHaveTextContent('Mesa 3')
    expect(buscador()).toHaveValue('mesa 3')
    expect(buscador()).not.toHaveFocus()
    fireEvent.click(boton('Quitar búsqueda'))
    await waitFor(() => expect(renglones()).toHaveLength(3))
    expect(direccion()).toBe('#lista')
    expect(boton('Buscar')).toHaveFocus()
  })

  it('si la dirección cambia por fuera (el menú abre «Encargos» otra vez), el buscador la sigue', async () => {
    const { router } = pintar('/encargos?q=mesa%203')
    expect(await screen.findByRole('listitem')).toHaveTextContent('Mesa 3')
    await act(() => router.navigate('/encargos'))
    await waitFor(() => expect(renglones()).toHaveLength(3))
    fireEvent.click(boton('Buscar'))
    expect(buscador()).toHaveValue('')
  })

  it('una letra también busca, y una búsqueda larguísima se manda cortada en vez de fallar', async () => {
    pintar(`/encargos?q=${'m'.repeat(500)}`)
    await waitFor(() => expect(pedidas()[0].q).toHaveLength(100))
    escribir('m')
    await waitFor(() => expect(ultimaPedida()?.q).toBe('m'))
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
  })
})

describe('Lista · páginas', () => {
  it('«Cargar más» trae la que sigue y no repite lo que se recorrió', async () => {
    encargos = Array.from({ length: 45 }, (_, i) => encargo(45 - i))
    pintar()
    await screen.findByText('Mostrando 20 de 45')
    encargos = [encargo(46), ...encargos] // alguien creó uno: el último de la página 1 se recorre a la 2
    fireEvent.click(boton('Cargar más'))
    await screen.findByText('Mostrando 39 de 46')
    expect(new Set(renglones()).size).toBe(39)
    fireEvent.click(boton('Cargar más'))
    await screen.findByText('Mostrando 45 de 46')
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument()
    fireEvent.click(boton('Actualizar'))
    await screen.findByText('Mostrando 46 de 46')
    expect(renglones()[0]).toBe('E-0046')
    expect(screen.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument()
  })

  it('dos toques a «Cargar más» piden la página una vez', async () => {
    encargos = Array.from({ length: 45 }, (_, i) => encargo(45 - i))
    pintar()
    const mas = await screen.findByRole('button', { name: 'Cargar más' })
    fireEvent.click(mas)
    fireEvent.click(mas)
    await screen.findByText('Mostrando 40 de 45')
    expect(pedidas().filter(p => p.page === 2)).toHaveLength(1)
  })

  it('si «Cargar más» falla, lo que ya se veía se queda y se puede repetir', async () => {
    encargos = Array.from({ length: 25 }, (_, i) => encargo(25 - i))
    pintar()
    const mas = await screen.findByRole('button', { name: 'Cargar más' })
    srv.listWorkOrders.mockRejectedValueOnce(SIN_RED)
    fireEvent.click(mas)
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar esta información')
    expect(screen.getAllByRole('listitem')).toHaveLength(20)
    fireEvent.click(boton('Reintentar'))
    await screen.findByText('Mostrando 25 de 25')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('Lista · al volver a la pestaña que ya estaba abierta', () => {
  const volver = async (despuesDe: number) => {
    vi.setSystemTime(Date.now() + despuesDe)
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    await reposo()
  }

  it('se vuelve a leer: el que pagó en la caja deja de estar en «Por cobrar»', async () => {
    encargos = [encargo(1, { remaining: 500 })]
    srv.listWorkOrders.mockImplementation(async (v: string, p: Peticion) => contestar(v, { ...p, view: 'all' }))
    pintar('/encargos?view=owed')
    await screen.findByText('E-0001')
    encargos = []
    await volver(31_000)
    expect(screen.queryByText('E-0001')).toBeNull()
    expect(srv.listWorkOrders).toHaveBeenCalledTimes(2)
  })

  it('no se pierde la búsqueda a medio escribir ni lo que ya se había cargado', async () => {
    encargos = Array.from({ length: 30 }, (_, i) => encargo(30 - i))
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(renglones()).toHaveLength(30))
    buscarDesdeCero('mes')
    vi.setSystemTime(Date.now() + 31_000)
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    expect(buscador()).toHaveValue('mes')
    expect(renglones()).toHaveLength(30)
    await waitFor(() => expect(ultimaPedida()).toMatchObject({ q: 'mes', page: 1 }))
    expect(buscador()).toHaveValue('mes')
  })

  it('ir y venir en menos de 30 s no la vuelve a pedir', async () => {
    pintar()
    await screen.findAllByRole('listitem')
    await volver(10_000)
    await volver(10_000)
    expect(srv.listWorkOrders).toHaveBeenCalledTimes(1)
  })
})

describe('Lista · con el SERVIDOR colgado', () => {
  it('al abrir: a los 30 s dice que no se pudo y deja reintentar', async () => {
    reloj()
    srv.listWorkOrders.mockImplementation(colgado)
    pintar()
    await pasan(29_000)
    expect(screen.getByRole('status', { name: 'Cargando…' })).toBeInTheDocument()
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
    await pasan(1_500)
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo cargar')
    srv.listWorkOrders.mockImplementation(contestar)
    fireEvent.click(boton('Reintentar'))
    await pasan(100)
    expect(renglones()).toHaveLength(3)
  })

  it('al releer: dice que se está actualizando, y a los 30 s que no se pudo; lo que se veía se queda', async () => {
    const { cliente } = pintar()
    await screen.findAllByRole('listitem')
    reloj()
    srv.listWorkOrders.mockImplementation(colgado)
    act(() => void cliente.invalidateQueries({ queryKey: workOrderKeys.all('v1') }))
    await pasan(1_500)
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    await pasan(29_500)
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos actualizar')
    expect(renglones()).toHaveLength(3)
  })

  it('al volver un rato después, también dice que se está actualizando', async () => {
    const { router } = pintar()
    await screen.findAllByRole('listitem')
    await act(() => router.navigate('/venues/demo/work-orders/e1'))
    reloj()
    vi.setSystemTime(Date.now() + 60_000)
    srv.listWorkOrders.mockImplementation(colgado)
    await act(() => router.navigate(-1))
    await pasan(1_500)
    expect(renglones()).toHaveLength(3)
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
  })

  it('de un filtro sin nada a otro: sólo dice que está cargando', async () => {
    encargos = [encargo(1)]
    pintar('/encargos?view=cancelled')
    await screen.findByText('No hay encargos en «Cancelados»')
    srv.listWorkOrders.mockImplementation(colgado)
    reloj()
    fireEvent.click(boton('Activos'))
    await pasan(1_500)
    expect(screen.getByRole('status', { name: 'Cargando…' })).toBeInTheDocument()
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
  })

  it('«Cargar más»: lo dice su botón y no «Actualizando…»; a los 30 s, que no se pudo', async () => {
    encargos = Array.from({ length: 25 }, (_, i) => encargo(25 - i))
    pintar()
    const mas = await screen.findByRole('button', { name: 'Cargar más' })
    reloj()
    srv.listWorkOrders.mockImplementation(colgado)
    fireEvent.click(mas)
    await pasan(1_500)
    expect(boton('Cargando…')).toBeDisabled()
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
    await pasan(29_500)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(boton('Reintentar')).toBeInTheDocument()
    expect(renglones()).toHaveLength(20)
  })
})

describe('Lista · vacía, sin resultados y con error', () => {
  it('ni uno en el negocio: «Aún no tienes encargos» y «Nuevo encargo»', async () => {
    encargos = []
    const onCrear = vi.fn()
    pintar('/encargos', { ajustes: { hasLive: false }, onCrear })
    expect(await screen.findByText('Aún no tienes encargos')).toBeInTheDocument()
    fireEvent.click(boton('Nuevo encargo'))
    expect(onCrear).toHaveBeenCalledTimes(1)
  })

  it('sin poder crear no lo ofrece', async () => {
    encargos = []
    pintar('/encargos', { ajustes: { hasLive: false } })
    expect(await screen.findByText('Aún no tienes encargos')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo encargo' })).not.toBeInTheDocument()
  })

  it('ninguno activo, pero sí hubo: no dice que nunca ha tenido', async () => {
    encargos = [encargo(1, { status: 'CANCELLED' })]
    pintar('/encargos', { ajustes: { hasLive: false }, onCrear: vi.fn() })
    expect(await screen.findByText('No hay encargos en «Activos»')).toBeInTheDocument()
    expect(screen.queryByText('Aún no tienes encargos')).not.toBeInTheDocument()
    fireEvent.click(boton('Ver todos'))
    expect(await screen.findByRole('listitem')).toHaveTextContent('Cancelado')
  })

  it('si se va el internet justo al preguntar si ha tenido alguno, no se queda cargando', async () => {
    srv.listWorkOrders.mockImplementationOnce(async (v, p) => {
      onlineManager.setOnline(false)
      return { ...(await contestar(v, p)), items: [], total: 0 }
    })
    pintar('/encargos', { ajustes: { hasLive: false }, onCrear: vi.fn() })
    expect(await screen.findByText('No hay encargos en «Activos»')).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Cargando…' })).not.toBeInTheDocument()
    expect(screen.queryByText('Aún no tienes encargos')).not.toBeInTheDocument()
  })

  it('un filtro sin nada dice cuál', async () => {
    pintar('/encargos?view=today&stage=s2')
    expect(await screen.findByText('No hay encargos en «Hoy · En taller»')).toBeInTheDocument()
    expect(pedidas()).toHaveLength(1) // ya se sabe que tiene encargos vivos: no se pregunta otra vez
  })

  it('una búsqueda sin nada lo dice con sus palabras y ofrece buscar en todos', async () => {
    encargos = [encargo(1, { status: 'CANCELLED', title: 'Anillo' })]
    const { direccion } = pintar('/encargos?q=anillo')
    expect(await screen.findByText('No encontramos encargos con «anillo»')).toBeInTheDocument()
    fireEvent.click(boton('Buscar en todos'))
    expect(await screen.findByRole('listitem')).toHaveTextContent('Anillo')
    expect(direccion()).toBe('?q=anillo&view=all')
  })

  it('si ya se buscó en todos, la salida es quitar la búsqueda', async () => {
    const { direccion } = pintar('/encargos?q=zzz&view=all')
    expect(await screen.findByText('No encontramos encargos con «zzz»')).toBeInTheDocument()
    fireEvent.click(boton('Ver todos'))
    await waitFor(() => expect(renglones()).toHaveLength(3))
    expect(direccion()).toBe('?view=all')
  })

  it('no cargó: «No se pudo cargar» y «Reintentar», nunca «no tienes»', async () => {
    srv.listWorkOrders.mockRejectedValue(SIN_RED)
    pintar()
    expect(await screen.findByText('No se pudo cargar')).toBeInTheDocument()
    expect(screen.queryByText(/Aún no tienes|No hay encargos/)).not.toBeInTheDocument()
    srv.listWorkOrders.mockImplementation(contestar)
    fireEvent.click(boton('Reintentar'))
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
  })

  it('si falla otro filtro no se queda lo del anterior, y se puede cambiar', async () => {
    pintar()
    await screen.findAllByRole('listitem')
    srv.listWorkOrders.mockRejectedValueOnce(SIN_RED)
    fireEvent.click(boton('Cancelados'))
    expect(await screen.findByText('No se pudo cargar')).toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    fireEvent.click(boton('Activos'))
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
  })

  it('sin internet, otro filtro no enseña lo del anterior; al volver la red carga solo', async () => {
    pintar()
    await screen.findAllByRole('listitem')
    act(() => onlineManager.setOnline(false))
    fireEvent.click(boton('Todos'))
    expect(await screen.findByText('No se pudo cargar')).toBeInTheDocument()
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    act(() => onlineManager.setOnline(true))
    expect(await screen.findAllByRole('listitem')).toHaveLength(3)
  })

  it('con datos a la vista, si no se pueden actualizar se quedan y lo dice', async () => {
    const { cliente } = pintar()
    await screen.findAllByRole('listitem')
    srv.listWorkOrders.mockRejectedValue(SIN_RED)
    await act(() => cliente.invalidateQueries({ queryKey: workOrderKeys.all('v1') }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar esta información')
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it('sin permiso no ofrece reintentar', async () => {
    srv.listWorkOrders.mockRejectedValue({ response: { status: 403, data: { message: 'x' } } })
    pintar()
    expect(await screen.findByText('No tienes permiso para ver esta información.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
  })
})

describe('Lista · «Por cobrar»', () => {
  const debe = (n: number, remaining: number, dueOn: string | null, mas: Partial<RenglonDeLista> = {}) =>
    encargo(n, { status: 'DELIVERED', ready: 1, remaining, dueOn, ...mas })
  /** El SERVIDOR: los que deben, por vencimiento, y cuánto suman TODOS: hay más páginas, y lo que se ve suma otra cosa. `total` los cuenta. */
  const debiendo = async (_v: string, p: Peticion): Promise<ListaVista> => {
    const r = await contestar(_v, { ...p, view: 'all' })
    return p.view === 'owed' ? { ...r, owedTotal: p.q ? 3000 : 42500 } : contestar(_v, p)
  }
  beforeEach(() => {
    cuentas = { today: 2, tomorrow: 0, overdue: 5, owed: 3 }
    encargos = [debe(3, 3000, '2027-01-12'), debe(2, 9000, '2027-01-09'), debe(1, 500, '2027-01-10')]
    srv.listWorkOrders.mockImplementation(debiendo)
  })
  const teDeben = () => screen.queryByText(/^Te deben/)

  it('va antes que «Cotizados», con cuántos deben en la sucursal', async () => {
    pintar('/encargos?q=mesa%202')
    await screen.findByText('No encontramos encargos con «mesa 2»')
    const vistas = within(screen.getByRole('group', { name: 'Ver' })).getAllByRole('button')
    expect(vistas.map(b => b.textContent)).toEqual([
      'Activos',
      'Hoy 2',
      'Mañana 0',
      'Atrasados 5',
      'Por cobrar 3',
      'Cotizados',
      'Cancelados',
      'Todos',
    ])
  })

  it('un SERVIDOR que todavía no los cuenta: la vista sale sin número', async () => {
    cuentas = { today: 2, tomorrow: 0, overdue: 5 }
    pintar()
    await screen.findByText('No hay encargos en «Activos»')
    expect(boton('Por cobrar')).toBeInTheDocument()
  })

  it('arriba dice cuánto te deben en total, el que dijo el SERVIDOR y no la suma de lo que se ve; también al buscar', async () => {
    const { direccion } = pintar()
    await screen.findByText('No hay encargos en «Activos»')
    expect(teDeben()).toBeNull()
    fireEvent.click(boton('Por cobrar 3'))
    expect(await screen.findByText('Te deben $42,500.00')).toBeInTheDocument()
    expect(direccion()).toBe('?view=owed')
    expect(ultimaPedida()).toEqual({ view: 'owed', page: 1, pageSize: 20 })
    buscarDesdeCero('mesa 3')
    expect(await screen.findByText('Te deben $3,000.00')).toBeInTheDocument()
    expect(ultimaPedida()).toMatchObject({ view: 'owed', q: 'mesa 3' })
    fireEvent.click(boton('Todos'))
    await waitFor(() => expect(teDeben()).toBeNull())
  })

  it('mientras llega otra búsqueda, la cifra de antes no se enseña como si fuera de ésta', async () => {
    pintar('/encargos?view=owed')
    await screen.findByText('Te deben $42,500.00')
    const lenta = aplazada<void>()
    srv.listWorkOrders.mockImplementation(async (v, p) => (await lenta.promesa, debiendo(v, p)))
    buscarDesdeCero('mesa 3')
    await waitFor(() => expect(ultimaPedida()?.q).toBe('mesa 3'))
    expect(screen.getByText('Te deben $42,500.00').closest('[aria-busy="true"]')).not.toBeNull()
    lenta.listo()
    expect((await screen.findByText('Te deben $3,000.00')).closest('[aria-busy="true"]')).toBeNull()
  })

  it('si nadie debe, no dice «Te deben $0.00»', async () => {
    encargos = []
    srv.listWorkOrders.mockImplementation(async (v, p) => ({ ...(await contestar(v, p)), owedTotal: 0 }))
    pintar('/encargos?view=owed')
    expect(await screen.findByText('No hay encargos en «Por cobrar»')).toBeInTheDocument()
    expect(teDeben()).toBeNull()
  })

  it('cada uno dice cuánto debe y cuándo lo paga; vencido, en rojo y con la palabra; hoy todavía no vence', async () => {
    encargos.push(debe(4, 800, null))
    pintar('/encargos?view=owed')
    const [porVencer, vencido, hoy, sinFecha] = await screen.findAllByRole('listitem')
    expect(within(porVencer).getByText('Debe $3,000.00 · vence el 12 ene')).not.toHaveClass('text-destructive')
    expect(within(vencido).getByText('Debe $9,000.00 · venció el 9 ene')).toHaveClass('text-destructive')
    expect(within(hoy).getByText('Debe $500.00 · vence el 10 ene')).not.toHaveClass('text-destructive')
    expect(within(sinFecha).getByText('Debe $800.00')).not.toHaveClass('text-destructive')
    expect(vencido).toHaveTextContent('Entregado')
  })

  it('el día lo dice la sucursal: a las 11 de la noche de allá todavía no vence lo de hoy', async () => {
    vi.setSystemTime(new Date('2027-01-11T05:00:00Z')) // 10 ene, 11:00 p. m. en la sucursal
    pintar('/encargos?view=owed')
    expect(await screen.findByText('Debe $500.00 · vence el 10 ene')).toBeInTheDocument()
  })

  it('sólo debe quien ya se lo llevó: al que falta entregar no se le cobra como deuda', async () => {
    encargos = [encargo(2, { remaining: 700, dueOn: null }), debe(1, 0, null)]
    pintar('/encargos?view=all')
    await screen.findAllByRole('listitem')
    expect(screen.queryByText(/Debe/)).toBeNull()
  })

  it('lo que debe no abre otra columna: el encabezado y el renglón reparten las mismas 6', async () => {
    pintar('/encargos?view=owed')
    const [renglon] = await screen.findAllByRole('listitem')
    const encabezado = screen.getByText('Folio').parentElement!
    const columnas = (e: Element) => e.className.match(/md:grid-cols-\[(\S+)\]/)![1]
    expect(columnas(renglon)).toBe(columnas(encabezado))
    expect(encabezado.children).toHaveLength(6)
    expect(screen.getByText(/vence el 12 ene/)).toHaveClass('col-span-full')
  })

  it('«Falta el anticipo», sólo en el que lo dice el SERVIDOR', async () => {
    encargos = [encargo(3, { depositMissing: true }), encargo(2, { depositMissing: false }), encargo(1)]
    pintar()
    const [falta, ...demas] = await screen.findAllByRole('listitem')
    expect(falta).toHaveTextContent('Falta el anticipo')
    for (const otro of demas) expect(otro).not.toHaveTextContent('anticipo')
  })
})
