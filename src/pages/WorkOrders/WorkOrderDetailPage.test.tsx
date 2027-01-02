// La ficha completa: lo que la persona ve y lo que se manda. Se fingen la sesión, los permisos, el Cotizador (tiene sus pruebas) y las funciones del
// servicio, con un SERVIDOR chico que guarda y contesta como el de verdad. Textos reales de es/.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'
import workOrders from '@/locales/es/workOrders.json'
import { BreadcrumbProvider, useBreadcrumb } from '@/context/BreadcrumbContext'
import { simularAnimacionDeSalida, terminarAnimacion } from '@/test/animacionDeSalida'
import type { AjustesVista, CotizacionVista, EventoDeEncargo, FichaVista, PiezaVista } from '@/types/workOrder'
import { fichaConDinero } from './__fixtures__/fichaConDinero'

const srv = vi.hoisted(() => ({
  getWorkOrderSettings: vi.fn(),
  getWorkOrder: vi.fn(),
  getWorkOrderHistory: vi.fn(),
  sendWorkOrder: vi.fn(),
  approveWorkOrder: vi.fn(),
  discardWorkOrderChange: vi.fn(),
  moveWorkOrderDate: vi.fn(),
  renewWorkOrderLink: vi.fn(),
  cancelWorkOrder: vi.fn(),
  moveWorkOrderItem: vi.fn(),
}))
const h = vi.hoisted(() => ({ sin: [] as string[], zona: 'America/Mexico_City', guardada: null as unknown }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), ...srv }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }), toast }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !h.sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: h.zona } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('./cotizador/CotizadorModal', () => ({
  CotizadorModal: (p: {
    ficha: FichaVista | null
    open: boolean
    onClose: () => void
    onGuardada: (f: FichaVista, siguiente?: 'mandar') => void
  }) =>
    p.open ? (
      <div role="dialog" aria-label="Cotizador">
        <p>Editando la {p.ficha?.version}</p>
        <button onClick={() => p.onGuardada(h.guardada as FichaVista)}>Arnés: guardada</button>
        <button onClick={() => p.onGuardada(h.guardada as FichaVista, 'mandar')}>Arnés: guardada y mandada</button>
        <button onClick={p.onClose}>Arnés: salir</button>
      </div>
    ) : null,
}))

import WorkOrderDetailPage from './WorkOrderDetailPage'

const AJUSTES = {
  enabled: true,
  itemNoun: 'pieza',
  markupPercent: 30,
  stages: [
    { id: 's1', name: 'Por empezar', position: 0, pieces: 1 },
    { id: 's2', name: 'En taller', position: 1, pieces: 0 },
  ],
} as AjustesVista
const LIGA = 'https://pay.example.test/encargo/abc'

const pieza = (itemId: string, title: string, total: number, mas: Partial<PiezaVista> = {}): PiezaVista => ({
  itemId,
  title,
  fields: [
    { key: 'medidas', label: 'Medidas', value: '60 cm', visibleToCustomer: true },
    { key: 'color', label: 'Color', value: 'Nogal', visibleToCustomer: false },
  ],
  photoIds: [],
  lines: [{ concept: 'Hechura', quantity: 1, unitPrice: total, satProductKey: null, satUnitKey: null, amount: total }],
  total,
  ...mas,
})
const MESA = pieza('i-mesa', 'Mesa', 10_000)
const cotizacion = (number: number, mas: Partial<CotizacionVista> = {}): CotizacionVista => {
  const pieces = mas.pieces ?? [MESA]
  return {
    number,
    state: 'DRAFT',
    expired: false,
    ivaTratamiento: 'IVA_16',
    total: pieces.reduce((s, p) => s + p.total, 0),
    depositAmount: 4000,
    validUntil: '2027-01-20',
    promisedOn: '2027-02-14',
    promisedTime: null,
    terms: 'Sin cambios después de aprobar.',
    sentAt: null,
    acceptedAt: null,
    acceptedVia: null,
    acceptedByName: null,
    ...mas,
    pieces,
  }
}
const mandada = (n: number, mas: Partial<CotizacionVista> = {}) =>
  cotizacion(n, { state: 'SENT', sentAt: '2027-01-08T18:00:00.000Z', ...mas })
const aprobada = (n: number, mas: Partial<CotizacionVista> = {}) =>
  mandada(n, { state: 'ACCEPTED', acceptedAt: '2027-01-09T18:00:00.000Z', acceptedVia: 'LINK', acceptedByName: 'Ana', ...mas })
const encargo = (mas: Partial<FichaVista> = {}): FichaVista => ({
  id: 'e1',
  folio: 'E-0142',
  status: 'QUOTED',
  version: 5,
  createdAt: '2027-01-07T18:00:00.000Z',
  customer: { id: 'c1', name: 'Ana', phone: '+525500000001' },
  seller: { id: 'st1', name: 'María' },
  ivaTratamiento: 'IVA_16',
  promisedOn: null,
  promisedTime: null,
  link: null,
  agreed: null,
  pending: null,
  draft: null,
  items: [],
  photos: [],
  cancelledAt: null,
  cancelReason: null,
  ...mas,
})
const COTIZADA = encargo({ draft: cotizacion(1) })
const MANDADA = encargo({ link: LIGA, pending: mandada(1) })
const APROBADA = encargo({
  status: 'ACCEPTED',
  link: LIGA,
  agreed: aprobada(1),
  promisedOn: '2027-02-14',
  items: [{ id: 'i-mesa', title: 'Mesa', stageId: 's1', ready: false }],
})
const CON_CAMBIO = { ...APROBADA, pending: mandada(2, { pieces: [pieza('i-mesa', 'Mesa', 12_000)] }) }

// ---------- El SERVIDOR chico ----------
let guardado: FichaVista
let pasos: EventoDeEncargo[]
const rechazo = (status: number, code: string, message: string) => ({ response: { status, data: { code, message } } })
const CAMBIO = rechazo(409, 'WORK_ORDER_CHANGED', 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.')
const CERRADO = rechazo(409, 'WORK_ORDER_CLOSED', 'Este encargo ya se entregó o se canceló.')
const NO_EXISTE = rechazo(404, 'WORK_ORDER_NOT_FOUND', 'No encontramos este encargo.')
const SIN_RED = new Error('Network Error')
/** Una lectura a la que se le acabó el tiempo: no se repite sola. */
const SIN_LECTURA = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })
const escribir =
  (cambio: (f: FichaVista) => Partial<FichaVista>) => (_v: string, _id: string, input: number | { expectedVersion: number }) => {
    if ((typeof input === 'number' ? input : input.expectedVersion) !== guardado.version) return Promise.reject(CAMBIO)
    return Promise.resolve((guardado = { ...guardado, version: guardado.version + 1, ...cambio(guardado) }))
  }
/** Contesta cuando la prueba lo diga. */
function aplazada<T>() {
  let contestar!: (v: T) => void
  let fallar!: (e: unknown) => void
  const promesa = new Promise<T>((si, no) => ((contestar = si), (fallar = no)))
  return { promesa, contestar, fallar }
}
/** Entra al SERVIDOR, pero la respuesta se pierde. */
function seLePierdeLaRespuestaA(funcion: (typeof srv)[keyof typeof srv]) {
  const deVerdad = funcion.getMockImplementation()!
  funcion.mockImplementationOnce(async (...a: unknown[]) => {
    await deVerdad(...a)
    throw SIN_RED
  })
}

const Migas = () => <p data-testid="migas">{JSON.stringify(useBreadcrumb().customSegments)}</p>
function pintar(ficha: FichaVista = COTIZADA, state?: unknown) {
  guardado = ficha
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, payment, workOrders } },
  })
  const cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
  const router = createMemoryRouter(
    [
      { path: '/venues/demo/work-orders/:workOrderId', element: <WorkOrderDetailPage /> },
      { path: '/venues/demo/work-orders', element: <p>La lista</p> },
    ],
    { initialEntries: ['/venues/demo/work-orders', { pathname: '/venues/demo/work-orders/e1', state }] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <BreadcrumbProvider>
          <RouterProvider router={router} />
          <Migas />
        </BreadcrumbProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { router, cliente }
}
async function abrir(ficha?: FichaVista, state?: unknown) {
  const vista = pintar(ficha, state)
  await screen.findByRole('heading', { level: 1, name: 'E-0142' })
  await waitFor(() => expect(srv.getWorkOrderHistory).toHaveBeenCalled())
  return vista
}
const boton = (name: string | RegExp) => screen.getByRole('button', { name })
const tocar = (name: string | RegExp) => fireEvent.click(boton(name))
/** Lo que no cabe a la vista vive en «Más acciones». */
async function deLasDemas(name: string) {
  fireEvent.keyDown(boton('Más acciones'), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name }))
}
const pregunta = async () => within(await screen.findByRole('alertdialog'))
const ventanaDeMandar = async () => within(await screen.findByRole('dialog', { name: /Ana$|^Mandar|^Avisar/ }))
const region = (name: string | RegExp) => within(screen.getByRole('region', { name }))
const aviso = async () => within(await screen.findByRole('alert'))
const mensajeDe = (enlace: HTMLElement) => new URL(enlace.getAttribute('href')!)
/** Alguien más lo cambió y la ficha se vuelve a leer sola, detrás de lo que esté abierto. */
const loCambiaron = async (cliente: QueryClient, ficha: FichaVista) => {
  guardado = ficha
  await act(() => cliente.invalidateQueries({ queryKey: ['work-orders', 'v1', 'detail', 'e1'] }))
}
const reposo = () => act(() => new Promise<void>(listo => setTimeout(listo, 20)))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T18:00:00Z') })
  h.sin = []
  h.zona = 'America/Mexico_City'
  pasos = []
  srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES })
  srv.getWorkOrder.mockImplementation(async () => guardado)
  srv.getWorkOrderHistory.mockImplementation(async (_v, _id, { page, pageSize }) => ({
    events: pasos.slice((page - 1) * pageSize, page * pageSize),
    total: pasos.length,
  }))
  srv.sendWorkOrder.mockImplementation(
    escribir(f => ({ link: LIGA, pending: { ...f.draft!, state: 'SENT', sentAt: '2027-01-10T18:00:00.000Z' }, draft: null })),
  )
  srv.approveWorkOrder.mockImplementation(
    escribir(f => ({
      status: 'ACCEPTED',
      link: LIGA,
      agreed: { ...(f.draft ?? f.pending)!, state: 'ACCEPTED' },
      pending: null,
      draft: null,
    })),
  )
  srv.discardWorkOrderChange.mockImplementation(escribir(f => ({ draft: null, pending: f.agreed ? null : f.pending })))
  srv.renewWorkOrderLink.mockImplementation(escribir(() => ({ link: `${LIGA}-nueva` })))
  srv.moveWorkOrderDate.mockImplementation((v, id, input) =>
    escribir(() => ({ promisedOn: input.promisedOn, promisedTime: input.promisedTime }))(v, id, input),
  )
  srv.cancelWorkOrder.mockImplementation((v, id, input) =>
    escribir(() => ({ status: 'CANCELLED', cancelledAt: '2027-01-10T18:00:00.000Z', cancelReason: input.reason }))(v, id, input),
  )
  // No lleva versión ni la sube: gana el último destino.
  srv.moveWorkOrderItem.mockImplementation(async (_v, _id, itemId, to) => {
    const items = guardado.items.map(p =>
      p.id !== itemId ? p : to === 'ready' ? { ...p, ready: true } : { ...p, stageId: to, ready: false },
    )
    return (guardado = { ...guardado, items })
  })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => undefined) } })
})
afterEach(() => {
  onlineManager.setOnline(true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Ficha · lo que se lee', () => {
  it('cotizada: folio, cliente, quién atiende y su borrador con total, anticipo, vigencia, entrega y condiciones', async () => {
    await abrir()
    expect(screen.getByText('Sin mandar')).toBeInTheDocument()
    expect(screen.getByText('Ana')).toBeInTheDocument()
    expect(screen.getByText(/Lo atiende María/)).toBeInTheDocument()
    const borrador = region(/Tu borrador, sin mandar/)
    expect(borrador.getByText('Versión 1')).toBeInTheDocument()
    for (const dato of ['$4,000.00', '20 ene', '14 feb', '16 %', 'Sin cambios después de aprobar.', 'Mesa', 'Hechura'])
      expect(borrador.getAllByText(dato).length, dato).toBeGreaterThan(0)
    expect(borrador.getAllByText('$10,000.00').length).toBeGreaterThan(0)
    expect(borrador.getByText('60 cm').closest('div')).not.toHaveTextContent('No lo ve tu cliente')
    expect(borrador.getByText('Nogal').closest('div')).toHaveTextContent('No lo ve tu cliente')
    expect(screen.queryByRole('region', { name: 'Avance' })).toBeNull() // sin aprobar no hay piezas en marcha
  })

  it('aprobada con un cambio mandado y otro en borrador: las tres versiones, cada una con su total', async () => {
    await abrir({ ...CON_CAMBIO, draft: cotizacion(3, { pieces: [pieza('i-mesa', 'Mesa', 13_000)] }) })
    expect(screen.getByText('Aprobado, con un cambio pendiente')).toBeInTheDocument()
    expect(region(/Lo aprobado/).getAllByText('$10,000.00').length).toBeGreaterThan(0)
    expect(region(/Lo aprobado/).getByText(/La aprobó Ana desde su liga el 9 ene 2027/)).toBeInTheDocument()
    expect(region(/falta que la apruebe/).getAllByText('$12,000.00').length).toBeGreaterThan(0)
    expect(region(/Tu borrador/).getAllByText('$13,000.00').length).toBeGreaterThan(0)
  })

  it('la que aprobó el negocio no inventa quién: eso lo dice el historial', async () => {
    await abrir({ ...APROBADA, agreed: aprobada(1, { acceptedVia: 'STAFF', acceptedByName: null }) })
    expect(region(/Lo aprobado/).getByText(/Se aprobó por el cliente el 9 ene 2027/)).toBeInTheDocument()
  })

  it('mandada y vencida: lo dice con su día', async () => {
    await abrir({ ...MANDADA, pending: mandada(1, { expired: true, validUntil: '2027-01-05' }) })
    expect(screen.getByText('Cotización vencida')).toBeInTheDocument()
    expect(region(/ya venció/).getByText('Venció el')).toBeInTheDocument()
    expect(region(/ya venció/).getByText('5 ene')).toBeInTheDocument()
  })

  it('las piezas dicen en qué etapa van, «Listo» o que su etapa se archivó', async () => {
    await abrir({
      ...APROBADA,
      items: [
        { id: 'a', title: 'Mesa', stageId: 's2', ready: false },
        { id: 'b', title: 'Silla', stageId: 's2', ready: true },
        { id: 'c', title: 'Banco', stageId: 'vieja', ready: false },
      ],
    })
    const etapaDe = (titulo: string) => region('Avance').getByText(titulo).closest('li')
    expect(etapaDe('Mesa')).toHaveTextContent('En taller')
    expect(etapaDe('Silla')).toHaveTextContent('Listo')
    expect(etapaDe('Silla')).not.toHaveTextContent('En taller')
    expect(etapaDe('Banco')).toHaveTextContent('Etapa archivada')
    expect(region('Avance').getByText('1 de 3 en «Listo»')).toBeInTheDocument()
  })

  it('la fecha movida enseña la acordada y la de ahora; sin mover, sólo una; quitada, «sin fecha»', async () => {
    await abrir({ ...APROBADA, promisedOn: '2027-02-20' })
    expect(screen.getByText('Acordada: 14 feb · Ahora: 20 feb')).toBeInTheDocument()
  })
  it.each([
    [{ promisedOn: '2027-02-14' }, '14 feb'],
    [{ promisedOn: '2027-02-14', promisedTime: '17:30' }, 'Acordada: 14 feb · Ahora: 14 feb, 5:30 p.m.'],
    [{ promisedOn: null }, 'Acordada: 14 feb · Ahora: sin fecha'],
    [{ promisedOn: '2028-02-14' }, 'Acordada: 14 feb · Ahora: 14 feb 2028'],
  ])('entrega de hoy %j → «%s»', async (mas, texto) => {
    await abrir({ ...APROBADA, ...mas })
    expect(region('Entrega').getByText(texto)).toBeInTheDocument()
  })

  it('los instantes van en la zona de la sucursal y los días de calendario no se corren', async () => {
    h.zona = 'America/Tijuana'
    await abrir({ ...APROBADA, agreed: aprobada(1, { acceptedAt: '2027-01-09T06:30:00.000Z' }) }) // en Tijuana todavía es 8
    expect(screen.getByText(/La aprobó Ana desde su liga el 8 ene 2027/)).toBeInTheDocument()
    expect(region('Entrega').getByText('14 feb')).toBeInTheDocument()
  })

  it('los costos y la ganancia salen sólo si vienen en la respuesta', async () => {
    const costs = { markupPercent: 30, lines: [{ concept: 'Material', quantity: 5, unit: 'g', unitCost: 1000, extraPercent: 10 }] }
    await abrir(encargo({ draft: cotizacion(1, { pieces: [pieza('i-mesa', 'Mesa', 8294, { costs })] }) }))
    const borrador = region(/Tu borrador/)
    expect(borrador.getByText('Material').closest('li')).toHaveTextContent('5 g a $1,000.00 · 10 % extra')
    expect(borrador.getByText('Ganancia: $1,650.00 (30 % sobre el costo)')).toBeInTheDocument()
  })
  it('sin permiso de costos nada insinúa que existen', async () => {
    await abrir()
    expect(document.body.textContent).not.toMatch(/cuesta|costo|ganancia/i)
  })

  it('sin `:manage` no hay acciones y se lee todo', async () => {
    h.sin = ['work-orders:manage']
    pasos = [{ id: 'p1', action: 'WORK_ORDER_CREATED', at: '2027-01-07T18:00:00.000Z', by: 'María', data: {} }]
    await abrir(CON_CAMBIO)
    expect(screen.queryAllByRole('button')).toEqual([])
    expect(region(/Lo aprobado/).getAllByText('$10,000.00').length).toBeGreaterThan(0)
    expect(region('Avance').getByText('Mesa')).toBeInTheDocument()
    expect(await screen.findByText('María creó el encargo')).toBeInTheDocument()
  })

  it('cancelada: cuándo y por qué, sin acciones', async () => {
    await abrir({ ...APROBADA, status: 'CANCELLED', cancelledAt: '2027-01-10T18:00:00.000Z', cancelReason: 'Ya no lo quiso' })
    expect(screen.getByText('Cancelado')).toBeInTheDocument()
    expect(screen.getByText(/Se canceló el 10 ene 2027/)).toBeInTheDocument()
    expect(screen.getByText('Motivo: Ya no lo quiso')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('entregada: se lee, sin acciones', async () => {
    await abrir({ ...APROBADA, status: 'DELIVERED' })
    expect(screen.getByText('Entregado')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toEqual([])
  })

  it('apagada en la sucursal, el encargo que ya existe se abre y se trabaja', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, enabled: false })
    await abrir()
    expect(boton('Mandar cotización')).toBeEnabled()
  })

  it('la miga lleva el folio y se quita al salir', async () => {
    const { router } = await abrir()
    expect(screen.getByTestId('migas')).toHaveTextContent('{"e1":"E-0142"}')
    fireEvent.click(screen.getByRole('link', { name: 'Encargos' }))
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders')
    expect(await screen.findByText('La lista')).toBeInTheDocument()
    expect(screen.getByTestId('migas')).toHaveTextContent('{}')
  })
})

describe('Ficha · cuando no se puede leer', () => {
  it.each([[{ available: false }], [{}], ['<html></html>']])(
    'no se ofrece (%j): «no está disponible», sin nombrarla ni pedir el encargo',
    async datos => {
      srv.getWorkOrderSettings.mockResolvedValue(datos)
      pintar()
      expect(await screen.findByRole('heading', { name: 'Esta página no está disponible' })).toBeInTheDocument()
      expect(document.body.textContent).not.toMatch(/encargo|configuración/i)
      expect(srv.getWorkOrder).not.toHaveBeenCalled()
    },
  )

  it('no existe: lo dice, con salida a la lista y sin «Reintentar»', async () => {
    srv.getWorkOrder.mockRejectedValue(NO_EXISTE)
    pintar()
    expect(await screen.findByRole('heading', { name: 'Este encargo no existe' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Encargos' })).toHaveAttribute('href', '/venues/demo/work-orders')
  })

  it('no cargó: no dice que no existe, y «Reintentar» lo trae', async () => {
    srv.getWorkOrder.mockRejectedValueOnce(SIN_LECTURA)
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('heading', { name: 'E-0142' })).toBeInTheDocument()
    expect(screen.queryByText('Este encargo no existe')).toBeNull()
  })

  it('se cae con datos a la vista: siguen ahí, y no se ofrece nada sobre lo viejo hasta leerlo bien', async () => {
    const { cliente } = await abrir()
    srv.getWorkOrder.mockRejectedValue(SIN_LECTURA)
    await act(() => cliente.invalidateQueries({ queryKey: ['work-orders', 'v1', 'detail', 'e1'] }))
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(region(/Tu borrador/).getAllByText('$10,000.00').length).toBeGreaterThan(0)
    expect(boton('Mandar cotización')).toBeDisabled()
    srv.getWorkOrder.mockImplementation(async () => guardado)
    tocar('Reintentar')
    await waitFor(() => expect(boton('Mandar cotización')).toBeEnabled())
  })
})

describe('Ficha · mandar', () => {
  it('un borrador: primero se manda en el SERVIDOR y luego sale la liga, con el mensaje escrito para su teléfono', async () => {
    await abrir()
    tocar('Mandar cotización')
    const ventana = await ventanaDeMandar()
    expect(srv.sendWorkOrder.mock.calls).toEqual([['v1', 'e1', 5]])
    const enlace = ventana.getByRole('link', { name: 'Abrir WhatsApp' })
    expect(mensajeDe(enlace).origin + mensajeDe(enlace).pathname).toBe('https://wa.me/525500000001')
    expect(mensajeDe(enlace).searchParams.get('text')).toBe(`Hola Ana, aquí está tu cotización E-0142: ${LIGA}`)
    expect(enlace).toHaveAttribute('target', '_blank')
    // Su dirección trae la liga, el nombre y el teléfono: el clic no se manda a PostHog.
    expect(enlace).toHaveClass('ph-no-capture')
    expect(ventana.getByText(`Hola Ana, aquí está tu cotización E-0142: ${LIGA}`)).toBeInTheDocument()
    expect(screen.getByText('Por aprobar', { ignore: '[aria-hidden]' })).toBeInTheDocument()
  })

  it.each([
    ['Mandar otra vez', MANDADA, `Hola Ana, aquí está tu cotización E-0142: ${LIGA}`],
    ['Mandar otra vez', CON_CAMBIO, `Hola Ana, aquí está el cambio de tu encargo E-0142 para que lo revises: ${LIGA}`],
    ['Mandar liga', APROBADA, `Hola Ana, aquí puedes ver tu encargo E-0142: ${LIGA}`],
    [
      'Avisar que está listo',
      { ...APROBADA, items: [{ id: 'i-mesa', title: 'Mesa', stageId: null, ready: true }] },
      `Hola Ana, tu encargo E-0142 ya está listo. Aquí lo puedes ver: ${LIGA}`,
    ],
  ])('«%s» sólo abre la ventana, con su propio mensaje', async (nombre, ficha, mensaje) => {
    await abrir(ficha)
    tocar(nombre)
    expect(mensajeDe((await ventanaDeMandar()).getByRole('link', { name: 'Abrir WhatsApp' })).searchParams.get('text')).toBe(mensaje)
    for (const [cual, fn] of Object.entries(srv)) if (!cual.startsWith('get')) expect(fn, cual).not.toHaveBeenCalled()
  })

  it('un cambio a lo aprobado, recién mandado: el mensaje dice que es un cambio', async () => {
    await abrir({ ...APROBADA, draft: cotizacion(2) })
    tocar('Mandar el cambio')
    const enlace = (await ventanaDeMandar()).getByRole('link', { name: 'Abrir WhatsApp' })
    expect(mensajeDe(enlace).searchParams.get('text')).toBe(
      `Hola Ana, aquí está el cambio de tu encargo E-0142 para que lo revises: ${LIGA}`,
    )
  })

  it.each([
    ['55 0000 0001', '525500000001', '+52 55 0000 0001'],
    ['+5500000001', '525500000001', '+52 55 0000 0001'], // así quedaron guardados unos de México, sin su 52
    ['525500000001', '525500000001', '+52 55 0000 0001'],
    ['+52 55 0000 0001', '525500000001', '+52 55 0000 0001'],
    ['5215500000001', '525500000001', '+52 55 0000 0001'],
    ['+521 55 0000 0001', '525500000001', '+52 55 0000 0001'],
    ['+1 (555) 010-0001', '15550100001', '+15550100001'],
  ])('teléfono %j: abre el chat de %s y dice a qué número va', async (phone, numero, dicho) => {
    await abrir({ ...MANDADA, customer: { ...MANDADA.customer, phone } })
    tocar('Mandar otra vez')
    const ventana = await ventanaDeMandar()
    expect(mensajeDe(ventana.getByRole('link', { name: 'Abrir WhatsApp' })).pathname).toBe(`/${numero}`)
    expect(ventana.getByText(`Va al ${dicho}.`)).toBeInTheDocument()
    expect(ventana.queryByText(/teléfono/)).toBeNull()
  })
  it.each([
    [null, 'No tiene teléfono guardado: en WhatsApp eliges a quién mandárselo.'],
    ['  ', 'No tiene teléfono guardado: en WhatsApp eliges a quién mandárselo.'],
    ...['12345', '15550100001', '52550000001', '521550000001', '+52 55 0000', '+1 555 010 0001 ext 5', '+123'].map(phone => [
      phone,
      'El teléfono guardado no está completo: en WhatsApp eliges a quién mandárselo.',
    ]),
  ])('teléfono %j: WhatsApp abre sin número y dice por qué', async (phone, porque) => {
    await abrir({ ...MANDADA, customer: { ...MANDADA.customer, phone } })
    tocar('Mandar otra vez')
    const ventana = await ventanaDeMandar()
    expect(mensajeDe(ventana.getByRole('link', { name: 'Abrir WhatsApp' })).pathname).toBe('/')
    expect(ventana.getByText(porque!)).toBeInTheDocument()
    expect(ventana.queryByText(/^Va al/)).toBeNull()
  })

  it('si su puesto no puede ver el teléfono (hz:e255fb63:D1), dice eso y no que no hay', async () => {
    const customer = { ...MANDADA.customer, phone: null, contactoOculto: { telefono: true, correo: false } }
    await abrir({ ...MANDADA, customer })
    expect(screen.getByText('Teléfono oculto')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: common.contactoOculto.telefonoAyuda })).toBeInTheDocument()
    tocar('Mandar otra vez')
    const ventana = await ventanaDeMandar()
    expect(mensajeDe(ventana.getByRole('link', { name: 'Abrir WhatsApp' })).pathname).toBe('/')
    expect(ventana.getByText('No puedes ver su teléfono: en WhatsApp eliges a quién mandárselo.')).toBeInTheDocument()
    expect(ventana.queryByText(/No tiene teléfono/)).toBeNull()
  })

  it('«Copiar liga» copia sólo la liga y lo dice', async () => {
    await abrir(MANDADA)
    tocar('Mandar otra vez')
    const ventana = await ventanaDeMandar()
    fireEvent.click(ventana.getByRole('button', { name: 'Copiar liga' }))
    expect(await ventana.findByText('Liga copiada')).toBeInTheDocument()
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(LIGA)
  })

  it.each([
    ['falla', { writeText: () => Promise.reject(new Error('NotAllowed')) }],
    ['no existe', undefined],
  ])('si el portapapeles %s, enseña la liga seleccionada', async (_caso, value) => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value })
    await abrir(MANDADA)
    tocar('Mandar otra vez')
    const ventana = await ventanaDeMandar()
    fireEvent.click(ventana.getByRole('button', { name: 'Copiar liga' }))
    const campo = (await ventana.findByLabelText(/No se pudo copiar sola/)) as HTMLInputElement
    expect(campo).toHaveValue(LIGA)
    expect(campo).toHaveFocus()
    expect(campo.value.slice(campo.selectionStart!, campo.selectionEnd!)).toBe(LIGA)
  })
})

describe('Ficha · lo que sale al cliente se vuelve a leer al tocarlo', () => {
  const LISTA = { ...APROBADA, items: [{ ...APROBADA.items[0], stageId: null, ready: true }] }
  const sinVentana = async () => {
    await reposo()
    expect(screen.queryByRole('dialog')).toBeNull()
  }

  it('una pieza regresó de «Listo»: no sale «ya está listo», se ve lo nuevo y dice por qué', async () => {
    await abrir(LISTA)
    guardado = { ...APROBADA, version: 6 }
    tocar('Avisar que está listo')
    expect((await aviso()).getByText('Este encargo cambió mientras lo tenías abierto.')).toBeInTheDocument()
    expect((await aviso()).getByText('Pasó de «Listo» a «Aprobado».')).toBeInTheDocument()
    await sinVentana()
    expect(document.body.textContent).not.toMatch(/ya está listo/)
    expect(boton('Mandar liga')).toBeEnabled()
  })

  it('el cliente la aprobó mientras tanto: no se le manda otra vez como cotización', async () => {
    await abrir(MANDADA)
    guardado = { ...APROBADA, version: 6 }
    tocar('Mandar otra vez')
    expect((await aviso()).getByText('Pasó de «Por aprobar» a «Aprobado».')).toBeInTheDocument()
    await sinVentana()
  })

  it('otra persona hizo otra liga: el mensaje lleva la nueva', async () => {
    await abrir(MANDADA)
    guardado = { ...MANDADA, version: 6, link: `${LIGA}-nueva` }
    tocar('Mandar otra vez')
    const ventana = await ventanaDeMandar()
    expect(ventana.getByText(`Hola Ana, aquí está tu cotización E-0142: ${LIGA}-nueva`)).toBeInTheDocument()
    expect(mensajeDe(ventana.getByRole('link', { name: 'Abrir WhatsApp' })).searchParams.get('text')).toContain(`${LIGA}-nueva`)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('no se conforma con una lectura que ya iba en camino: ésa pudo salir antes del cambio', async () => {
    const { cliente } = await abrir(MANDADA)
    const vieja = aplazada<FichaVista>()
    srv.getWorkOrder.mockReturnValueOnce(vieja.promesa)
    act(() => void cliente.refetchQueries({ queryKey: ['work-orders', 'v1', 'detail', 'e1'] }))
    guardado = { ...MANDADA, version: 6, link: `${LIGA}-nueva` }
    tocar('Mandar otra vez')
    await act(async () => vieja.contestar(MANDADA))
    expect((await ventanaDeMandar()).getByText(new RegExp(`${LIGA}-nueva$`))).toBeInTheDocument()
  })

  it('mientras lee dice «Revisando…», no deja hacer otra cosa y dos toques leen una vez', async () => {
    await abrir(APROBADA)
    const lenta = aplazada<FichaVista>()
    srv.getWorkOrder.mockReturnValueOnce(lenta.promesa)
    const mandar = boton('Mandar liga')
    act(() => {
      mandar.click()
      mandar.click()
    })
    expect(await screen.findByRole('button', { name: 'Revisando…' })).toBeDisabled()
    expect(boton('Cambiar fecha')).toBeDisabled()
    expect(boton('Más acciones')).toBeDisabled()
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => lenta.contestar(APROBADA))
    await ventanaDeMandar()
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
  })

  it('no se pudo leer: lo dice, no abre con lo viejo y «Reintentar» lo deja listo', async () => {
    await abrir(MANDADA)
    srv.getWorkOrder.mockRejectedValue(SIN_LECTURA)
    tocar('Mandar otra vez')
    expect((await aviso()).getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    await sinVentana()
    expect(boton('Mandar otra vez')).toBeDisabled()
    srv.getWorkOrder.mockImplementation(async () => guardado)
    tocar('Reintentar')
    await waitFor(() => expect(boton('Mandar otra vez')).toBeEnabled())
    await sinVentana()
    tocar('Mandar otra vez')
    await ventanaDeMandar()
  })

  it('sin red: lo dice al momento, no se queda «Revisando…» ni abre sola cuando vuelve', async () => {
    await abrir(MANDADA)
    act(() => onlineManager.setOnline(false))
    tocar('Mandar otra vez')
    expect((await aviso()).getByText(/No pudimos actualizar este encargo/)).toBeInTheDocument()
    expect(boton('Mandar otra vez')).toBeInTheDocument()
    await sinVentana()
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    await sinVentana()
    tocar('Mandar otra vez')
    await ventanaDeMandar()
  })

  it('si se fue mientras se leía, no le sale nada en otra pantalla', async () => {
    const { router } = await abrir(LISTA)
    const lenta = aplazada<FichaVista>()
    srv.getWorkOrder.mockReturnValueOnce(lenta.promesa)
    tocar('Avisar que está listo')
    await act(() => router.navigate('/venues/demo/work-orders'))
    await act(async () => lenta.contestar(APROBADA))
    await sinVentana()
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('Ficha · al volver a la pestaña', () => {
  /** De a pocos: el reloj del aviso arranca cuando React ya pintó. */
  const pasan = async (ms: number) => {
    for (let van = 0; van < ms; van += 100) await act(() => vi.advanceTimersByTimeAsync(100))
  }
  const vuelveConLectura = async (ficha: FichaVista) => {
    await abrir(ficha)
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: Date.now() })
    const lectura = aplazada<FichaVista>()
    srv.getWorkOrder.mockReturnValueOnce(lectura.promesa)
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')))
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
    return lectura
  }

  it('🔴 si tarda en leer dice «Actualizando…», y no apaga nada', async () => {
    const lenta = await vuelveConLectura(APROBADA)
    await pasan(700)
    expect(screen.queryByText('Actualizando…')).toBeNull()
    await pasan(300)
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    for (const b of ['Mandar liga', 'Cambiar fecha', 'Más acciones']) expect(boton(b)).toBeEnabled()
    await act(async () => lenta.contestar(APROBADA))
    await pasan(100)
    expect(screen.queryByText('Actualizando…')).toBeNull()
  })

  it('si contesta rápido, no parpadea', async () => {
    const rapida = await vuelveConLectura(APROBADA)
    await pasan(500)
    await act(async () => rapida.contestar(APROBADA))
    for (let i = 0; i < 10; i++) {
      await pasan(100)
      expect(screen.queryByText('Actualizando…')).toBeNull()
    }
  })
})

describe('Ficha · recién creada y mandada desde la lista', () => {
  it('abre «Mandar» sola, con lo recién leído; al recargar o volver con «Atrás» ya no', async () => {
    srv.getWorkOrder.mockResolvedValueOnce(MANDADA)
    const { router } = await abrir({ ...MANDADA, link: `${LIGA}-nueva` }, { mandar: true })
    expect((await ventanaDeMandar()).getByText(`Hola Ana, aquí está tu cotización E-0142: ${LIGA}-nueva`)).toBeInTheDocument()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/venues/demo/work-orders/e1')
    expect(router.state.location.state).toBeNull() // lo que lee una recarga
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // «Atrás» regresa a la lista: no queda otra entrada de la ficha que todavía traiga la señal.
    await act(() => router.navigate(-1))
    expect(screen.getByText('La lista')).toBeInTheDocument()
    await act(() => router.navigate(1))
    await screen.findByRole('heading', { level: 1, name: 'E-0142' })
    await reposo()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('mientras lee, el botón dice «Revisando…»', async () => {
    const lenta = aplazada<FichaVista>()
    srv.getWorkOrder.mockResolvedValueOnce(MANDADA).mockReturnValueOnce(lenta.promesa)
    await abrir(MANDADA, { mandar: true })
    expect(await screen.findByRole('button', { name: 'Revisando…' })).toBeDisabled()
    await act(async () => lenta.contestar(MANDADA))
    await ventanaDeMandar()
  })

  it('el cliente la aprobó en ese momento: no abre y dice por qué', async () => {
    srv.getWorkOrder.mockResolvedValueOnce(MANDADA)
    await abrir({ ...APROBADA, version: 6 }, { mandar: true })
    expect((await aviso()).getByText('Este encargo cambió mientras lo tenías abierto.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([[undefined], [{}], [{ mandar: 'true' }], ['mandar']])('con %j no abre nada', async state => {
    await abrir(MANDADA, state)
    await reposo()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(1)
  })
})

describe('Ficha · aprobar, quitar y otra liga', () => {
  it('aprobar pregunta antes, con la versión y el total, y manda los dos números', async () => {
    await abrir(MANDADA)
    tocar('Aprobar por el cliente')
    const ventana = await pregunta()
    expect(ventana.getByText('¿Aprobar la versión 1 por el cliente?')).toBeInTheDocument()
    expect(ventana.getByText(/Queda aprobada por \$10,000\.00/)).toBeInTheDocument()
    expect(ventana.queryByText(/Sale|Entra|entrega cambia/)).toBeNull()
    expect(srv.approveWorkOrder).not.toHaveBeenCalled()
    fireEvent.click(ventana.getByRole('button', { name: 'Aprobar por el cliente' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.approveWorkOrder.mock.calls).toEqual([['v1', 'e1', { expectedVersion: 5, quoteNumber: 1 }]])
    expect(boton('Mandar liga')).toBeEnabled()
  })

  it('«Cancelar» en la pregunta no aprueba nada', async () => {
    await abrir(MANDADA)
    tocar('Aprobar por el cliente')
    fireEvent.click((await pregunta()).getByRole('button', { name: 'Cancelar' }))
    expect(srv.approveWorkOrder).not.toHaveBeenCalled()
  })

  it('un cambio que saca unas piezas, mete otras y trae otra entrega: lo dice antes', async () => {
    await abrir({
      ...APROBADA,
      promisedOn: '2027-02-20',
      agreed: aprobada(1, { pieces: [MESA, pieza('i-silla', 'Silla', 500)] }),
      draft: cotizacion(2, { pieces: [MESA, pieza('i-banco', 'Banco', 700), pieza('i-repisa', 'Repisa', 300)] }),
    })
    tocar('Aprobar por el cliente')
    const ventana = await pregunta()
    expect(ventana.getByText('¿Aprobar la versión 2 por el cliente?')).toBeInTheDocument()
    expect(ventana.getByText(/Queda aprobada por \$11,000\.00/)).toBeInTheDocument()
    expect(ventana.getByText('Sale del encargo: Silla.')).toBeInTheDocument()
    expect(ventana.getByText('Entran: Banco, Repisa.')).toBeInTheDocument()
    expect(ventana.getByText('La entrega cambia: 20 feb → 14 feb')).toBeInTheDocument()
  })

  it.each(['Cancelar', 'Quitar el cambio'])('con «%s» la pregunta dice lo mismo mientras se desvanece', async nombre => {
    simularAnimacionDeSalida()
    await abrir({ ...CON_CAMBIO, draft: cotizacion(3) })
    await deLasDemas('Quitar el cambio')
    const ventana = await pregunta()
    const texto = ventana.getByText(/Se quitan la versión 2/)
    fireEvent.click(ventana.getByRole('button', { name: nombre }))
    await waitFor(() => expect(texto.closest('[role="alertdialog"]')).toHaveAttribute('data-state', 'closed'))
    expect(texto).toHaveTextContent('Se quitan la versión 2, que ya mandaste, y tu borrador. Queda lo aprobado: $10,000.00.')
  })

  it.each([
    [
      'el cambio, mandado y con borrador',
      { ...CON_CAMBIO, draft: cotizacion(3) },
      'Quitar el cambio',
      'Se quitan la versión 2, que ya mandaste, y tu borrador. Queda lo aprobado: $10,000.00.',
    ],
    ['el cambio mandado', CON_CAMBIO, 'Quitar el cambio', 'Se quita la versión 2, que ya mandaste. Queda lo aprobado: $10,000.00.'],
    [
      'el cambio en borrador',
      { ...APROBADA, draft: cotizacion(2) },
      'Quitar el cambio',
      'Se quita tu borrador. Queda lo aprobado: $10,000.00.',
    ],
    [
      'el borrador de una mandada',
      { ...MANDADA, draft: cotizacion(2) },
      'Quitar borrador',
      'Se quita tu borrador. Queda la versión 1, que ya mandaste: $10,000.00.',
    ],
  ])('quitar %s dice qué se va y qué queda', async (_caso, ficha, nombre, texto) => {
    await abrir(ficha)
    await deLasDemas(nombre)
    const ventana = await pregunta()
    expect(ventana.getByText(texto)).toBeInTheDocument()
    expect(srv.discardWorkOrderChange).not.toHaveBeenCalled()
    fireEvent.click(ventana.getByRole('button', { name: nombre }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.discardWorkOrderChange.mock.calls).toEqual([['v1', 'e1', 5]])
  })

  it('otra liga: avisa que la anterior dejará de abrir y al hacerla enseña la nueva para mandarla', async () => {
    await abrir(MANDADA)
    await deLasDemas('Hacer otra liga')
    const ventana = await pregunta()
    expect(ventana.getByText('La liga anterior dejará de abrir.')).toBeInTheDocument()
    fireEvent.click(ventana.getByRole('button', { name: 'Hacer otra liga' }))
    const mandar = await ventanaDeMandar()
    expect(srv.renewWorkOrderLink.mock.calls).toEqual([['v1', 'e1', 5]])
    expect(mandar.getByText(`Hola Ana, aquí está tu cotización E-0142: ${LIGA}-nueva`)).toBeInTheDocument()
  })
})

describe('Ficha · la fecha', () => {
  const abrirFecha = async (ficha: FichaVista = APROBADA) => {
    await abrir(ficha)
    tocar('Cambiar fecha')
    return pregunta()
  }
  const poner = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } })

  it('sale con la de hoy y manda la nueva; sin tocar nada no hay qué guardar', async () => {
    const ventana = await abrirFecha({ ...APROBADA, promisedOn: '2027-02-20', promisedTime: '10:00' })
    expect(ventana.getByLabelText('Día de entrega')).toHaveValue('2027-02-20')
    expect(ventana.getByLabelText('Hora de entrega (opcional)')).toHaveValue('10:00')
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.moveWorkOrderDate.mock.calls).toEqual([
      ['v1', 'e1', { expectedVersion: 5, promisedOn: '2027-02-25', promisedTime: '10:00' }],
    ])
    expect(screen.getByText('Acordada: 14 feb · Ahora: 25 feb, 10:00 a.m.')).toBeInTheDocument()
  })

  it('sólo «Dejar sin fecha» la quita, y de un toque', async () => {
    const ventana = await abrirFecha({ ...APROBADA, promisedTime: '10:00' })
    fireEvent.click(ventana.getByRole('button', { name: 'Dejar sin fecha' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.moveWorkOrderDate.mock.calls).toEqual([['v1', 'e1', { expectedVersion: 5, promisedOn: null, promisedTime: null }]])
    expect(screen.getByText('Acordada: 14 feb · Ahora: sin fecha')).toBeInTheDocument()
  })
  it('sin fecha no hay qué quitar', async () => {
    const ventana = await abrirFecha({ ...APROBADA, promisedOn: null })
    expect(ventana.queryByRole('button', { name: 'Dejar sin fecha' })).toBeNull()
    expect(ventana.queryByText('Elige el día de entrega.')).toBeNull() // recién abierta no regaña
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
  })

  /** jsdom no lo arma: en el navegador, el campo a medias o con un 31/02 vale '' y dice `badInput`. */
  const aMedias = (campo: HTMLElement, badInput = true) =>
    Object.defineProperty(campo, 'validity', { configurable: true, value: { badInput, rangeUnderflow: false } })

  it.each([
    ['no existe (31/02)', '2027-02-14', (campo: HTMLElement) => poner(campo, '')],
    [
      'se quedó a medias en un campo vacío: el navegador sólo avisa de la tecla',
      null,
      (campo: HTMLElement) => fireEvent.keyUp(campo, { key: '5' }),
    ],
    ['se quedó a medias y se fue a otro campo', null, (campo: HTMLElement) => fireEvent.blur(campo)],
  ])('un día que %s no borra la entrega: lo dice y no deja guardar', async (_caso, promisedOn, escribir) => {
    const ventana = await abrirFecha({ ...APROBADA, promisedOn })
    const dia = ventana.getByLabelText('Día de entrega')
    aMedias(dia)
    escribir(dia)
    expect(ventana.getByText('Escribe un día completo.')).toBeInTheDocument()
    expect(dia).toHaveAttribute('aria-invalid', 'true')
    expect(ventana.queryByText('Elige el día de entrega.')).toBeNull()
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
    aMedias(dia, false)
    poner(dia, '2027-02-28')
    expect(ventana.queryByText('Escribe un día completo.')).toBeNull()
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(srv.moveWorkOrderDate).toHaveBeenCalledTimes(1))
    expect(srv.moveWorkOrderDate.mock.lastCall![2]).toMatchObject({ promisedOn: '2027-02-28' })
  })

  it('un año a medias (0202) tampoco es un día completo', async () => {
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '0202-02-14')
    expect(ventana.getByText('Escribe un día completo.')).toBeInTheDocument()
    expect(ventana.queryByText(/Ese día ya pasó/)).toBeNull()
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
  })

  it('un día borrado tampoco la quita: «Guardar fecha» se apaga y queda «Dejar sin fecha»', async () => {
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '')
    expect(ventana.getByText('Elige el día de entrega.')).toBeInTheDocument()
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
    expect(ventana.getByRole('button', { name: 'Dejar sin fecha' })).toBeEnabled()
  })

  it.each([
    ['que ya tenía', '10:00', (campo: HTMLElement) => poner(campo, '')],
    ['nueva', null, (campo: HTMLElement) => fireEvent.keyUp(campo, { key: '5' })],
  ])('una hora %s a medias no se pierde: lo dice y no deja guardar', async (_caso, promisedTime, escribir) => {
    const ventana = await abrirFecha({ ...APROBADA, promisedTime })
    const hora = ventana.getByLabelText('Hora de entrega (opcional)')
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    aMedias(hora)
    escribir(hora)
    expect(ventana.getByText('Escribe una hora completa.')).toBeInTheDocument()
    expect(hora).toHaveAttribute('aria-invalid', 'true')
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
  })
  it('si el navegador no avisó, se comprueba al guardar', async () => {
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    aMedias(ventana.getByLabelText('Hora de entrega (opcional)'))
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    expect(ventana.getByText('Escribe una hora completa.')).toBeInTheDocument()
    await reposo()
    expect(srv.moveWorkOrderDate).not.toHaveBeenCalled()
  })
  it('quitar la hora sí se puede: el día se queda', async () => {
    const ventana = await abrirFecha({ ...APROBADA, promisedTime: '10:00' })
    poner(ventana.getByLabelText('Hora de entrega (opcional)'), '')
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(srv.moveWorkOrderDate).toHaveBeenCalled())
    expect(srv.moveWorkOrderDate.mock.lastCall![2]).toEqual({ expectedVersion: 5, promisedOn: '2027-02-14', promisedTime: null })
  })

  it('un día que ya pasó avisa, con el «hoy» de la sucursal, y no frena', async () => {
    vi.setSystemTime(new Date('2027-01-11T04:00:00Z')) // en la sucursal todavía es 10
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '2027-01-10')
    expect(ventana.queryByText(/Ese día ya pasó/)).toBeNull()
    poner(ventana.getByLabelText('Día de entrega'), '2027-01-09')
    expect(ventana.getByText(/Ese día ya pasó/)).toBeInTheDocument()
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(srv.moveWorkOrderDate).toHaveBeenCalled())
  })

  it('una hora sin día no se manda: dice qué falta', async () => {
    const ventana = await abrirFecha({ ...APROBADA, promisedOn: null })
    poner(ventana.getByLabelText('Hora de entrega (opcional)'), '10:00')
    expect(ventana.getByText('Elige el día de entrega.')).toBeInTheDocument()
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
  })

  it('alguien lo cambió antes: lo dice ahí mismo, lo escrito sigue y se puede repetir con lo último', async () => {
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    guardado = { ...guardado, version: 9 }
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    expect(await ventana.findByText(/Este encargo cambió mientras lo tenías abierto/)).toBeInTheDocument()
    expect(ventana.getByLabelText('Día de entrega')).toHaveValue('2027-02-25')
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeEnabled())
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.moveWorkOrderDate.mock.lastCall![2]).toMatchObject({ expectedVersion: 9, promisedOn: '2027-02-25' })
  })

  it('se releyó detrás de la ventana: manda la versión que se leyó al abrir y, dicho el cambio, la última', async () => {
    const { cliente } = await abrir(APROBADA)
    tocar('Cambiar fecha')
    const ventana = await pregunta()
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    await loCambiaron(cliente, { ...APROBADA, version: 9, promisedOn: '2027-02-20' })
    expect(await screen.findByText('Acordada: 14 feb · Ahora: 20 feb')).toBeInTheDocument()
    const guardar = () => fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    guardar()
    expect(await ventana.findByText('Este encargo cambió mientras lo tenías abierto. Ahora la entrega es el 20 feb.')).toBeInTheDocument()
    expect(ventana.getByLabelText('Día de entrega')).toHaveValue('2027-02-25')
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeEnabled())
    await loCambiaron(cliente, { ...guardado, version: 10 }) // y otra vez, ya dicho lo anterior
    guardar()
    await waitFor(() => expect(srv.moveWorkOrderDate).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeEnabled())
    guardar()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.moveWorkOrderDate.mock.calls.map(c => c[2].expectedVersion)).toEqual([5, 9, 10])
  })

  it.each([
    ['otra fecha', { promisedOn: '2027-02-20', promisedTime: '17:30' }, 'Ahora la entrega es el 20 feb, 5:30 p.m.'],
    ['sin fecha', { promisedOn: null, promisedTime: null }, 'Ahora no tiene fecha de entrega.'],
    ['la misma', {}, null],
  ])('chocó porque alguien más la movió: dice en qué quedó (%s)', async (_caso, suya, dice) => {
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    guardado = { ...guardado, version: 9, ...suya }
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeEnabled())
    expect(ventana.getByText(['Este encargo cambió mientras lo tenías abierto.', dice].filter(Boolean).join(' '))).toBeInTheDocument()
    expect(ventana.getByLabelText('Día de entrega')).toHaveValue('2027-02-25')
  })

  it('mientras tanto llegó un cambio: dice el motivo del SERVIDOR y ya no deja guardarla aparte', async () => {
    const ventana = await abrirFecha()
    poner(ventana.getByLabelText('Día de entrega'), '2027-02-25')
    srv.moveWorkOrderDate.mockRejectedValueOnce(
      rechazo(409, 'WORK_ORDER_CHANGE_PENDING', 'Hay un cambio sin aprobar. Cambia la fecha en la cotización.'),
    )
    guardado = { ...CON_CAMBIO, version: 9 }
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    expect(await ventana.findByText(/Hay un cambio sin aprobar\. Cambia la fecha en la cotización\./)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Aprobado, con un cambio pendiente')).toBeInTheDocument())
    expect(ventana.getByLabelText('Día de entrega')).toHaveValue('2027-02-25')
    expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeDisabled()
  })
})

describe('Ficha · cancelar', () => {
  const abrirCancelar = async (ficha: FichaVista = MANDADA) => {
    await abrir(ficha)
    await deLasDemas('Cancelar encargo')
    return pregunta()
  }
  const motivo = (v: Awaited<ReturnType<typeof abrirCancelar>>) => v.getByLabelText('¿Por qué se cancela?')
  const confirmar = (v: Awaited<ReturnType<typeof abrirCancelar>>) => fireEvent.click(v.getByRole('button', { name: 'Cancelar encargo' }))

  it('dice lo que verá el cliente, pide el motivo y lo manda sin espacios de más', async () => {
    const ventana = await abrirCancelar()
    expect(ventana.getByText(/Tu cliente verá en su liga que se canceló/)).toBeInTheDocument()
    confirmar(ventana)
    expect(ventana.getByText('Escribe por qué se cancela.')).toBeInTheDocument()
    expect(motivo(ventana)).toHaveFocus()
    fireEvent.change(motivo(ventana), { target: { value: '   ' } })
    confirmar(ventana)
    expect(srv.cancelWorkOrder).not.toHaveBeenCalled()
    fireEvent.change(motivo(ventana), { target: { value: '  Ya no lo quiso ' } })
    confirmar(ventana)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.cancelWorkOrder.mock.calls).toEqual([['v1', 'e1', { expectedVersion: 5, reason: 'Ya no lo quiso' }]])
    expect(screen.getByText('Motivo: Ya no lo quiso')).toBeInTheDocument()
  })

  it('sin haberla mandado, el cliente no tiene liga: no se le promete nada', async () => {
    expect((await abrirCancelar(COTIZADA)).queryByText(/Tu cliente verá/)).toBeNull()
  })

  it('500 caracteres sí; 501 no, y dice cuántos lleva', async () => {
    const ventana = await abrirCancelar()
    fireEvent.change(motivo(ventana), { target: { value: 'a'.repeat(501) } })
    confirmar(ventana)
    expect(ventana.getByText('Usa hasta 500 caracteres. Llevas 501.')).toBeInTheDocument()
    expect(srv.cancelWorkOrder).not.toHaveBeenCalled()
    fireEvent.change(motivo(ventana), { target: { value: 'a'.repeat(500) } })
    confirmar(ventana)
    await waitFor(() => expect(srv.cancelWorkOrder).toHaveBeenCalled())
  })

  it('alguien lo cambió: el motivo escrito no se pierde', async () => {
    const ventana = await abrirCancelar()
    fireEvent.change(motivo(ventana), { target: { value: 'Ya no lo quiso' } })
    guardado = { ...guardado, version: 9 }
    confirmar(ventana)
    expect(await ventana.findByText(/Este encargo cambió mientras lo tenías abierto/)).toBeInTheDocument()
    expect(motivo(ventana)).toHaveValue('Ya no lo quiso')
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Cancelar encargo' })).toBeEnabled())
    confirmar(ventana)
    await waitFor(() => expect(srv.cancelWorkOrder.mock.lastCall![2]).toEqual({ expectedVersion: 9, reason: 'Ya no lo quiso' }))
  })

  it('el cliente la aprobó y se releyó detrás de la ventana: no se cancela sin decirlo, con esas palabras', async () => {
    const { cliente } = await abrir(MANDADA)
    await deLasDemas('Cancelar encargo')
    const ventana = await pregunta()
    fireEvent.change(motivo(ventana), { target: { value: 'Ya no lo quiso' } })
    await loCambiaron(cliente, { ...APROBADA, version: 9 })
    expect(await screen.findByText('Aprobado')).toBeInTheDocument()
    confirmar(ventana)
    expect(await ventana.findByText('No se canceló E-0142')).toBeInTheDocument()
    expect(
      await ventana.findByText('Este encargo cambió mientras lo tenías abierto. Pasó de «Por aprobar» a «Aprobado».'),
    ).toBeInTheDocument()
    expect(srv.cancelWorkOrder.mock.calls).toEqual([['v1', 'e1', { expectedVersion: 5, reason: 'Ya no lo quiso' }]])
    expect(guardado.status).toBe('ACCEPTED')
    expect(motivo(ventana)).toHaveValue('Ya no lo quiso')
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Cancelar encargo' })).toBeEnabled())
    confirmar(ventana)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.cancelWorkOrder.mock.lastCall![2]).toEqual({ expectedVersion: 9, reason: 'Ya no lo quiso' })
  })

  it('cambió y no se pudo leer en qué quedó: «Reintentar» ahí mismo, y hasta entonces no se cancela', async () => {
    const ventana = await abrirCancelar()
    fireEvent.change(motivo(ventana), { target: { value: 'Ya no lo quiso' } })
    guardado = { ...APROBADA, version: 9 }
    srv.getWorkOrder.mockRejectedValue(SIN_LECTURA)
    confirmar(ventana)
    const reintentar = await ventana.findByRole('button', { name: 'Reintentar' })
    expect(ventana.getByText('Este encargo cambió mientras lo tenías abierto.')).toBeInTheDocument()
    expect(ventana.getByRole('button', { name: 'Cancelar encargo' })).toBeDisabled()
    srv.getWorkOrder.mockImplementation(async () => guardado)
    fireEvent.click(reintentar)
    expect(await ventana.findByText(/Pasó de «Por aprobar» a «Aprobado»\./)).toBeInTheDocument()
    confirmar(ventana)
    await waitFor(() => expect(srv.cancelWorkOrder.mock.lastCall![2]).toEqual({ expectedVersion: 9, reason: 'Ya no lo quiso' }))
  })

  it('en duda y sin poder leerlo: «Reintentar» también adentro, y al cerrarla y abrirla el motivo sigue', async () => {
    const ventana = await abrirCancelar()
    fireEvent.change(motivo(ventana), { target: { value: 'Ya no lo quiso' } })
    srv.cancelWorkOrder.mockRejectedValueOnce(SIN_RED)
    srv.getWorkOrder.mockRejectedValue(SIN_LECTURA)
    confirmar(ventana)
    expect(await ventana.findByText('No sabemos si se canceló E-0142')).toBeInTheDocument()
    expect(ventana.getByText(/No pudimos actualizar este encargo/)).toBeInTheDocument()
    expect(ventana.getByRole('button', { name: 'Cancelar encargo' })).toBeDisabled()
    srv.getWorkOrder.mockImplementation(async () => guardado)
    fireEvent.click(ventana.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Cancelar encargo' })).toBeEnabled())
    expect(ventana.queryByRole('button', { name: 'Reintentar' })).toBeNull()
    fireEvent.click(ventana.getByRole('button', { name: 'Volver' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await deLasDemas('Cancelar encargo')
    const otra = await pregunta()
    expect(motivo(otra)).toHaveValue('Ya no lo quiso')
    expect(otra.queryByText(/No sabemos/)).toBeNull()
    confirmar(otra)
    await waitFor(() => expect(screen.getByText('Motivo: Ya no lo quiso')).toBeInTheDocument())
  })
  it('mover la fecha en duda y sin poder leerlo: «Reintentar» también adentro', async () => {
    await abrir(APROBADA)
    tocar('Cambiar fecha')
    const ventana = await pregunta()
    fireEvent.change(ventana.getByLabelText('Día de entrega'), { target: { value: '2027-02-25' } })
    srv.moveWorkOrderDate.mockRejectedValueOnce(SIN_RED)
    srv.getWorkOrder.mockRejectedValue(SIN_LECTURA)
    fireEvent.click(ventana.getByRole('button', { name: 'Guardar fecha' }))
    expect(await ventana.findByText('No sabemos si se cambió la entrega de E-0142')).toBeInTheDocument()
    srv.getWorkOrder.mockImplementation(async () => guardado)
    fireEvent.click(ventana.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(ventana.getByRole('button', { name: 'Guardar fecha' })).toBeEnabled())
    expect(ventana.getByLabelText('Día de entrega')).toHaveValue('2027-02-25')
  })

  it('🔴 con algo recibido antes de usar Avoqado, dice que eso se arregla aparte; sin eso, ni lo menciona', async () => {
    const ventana = await abrirCancelar(fichaConDinero.porAprobar)
    expect(ventana.getByText('Antes de usar Avoqado recibiste $200.00: eso lo arreglas aparte.')).toBeInTheDocument()
    cleanup()
    expect((await abrirCancelar()).queryByText(/Antes de usar Avoqado/)).toBeNull()
  })

  it.each([
    [
      'lo acaban de mandar a la terminal',
      rechazo(409, 'WORK_ORDER_AT_TERMINAL', 'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para cancelar.'),
      'Está esperando en la terminal. Toca «Quitar» para hacer este cambio.',
    ],
    [
      'lo mandaron a la terminal y no puede quitarlo',
      rechazo(409, 'WORK_ORDER_AT_TERMINAL', 'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para cancelar.'),
      'Ya está esperando en la terminal. Para quitarlo hace falta el permiso de cobrar. Pídeselo a tu gerente.',
      'work-orders:collect',
    ],
    [
      'le acaban de quitar el permiso',
      { response: { status: 403, data: { required: 'work-orders:manage', message: "Permission 'work-orders:manage' required" } } },
      'Para esto hace falta el permiso de administrar encargos. Pídeselo a tu gerente.',
    ],
  ])('🔴 %s: lo dice como se lee desde la ficha', async (_, no, texto, leFalta?: string) => {
    if (leFalta) h.sin.push(leFalta)
    const ventana = await abrirCancelar()
    fireEvent.change(motivo(ventana), { target: { value: 'Ya no lo quiso' } })
    srv.cancelWorkOrder.mockRejectedValueOnce(no)
    confirmar(ventana)
    expect(await ventana.findByText(texto)).toBeInTheDocument()
  })

  it('ya lo había cancelado alguien más: el motivo del SERVIDOR, y no se ofrece otra vez', async () => {
    const ventana = await abrirCancelar()
    fireEvent.change(motivo(ventana), { target: { value: 'Ya no lo quiso' } })
    srv.cancelWorkOrder.mockRejectedValueOnce(CERRADO)
    guardado = { ...guardado, version: 9, status: 'CANCELLED', cancelReason: 'Otro motivo' }
    confirmar(ventana)
    expect(await ventana.findByText(/Este encargo ya se entregó o se canceló/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Motivo: Otro motivo')).toBeInTheDocument())
    expect(motivo(ventana)).toHaveValue('Ya no lo quiso')
    expect(ventana.getByRole('button', { name: 'Cancelar encargo' })).toBeDisabled()
  })
})

describe('Ficha · mover una pieza', () => {
  const TRES = {
    ...APROBADA,
    items: [
      { id: 'i-mesa', title: 'Mesa', stageId: 's1', ready: false },
      { id: 'i-silla', title: 'Silla', stageId: 's2', ready: true },
      { id: 'i-banco', title: 'Banco', stageId: 'vieja', ready: false },
    ],
  }
  const renglon = (titulo: string) => region('Avance').getByText(titulo).closest('li')!
  const menu = (titulo: string) => within(renglon(titulo)).getByRole('button', { name: /^(Mover a: |Moviendo…$)/ })
  async function opcionesDe(titulo: string) {
    fireEvent.keyDown(menu(titulo), { key: 'Enter' })
    return (await screen.findAllByRole('menuitem')).map(o => o.textContent)
  }
  async function mover(titulo: string, a: string) {
    await opcionesDe(titulo)
    fireEvent.click(screen.getByRole('menuitem', { name: a }))
  }
  const ETAPA_ARCHIVADA = rechazo(409, 'WORK_ORDER_STAGE_ARCHIVED', 'Esa etapa ya no se usa. Elige otra.')

  it('a cualquier etapa que se usa o a «Listo», sin la de ahora; lo que está en «Listo» puede regresar', async () => {
    await abrir(TRES)
    expect(await opcionesDe('Mesa')).toEqual(['En taller', 'Listo'])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(await opcionesDe('Silla')).toEqual(['Por empezar', 'En taller'])
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    expect(await opcionesDe('Banco')).toEqual(['Por empezar', 'En taller', 'Listo'])
  })

  it('la mueve, lo dice con su folio y no le avisa a nadie', async () => {
    await abrir(TRES)
    await mover('Mesa', 'Listo')
    await waitFor(() => expect(renglon('Mesa')).toHaveTextContent('Listo'))
    expect(srv.moveWorkOrderItem.mock.calls).toEqual([['v1', 'e1', 'i-mesa', 'ready']])
    expect(region('Avance').getByText('2 de 3 en «Listo»')).toBeInTheDocument()
    expect(toast.mock.calls).toEqual([[{ title: 'E-0142: «Mesa» pasó a «Listo»', description: undefined }]])
    expect(document.body.textContent).not.toMatch(/le avisamos|se le avisó/i)
  })

  it('con todas en «Listo» ofrece avisarle; si una regresa, ya no', async () => {
    await abrir(APROBADA)
    await mover('Mesa', 'Listo')
    expect(await screen.findByRole('button', { name: /avisar/i })).toBeEnabled()
    await mover('Mesa', 'En taller')
    await waitFor(() => expect(screen.queryByRole('button', { name: /avisar/i })).toBeNull())
    expect(renglon('Mesa')).toHaveTextContent('En taller')
  })

  it('también con un cambio por aprobar: lo acordado se sigue trabajando', async () => {
    await abrir(CON_CAMBIO)
    await mover('Mesa', 'En taller')
    await waitFor(() => expect(renglon('Mesa')).toHaveTextContent('En taller'))
  })

  it('sin `:manage` se lee pero no se mueve', async () => {
    h.sin = ['work-orders:manage']
    await abrir(TRES)
    expect(renglon('Mesa')).toHaveTextContent('Por empezar')
    expect(screen.queryByRole('button', { name: /mover a/i })).toBeNull()
  })
  it.each(['DELIVERED', 'CANCELLED'] as const)('%s: se lee pero no se mueve', async status => {
    await abrir({ ...TRES, status })
    expect(renglon('Mesa')).toHaveTextContent('Por empezar')
    expect(screen.queryByRole('button', { name: /mover a/i })).toBeNull()
  })

  it('mientras va en camino lo dice en esa pieza, y no deja mover otra ni hacer nada más', async () => {
    const lenta = aplazada<FichaVista>()
    srv.moveWorkOrderItem.mockReturnValueOnce(lenta.promesa)
    await abrir(TRES)
    await mover('Mesa', 'En taller')
    await waitFor(() => expect(menu('Mesa')).toHaveTextContent('Moviendo…'))
    expect(menu('Mesa')).toBeDisabled()
    expect(menu('Silla')).toBeDisabled()
    expect(menu('Silla')).toHaveTextContent('Mover a')
    expect(boton('Más acciones')).toBeDisabled()
    await act(async () => lenta.contestar({ ...TRES, items: [{ ...TRES.items[0], stageId: 's2' }, ...TRES.items.slice(1)] }))
    await waitFor(() => expect(menu('Silla')).toBeEnabled())
  })

  it('mientras se hace otra cosa tampoco se mueve', async () => {
    const lenta = aplazada<FichaVista>()
    await abrir({ ...TRES, draft: cotizacion(2) })
    srv.sendWorkOrder.mockReturnValueOnce(lenta.promesa)
    tocar('Mandar el cambio')
    await waitFor(() => expect(menu('Mesa')).toBeDisabled())
    expect(menu('Mesa')).toHaveTextContent('Mover a')
    await act(async () => lenta.fallar(CERRADO))
  })

  it('dos veces la misma opción, con el menú desvaneciéndose, es una petición', async () => {
    simularAnimacionDeSalida('menu')
    await abrir(TRES)
    await opcionesDe('Mesa')
    const opcion = screen.getByRole('menuitem', { name: 'En taller' })
    fireEvent.keyDown(opcion, { key: 'Enter' })
    expect(opcion).toBeInTheDocument()
    fireEvent.keyDown(opcion, { key: 'Enter' })
    terminarAnimacion(screen.getByRole('menu'))
    await waitFor(() => expect(renglon('Mesa')).toHaveTextContent('En taller'))
    expect(srv.moveWorkOrderItem).toHaveBeenCalledTimes(1)
  })

  it('al terminar, el foco sigue en su botón: se puede volver a mover con el teclado', async () => {
    await abrir(TRES)
    menu('Mesa').focus()
    await mover('Mesa', 'En taller')
    await waitFor(() => expect(renglon('Mesa')).toHaveTextContent('En taller'))
    await waitFor(() => expect(menu('Mesa')).toHaveFocus())
  })

  it('la rechazan: dice por qué junto a esa pieza, que sigue donde estaba, y ya no ofrece la etapa que se archivó', async () => {
    await abrir(TRES)
    srv.moveWorkOrderItem.mockRejectedValueOnce(ETAPA_ARCHIVADA)
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, stages: AJUSTES.stages.slice(0, 1) })
    await mover('Mesa', 'En taller')
    const dicho = within(await within(renglon('Mesa')).findByRole('alert'))
    expect(dicho.getByText('No se movió «Mesa» de E-0142')).toBeInTheDocument()
    expect(dicho.getByText('Esa etapa ya no se usa. Elige otra.')).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(renglon('Mesa')).toHaveTextContent('Por empezar')
    await waitFor(() => expect(menu('Mesa')).toBeEnabled())
    expect(await opcionesDe('Mesa')).toEqual(['Listo'])
  })

  it('tras un rechazo, el foco espera a que se relea y regresa a su botón', async () => {
    await abrir(TRES)
    menu('Mesa').focus()
    srv.moveWorkOrderItem.mockRejectedValueOnce(ETAPA_ARCHIVADA)
    const lectura = aplazada<FichaVista>()
    srv.getWorkOrder.mockReturnValueOnce(lectura.promesa)
    await mover('Mesa', 'En taller')
    await within(renglon('Mesa')).findByRole('alert')
    expect(menu('Mesa')).toBeDisabled()
    expect(menu('Mesa')).not.toHaveFocus()
    await act(async () => lectura.contestar(TRES))
    await waitFor(() => expect(menu('Mesa')).toHaveFocus())
  })

  it('un aviso anterior se quita al mover otra', async () => {
    await abrir(TRES)
    srv.moveWorkOrderItem.mockRejectedValueOnce(ETAPA_ARCHIVADA)
    await mover('Mesa', 'En taller')
    await screen.findByRole('alert')
    await waitFor(() => expect(menu('Silla')).toBeEnabled())
    await mover('Silla', 'En taller')
    await waitFor(() => expect(renglon('Silla')).toHaveTextContent('En taller'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('lo que pasa después con otra cosa se dice arriba, no junto a la última que se movió', async () => {
    await abrir(APROBADA)
    await mover('Mesa', 'Listo')
    const avisar = await screen.findByRole('button', { name: /avisar/i })
    await waitFor(() => expect(avisar).toBeEnabled())
    guardado = APROBADA // alguien más la regresó
    const lectura = aplazada<FichaVista>()
    srv.getWorkOrder.mockReturnValueOnce(lectura.promesa)
    fireEvent.click(avisar)
    expect(await screen.findByRole('button', { name: 'Revisando…' })).toBeDisabled()
    expect(menu('Mesa')).toHaveTextContent('Mover a')
    await act(async () => lectura.contestar(guardado))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(within(renglon('Mesa')).queryByRole('alert')).toBeNull()
  })

  it('otro cambio la sacó del encargo: el motivo no se pierde aunque ya no haya renglón', async () => {
    await abrir(TRES)
    srv.moveWorkOrderItem.mockRejectedValueOnce(
      rechazo(404, 'WORK_ORDER_NOT_FOUND', 'Esa pieza ya no está en el encargo. Vuelve a abrirlo.'),
    )
    guardado = { ...TRES, version: 9, items: TRES.items.slice(1) }
    await mover('Mesa', 'En taller')
    await waitFor(() => expect(region('Avance').queryByText('Mesa')).toBeNull())
    expect((await aviso()).getByText('Esa pieza ya no está en el encargo. Vuelve a abrirlo.')).toBeInTheDocument()
  })

  it.each([
    ['En taller', 'Mesa'],
    ['Listo', 'Mesa'],
    ['En taller', 'Silla'],
  ])('sin respuesta, pero sí pasó a «%s»: lo averigua y sigue como si nada', async (a, titulo) => {
    await abrir(TRES)
    seLePierdeLaRespuestaA(srv.moveWorkOrderItem)
    await mover(titulo, a)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: `E-0142: «${titulo}» pasó a «${a}»` })))
    expect(renglon(titulo)).toHaveTextContent(a)
    expect(screen.queryByText(/No sabemos/)).toBeNull()
    expect(srv.moveWorkOrderItem).toHaveBeenCalledTimes(1)
  })

  it('sin respuesta y sigue donde estaba: dice que no se sabe, nunca que falló', async () => {
    await abrir(TRES)
    srv.moveWorkOrderItem.mockRejectedValueOnce(SIN_RED)
    await mover('Silla', 'En taller') // terminó en esa etapa: `stageId` ya es ése, pero sigue en «Listo»
    const dicho = within(await within(renglon('Silla')).findByRole('alert'))
    expect(dicho.getByText('No sabemos si se movió «Silla» de E-0142')).toBeInTheDocument()
    expect(dicho.getByText('Revisa aquí cómo quedó antes de repetirlo.')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/No se movió|Network/)
  })

  it('si ya se fue y la rechazan, un aviso flotante lo dice', async () => {
    const lenta = aplazada<FichaVista>()
    srv.moveWorkOrderItem.mockReturnValueOnce(lenta.promesa)
    const { router } = await abrir(TRES)
    await mover('Mesa', 'En taller')
    await waitFor(() => expect(srv.moveWorkOrderItem).toHaveBeenCalled())
    await act(() => router.navigate('/venues/demo/work-orders'))
    await act(async () => lenta.fallar(ETAPA_ARCHIVADA))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'No se movió «Mesa» de E-0142', description: 'Esa etapa ya no se usa. Elige otra.' }),
      ),
    )
  })
})

describe('Ficha · dinero y dudas: una sola vez y sin mentir', () => {
  it('dos toques en el mismo instante mandan una vez', async () => {
    await abrir()
    const mandar = boton('Mandar cotización')
    act(() => {
      mandar.click()
      mandar.click()
    })
    await ventanaDeMandar()
    expect(srv.sendWorkOrder).toHaveBeenCalledTimes(1)
  })
  it('y en una pregunta, también', async () => {
    await abrir(MANDADA)
    tocar('Aprobar por el cliente')
    const aprobar = (await pregunta()).getByRole('button', { name: 'Aprobar por el cliente' })
    act(() => {
      aprobar.click()
      aprobar.click()
    })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.approveWorkOrder).toHaveBeenCalledTimes(1)
  })

  it('mientras se manda dice qué espera y no deja hacer otra cosa', async () => {
    const lenta = aplazada<FichaVista>()
    srv.sendWorkOrder.mockReturnValueOnce(lenta.promesa)
    await abrir()
    tocar('Mandar cotización')
    expect(await screen.findByRole('button', { name: 'Preparando la liga…' })).toBeDisabled()
    expect(boton('Aprobar por el cliente')).toBeDisabled()
    expect(boton('Más acciones')).toBeDisabled()
    expect(screen.queryByRole('dialog')).toBeNull()
    await act(async () => lenta.contestar({ ...MANDADA, version: 6 }))
    await ventanaDeMandar()
  })

  it('una pregunta no se cierra a medias: ni «Cancelar» ni Escape', async () => {
    const lenta = aplazada<FichaVista>()
    srv.approveWorkOrder.mockReturnValueOnce(lenta.promesa)
    await abrir(MANDADA)
    tocar('Aprobar por el cliente')
    const ventana = await pregunta()
    fireEvent.click(ventana.getByRole('button', { name: 'Aprobar por el cliente' }))
    expect(await ventana.findByRole('button', { name: 'Aprobando…' })).toBeDisabled()
    expect(ventana.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await act(async () => lenta.contestar({ ...APROBADA, version: 6 }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  it('sin respuesta, pero sí entró: lo averigua leyendo el encargo y sigue como si nada', async () => {
    await abrir()
    seLePierdeLaRespuestaA(srv.sendWorkOrder)
    tocar('Mandar cotización')
    expect((await ventanaDeMandar()).getByRole('link', { name: 'Abrir WhatsApp' })).toBeInTheDocument()
    expect(screen.queryByText(/No sabemos/)).toBeNull()
    expect(srv.sendWorkOrder).toHaveBeenCalledTimes(1)
  })

  it('sin respuesta y sin rastro de que entrara: dice que no se sabe, nunca que falló', async () => {
    await abrir()
    srv.sendWorkOrder.mockRejectedValueOnce(SIN_RED)
    tocar('Mandar cotización')
    const dicho = await aviso()
    expect(dicho.getByText('No sabemos si se mandó E-0142')).toBeInTheDocument()
    expect(dicho.getByText('Revisa aquí cómo quedó antes de repetirlo.')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/No se mandó|Network/)
    await waitFor(() => expect(boton('Mandar cotización')).toBeEnabled())
  })

  // Codex r1, C6: «se ve hecha» no basta: pudo hacerla otra persona, y con otro importe.
  describe('sin respuesta, y al releer se ve hecha pero no por nosotros', () => {
    const enLaPregunta = async (nombre: string) => fireEvent.click((await pregunta()).getByRole('button', { name: nombre }))
    it.each<[string, FichaVista, keyof typeof srv, Partial<FichaVista>, () => Promise<unknown>, string]>([
      [
        'mandar: otra persona cambió el importe y mandó ese mismo número',
        COTIZADA,
        'sendWorkOrder',
        { version: 7, draft: null, pending: mandada(1, { pieces: [pieza('i-mesa', 'Mesa', 99_000)] }), link: LIGA },
        async () => tocar('Mandar cotización'),
        'No sabemos si se mandó E-0142',
      ],
      [
        'aprobar: otra persona la editó y la aprobó',
        MANDADA,
        'approveWorkOrder',
        { version: 8, status: 'ACCEPTED', pending: null, agreed: aprobada(1) },
        async () => {
          tocar('Aprobar por el cliente')
          await enLaPregunta('Aprobar por el cliente')
        },
        'No sabemos si se aprobó E-0142',
      ],
      [
        'quitar el cambio: otra persona lo quitó y además movió la fecha',
        CON_CAMBIO,
        'discardWorkOrderChange',
        { version: 7, pending: null, promisedOn: '2027-02-20' },
        async () => {
          await deLasDemas('Quitar el cambio')
          await enLaPregunta('Quitar el cambio')
        },
        'No sabemos si se quitó',
      ],
      [
        'hacer otra liga: la canceló, y la liga también cambió',
        MANDADA,
        'renewWorkOrderLink',
        { version: 6, status: 'CANCELLED', link: null },
        async () => {
          await deLasDemas('Hacer otra liga')
          await enLaPregunta('Hacer otra liga')
        },
        'No sabemos si',
      ],
    ])('%s: no se da por hecha', async (_caso, ficha, funcion, hoy, hacerlo, dice) => {
      await abrir(ficha)
      srv[funcion].mockImplementationOnce(async () => {
        guardado = { ...guardado, ...hoy }
        throw SIN_RED
      })
      await hacerlo()
      expect(await screen.findByText(new RegExp(`^${dice}`))).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).toBeNull() // ninguna ventana para pasarle una liga que no es la que leyó
      expect(toast).not.toHaveBeenCalled()
    })
  })

  it('sin respuesta y tampoco se puede leer: no se vuelve a ofrecer hasta leerlo', async () => {
    await abrir()
    srv.sendWorkOrder.mockRejectedValueOnce(SIN_RED)
    srv.getWorkOrder.mockRejectedValue(SIN_LECTURA)
    tocar('Mandar cotización')
    expect(await screen.findByText('No sabemos si se mandó E-0142')).toBeInTheDocument()
    expect(boton('Mandar cotización')).toBeDisabled()
    expect(boton('Más acciones')).toBeDisabled()
    srv.getWorkOrder.mockImplementation(async () => guardado)
    tocar('Reintentar')
    await waitFor(() => expect(boton('Mandar cotización')).toBeEnabled())
  })

  it('cancelar sin respuesta, pero sí entró: la ventana se cierra y se ve cancelado', async () => {
    await abrir(MANDADA)
    await deLasDemas('Cancelar encargo')
    const ventana = await pregunta()
    fireEvent.change(ventana.getByLabelText('¿Por qué se cancela?'), { target: { value: 'Ya no lo quiso' } })
    seLePierdeLaRespuestaA(srv.cancelWorkOrder)
    fireEvent.click(ventana.getByRole('button', { name: 'Cancelar encargo' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByText('Cancelado')).toBeInTheDocument()
  })

  it('un choque enseña su motivo y trae lo último', async () => {
    await abrir()
    srv.sendWorkOrder.mockRejectedValueOnce(CERRADO)
    guardado = { ...COTIZADA, version: 9, status: 'CANCELLED', cancelReason: 'Otro motivo' }
    tocar('Mandar cotización')
    const dicho = await aviso()
    expect(dicho.getByText('No se mandó E-0142')).toBeInTheDocument()
    expect(dicho.getByText('Este encargo ya se entregó o se canceló.')).toBeInTheDocument()
    expect(await screen.findByText('Motivo: Otro motivo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mandar cotización' })).toBeNull()
  })

  it('cambió la cuenta en este navegador: se titula como duda, con lo que dice el panel', async () => {
    await abrir()
    srv.sendWorkOrder.mockRejectedValueOnce(rechazo(503, 'GUARDADO_OTRA_SESION', common.guardado.OTRA_SESION))
    tocar('Mandar cotización')
    const dicho = await aviso()
    expect(dicho.getByText('No sabemos si se mandó E-0142')).toBeInTheDocument()
    expect(dicho.getByText(/^Cambió la cuenta en este navegador .* No sabemos si se guardó\.$/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/No se mandó/)
  })

  it('aprobar algo que cambió: se cierra la pregunta, porque ya no dice la verdad, y no se aprueba lo que no se leyó', async () => {
    await abrir(MANDADA)
    tocar('Aprobar por el cliente')
    guardado = { ...MANDADA, version: 9, draft: cotizacion(2) }
    fireEvent.click((await pregunta()).getByRole('button', { name: 'Aprobar por el cliente' }))
    expect(await screen.findByText(/Este encargo cambió mientras lo tenías abierto/)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(srv.approveWorkOrder.mock.calls).toEqual([['v1', 'e1', { expectedVersion: 5, quoteNumber: 1 }]])
    expect(await screen.findByRole('button', { name: 'Mandar la nueva' })).toBeEnabled()
  })

  it.each([
    ['se rechazó', CERRADO, 'No se mandó E-0142', 'Este encargo ya se entregó o se canceló.'],
    ['no contestó', SIN_RED, 'No sabemos si se mandó E-0142', 'Ábrelo y revisa cómo quedó antes de repetirlo.'],
  ])('si ya se fue y %s, un aviso flotante lo dice con el folio', async (_caso, error, title, description) => {
    const lenta = aplazada<FichaVista>()
    srv.sendWorkOrder.mockReturnValueOnce(lenta.promesa)
    const { router } = await abrir()
    tocar('Mandar cotización')
    await waitFor(() => expect(srv.sendWorkOrder).toHaveBeenCalled())
    await act(() => router.navigate('/venues/demo/work-orders'))
    await act(async () => lenta.fallar(error))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title, description })))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('si ya se fue y sí se mandó, avisa que falta pasarle la liga', async () => {
    const lenta = aplazada<FichaVista>()
    srv.sendWorkOrder.mockReturnValueOnce(lenta.promesa)
    const { router } = await abrir()
    tocar('Mandar cotización')
    await waitFor(() => expect(srv.sendWorkOrder).toHaveBeenCalled())
    await act(() => router.navigate('/venues/demo/work-orders'))
    await act(async () => lenta.contestar({ ...MANDADA, version: 6 }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'E-0142 ya se puede mandar', description: expect.stringMatching(/Falta pasarle la liga/) }),
      ),
    )
  })
})

describe('Ficha · el Cotizador', () => {
  it('«Editar» y «Renovar» lo abren con el mismo encargo', async () => {
    await abrir({ ...MANDADA, pending: mandada(1, { expired: true }) })
    tocar('Renovar')
    expect(await screen.findByText('Editando la 5')).toBeInTheDocument()
    tocar('Arnés: salir')
    expect(screen.queryByRole('dialog')).toBeNull()
    await deLasDemas('Editar')
    expect(await screen.findByText('Editando la 5')).toBeInTheDocument()
  })

  it('guardada y mandada: se cierra y sigue «Mandar», sin mandarla otra vez', async () => {
    await abrir()
    await deLasDemas('Editar')
    guardado = { ...MANDADA, version: 7 }
    h.guardada = guardado
    tocar('Arnés: guardada y mandada')
    expect((await ventanaDeMandar()).getByRole('link', { name: 'Abrir WhatsApp' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Cotizador' })).toBeNull()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
  })

  it('sólo guardada: se cierra y no agrega otro aviso', async () => {
    await abrir(MANDADA)
    await deLasDemas('Editar')
    h.guardada = { ...MANDADA, version: 6, draft: cotizacion(2) }
    tocar('Arnés: guardada')
    await reposo()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('Ficha · con dinero', () => {
  const { conDosAbonos, listoYPagado, entregadoQueDebe, entregadoYPagado, porAprobar } = fichaConDinero
  const encabezado = () => within(screen.getByRole('banner'))
  const botones = () =>
    encabezado()
      .getAllByRole('button')
      .map(b => b.textContent || b.getAttribute('aria-label'))
  const sin = (ficha: FichaVista, ...fuera: string[]) => ({ ...ficha, actions: ficha.actions!.filter(a => !fuera.includes(a)) })

  it('el bloque va entre la entrega y el avance', async () => {
    await abrir(conDosAbonos)
    const nombres = screen.getAllByRole('region').map(r => r.getAttribute('aria-label'))
    expect(nombres.slice(0, 3)).toEqual(['Entrega', 'Dinero', 'Avance'])
  })
  it('una ficha sin dinero (un SERVIDOR de antes) no lo menciona', async () => {
    await abrir(APROBADA)
    expect(screen.queryByRole('region', { name: 'Dinero' })).toBeNull()
    expect(screen.queryByText(/Falta|abono|Pagado|permiso/)).toBeNull()
    expect(botones()).toEqual(['Mandar liga', 'Cambiar fecha', 'Más acciones'])
  })
  it('antes de aprobar, lo que recibió antes de usar Avoqado', async () => {
    await abrir(porAprobar)
    expect(screen.getByText('Recibido antes de usar Avoqado').nextElementSibling).toHaveTextContent('$200.00')
  })

  it('lo que sigue va primero, y lo demás en «⋯»', async () => {
    await abrir(listoYPagado)
    expect(botones()).toEqual(['Entregar', 'Avisar que está listo', 'Más acciones'])
  })
  it('entregado que debe tiene con qué cobrarlo', async () => {
    await abrir(entregadoQueDebe)
    expect(botones()[0]).toBe('Anotar abono')
  })
  it('🔴 lo recibido antes nunca es un botón a la vista, aunque sea lo primero o lo único que haya', async () => {
    h.sin = ['work-orders:manage']
    const nada = { ...porAprobar, receivedBefore: undefined }
    await abrir({ ...nada, actions: ['RECEIVED_BEFORE', 'CANCEL'] })
    expect(botones()).toEqual(['Cancelar encargo', 'Más acciones'])
    cleanup()
    await abrir({ ...nada, actions: ['RECEIVED_BEFORE'] })
    expect(botones()).toEqual(['Más acciones'])
    await deLasDemas('Recibido antes de usar Avoqado')
    expect((await pregunta()).getByRole('textbox', { name: '¿Cuánto habías recibido?' })).toBeInTheDocument()
  })
  it('con una sola acción no sale un «⋯» vacío', async () => {
    h.sin = ['work-orders:manage']
    await abrir({ ...entregadoQueDebe, actions: ['COLLECT'] })
    expect(botones()).toEqual(['Anotar abono'])
  })
  it('entregado y pagado: «Deshacer entrega» no es lo que sigue, y no se pinta como si lo fuera', async () => {
    await abrir(entregadoYPagado)
    expect(botones()).toEqual(['Deshacer entrega', 'Más acciones'])
    expect(boton('Deshacer entrega')).not.toHaveClass('bg-primary')
  })

  describe('«Ver venta»', () => {
    const { conAdicional, canceladoConAlgo } = fichaConDinero
    const ventas = async () => {
      fireEvent.keyDown(boton('Más acciones'), { key: 'Enter' })
      return (await screen.findAllByRole('menuitem'))
        .filter(o => o.textContent!.startsWith('Ver venta'))
        .map(o => [o.textContent, o.getAttribute('href')])
    }
    it.each([
      ['entregado y pagado', entregadoYPagado],
      ['cancelado, con algo que se quedó el negocio', canceladoConAlgo],
      ['con su adicional todavía sin pagar', conAdicional],
    ])('%s: va en «⋯» y abre el detalle de su venta', async (_caso, ficha) => {
      await abrir(ficha)
      expect(await ventas()).toEqual([['Ver venta', '/venues/demo/orders/o1']])
    })
    it('con las dos cuentas pagadas, cada una con su folio', async () => {
      const accounts = conAdicional.money.accounts.map(c => ({ ...c, state: 'PAID' as const, remaining: 0 }))
      await abrir({ ...conAdicional, money: { ...conAdicional.money, remaining: 0, accounts } })
      expect(await ventas()).toEqual([
        ['Ver venta E-0142', '/venues/demo/orders/o1'],
        ['Ver venta E-0142-2', '/venues/demo/orders/o2'],
      ])
    })
    it('«Cancelar encargo» sigue siendo la última: la venta no va debajo de la que no tiene regreso', async () => {
      await abrir(conAdicional)
      await ventas()
      expect(
        screen
          .getAllByRole('menuitem')
          .map(o => o.textContent)
          .slice(-2),
      ).toEqual(['Ver venta', 'Cancelar encargo'])
    })
    it('sin ninguna pagada no sale: todavía no es una venta', async () => {
      await abrir(conDosAbonos)
      expect(await ventas()).toEqual([])
      cleanup()
      const accounts = [{ ...canceladoConAlgo.money.accounts[0], state: 'VOID' as const }]
      await abrir({ ...canceladoConAlgo, money: { ...canceladoConAlgo.money, accounts } })
      expect(screen.queryByRole('button', { name: 'Más acciones' })).toBeNull()
    })
    it('quien no puede ver ventas no la ve', async () => {
      h.sin = ['orders:read']
      await abrir(entregadoYPagado)
      expect(botones()).toEqual(['Deshacer entrega'])
    })
  })

  describe('lo que falta por permiso', () => {
    const explica = async (texto: string) => {
      const ventana = await pregunta()
      expect(ventana.getByText(texto)).toBeInTheDocument()
      expect(ventana.getAllByRole('button').map(b => b.textContent)).toEqual(['Cerrar']) // nada que aceptar
      fireEvent.click(ventana.getByRole('button', { name: 'Cerrar' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    }
    it('«Entregar» debiendo sin `:credit`: se queda y dice qué permiso hace falta', async () => {
      h.sin = ['work-orders:credit']
      const debe = { ...conDosAbonos, money: { ...conDosAbonos.money, remaining: 3000 } }
      await abrir(sin(debe, 'DELIVER_OWING', 'FORGIVE'))
      await deLasDemas('Entregar')
      await explica('Faltan $3,000.00. Para entregarlo así hace falta el permiso de entregar debiendo. Pídeselo a tu gerente.')
      expect(region('Dinero').getByText(/^Para perdonar lo que falta/)).toBeInTheDocument()
    })
    it('«Cancelar» con cuenta y sin `:refund`: se queda y dice qué permiso hace falta', async () => {
      h.sin = ['work-orders:refund']
      await abrir(sin(conDosAbonos, 'CANCEL_WITH_MONEY'))
      await deLasDemas('Cancelar encargo')
      await explica('Ya tiene abonos. Para cancelarlo así hace falta el permiso de devolver. Pídeselo a tu gerente.')
      expect(srv.cancelWorkOrder).not.toHaveBeenCalled()
    })
    it.each([
      ['Entregar', 'work-orders:credit'],
      ['Cancelar encargo', 'work-orders:refund'],
    ])('si el SERVIDOR ya deja «%s», no se explica nada aunque el panel recuerde que falta `%s`', async (accion, permiso) => {
      h.sin = [permiso]
      await abrir(conDosAbonos)
      await deLasDemas(accion)
      await reposo()
      expect(document.body).not.toHaveTextContent('permiso')
    })
    it('con el permiso, esas mismas acciones no explican nada', async () => {
      await abrir(conDosAbonos)
      await deLasDemas('Entregar')
      await reposo()
      expect(document.body).not.toHaveTextContent('permiso')
    })
  })
})

describe('Ficha · el historial', () => {
  let n = 0
  const paso = (action: string, by: string | null, data: Record<string, unknown> = {}) => ({
    id: `p${++n}`,
    action: `WORK_ORDER_${action}`,
    at: '2027-01-09T18:00:00.000Z',
    by,
    data,
  })
  const fechas = { before: { promisedOn: '2027-02-14', promisedTime: null }, after: { promisedOn: '2027-02-20', promisedTime: '17:30' } }

  it.each<[EventoDeEncargo, string, string?]>([
    [paso('CREATED', 'María', { quoteNumber: 1 }), 'María creó el encargo'],
    [paso('CREATED', null, { quoteNumber: 1 }), 'Se creó el encargo'],
    [paso('DRAFT_SAVED', 'María', { quoteNumber: 2 }), 'María guardó el borrador de la versión 2'],
    [paso('DRAFT_SAVED', null, { quoteNumber: 2 }), 'Se guardó el borrador de la versión 2'],
    [paso('QUOTE_SENT', 'María', { quoteNumber: 2 }), 'María mandó la versión 2'],
    [paso('QUOTE_SENT', null, { quoteNumber: 2 }), 'Se mandó la versión 2'],
    [paso('APPROVED', 'Cliente', { quoteNumber: 2, via: 'LINK', name: 'Ana' }), 'Ana aprobó la versión 2 desde la liga'],
    [paso('APPROVED', 'María', { quoteNumber: 2, via: 'STAFF' }), 'María aprobó la versión 2 por el cliente'],
    [paso('APPROVED', null, { quoteNumber: 2, via: 'STAFF' }), 'Se aprobó la versión 2 por el cliente'],
    [paso('CHANGE_DISCARDED', 'María', { quoteNumber: 2 }), 'María quitó la versión 2'],
    [paso('CHANGE_DISCARDED', 'María', { quoteNumber: 2, draftNumber: 3 }), 'María quitó la versión 2 y el borrador 3'],
    [paso('CHANGE_DISCARDED', null, { quoteNumber: 2, draftNumber: 3 }), 'Se quitó la versión 2 y el borrador 3'],
    [paso('DATE_CHANGED', 'María', fechas), 'María cambió la entrega: 14 feb → 20 feb, 5:30 p.m.'],
    [
      paso('DATE_CHANGED', null, { before: fechas.before, after: { promisedOn: null, promisedTime: null } }),
      'Cambió la entrega: 14 feb → sin fecha',
    ],
    [paso('LINK_RENEWED', 'María', { quoteNumber: 2 }), 'María hizo otra liga; la anterior dejó de abrir'],
    [paso('CANCELLED', 'María', { quoteNumber: 2 }), 'María canceló el encargo'],
    [paso('PHOTO_ADDED', 'María', { photoId: 'f1', piece: 'Mesa' }), 'María agregó una foto'],
    [paso('PHOTO_DELETED', null, { photoId: 'f1', piece: 'Mesa' }), 'Se quitó una foto'],
    [paso('PIECE_MOVED', 'María', { piece: 'Mesa', from: 'Por empezar', to: 'En taller' }), 'María la movió a «En taller»'],
    [paso('PIECE_MOVED', 'María', { piece: 'Mesa', from: 'En taller', to: null }), 'María la movió a «Listo»'],
    [paso('PIECE_MOVED', null, { piece: 'Mesa', from: null, to: 'En taller' }), 'Se movió a «En taller»'],
    [
      paso('PAYMENT_ADDED', 'María', { amount: 300, method: 'CASH', register: 'Caja principal' }),
      'María anotó un abono de $300.00',
      'Efectivo · Caja principal',
    ],
    [paso('PAYMENT_ADDED', null, { amount: 300, method: 'BANK_TRANSFER' }), 'Se anotó un abono de $300.00', 'Transferencia Bancaria'],
    [
      paso('REFUNDED', 'María', { amount: 100, method: 'CASH', register: 'Caja principal', dueOn: '2027-01-12' }),
      'María le regresó $100.00 al cliente',
      'Efectivo · Caja principal · Vence el 12 ene',
    ],
    [paso('REFUNDED', null, { amount: 100, method: 'CREDIT_CARD' }), 'Se le regresaron $100.00 al cliente', 'Tarjeta de Crédito'],
    [paso('PAYMENT_CORRECTED', 'María', { before: 1000, after: 100 }), 'María corrigió un abono: $1,000.00 → $100.00'],
    [
      paso('PAYMENT_CORRECTED', null, { before: 300, after: 0, dueOn: '2027-01-12' }),
      'Se corrigió un abono: $300.00 → $0.00',
      'Vence el 12 ene',
    ],
    [paso('STILL_OWED', 'María', { amount: 100 }), 'María dijo que todavía se deben los $100.00 que se regresaron'],
    [paso('STILL_OWED', null, { amount: 100, dueOn: '2027-01-12' }), 'Todavía se deben los $100.00 que se regresaron', 'Vence el 12 ene'],
    [paso('DELIVERED', 'María', { amount: 0, dueOn: null }), 'María entregó el encargo'],
    [paso('DELIVERED', null), 'Se entregó el encargo'],
    [paso('DELIVERED', 'María', { amount: 500, dueOn: '2027-01-12' }), 'María entregó el encargo debiendo $500.00', 'Vence el 12 ene'],
    [paso('DELIVERED', null, { amount: 500, dueOn: '2027-01-12' }), 'Se entregó el encargo debiendo $500.00'],
    [paso('DELIVERY_UNDONE', 'María'), 'María deshizo la entrega'],
    [paso('DELIVERY_UNDONE', null), 'Se deshizo la entrega'],
    [paso('FORGIVEN', 'María', { amount: 300, reason: 'Es de la casa' }), 'María perdonó $300.00. Motivo: Es de la casa'],
    [paso('FORGIVEN', null, { amount: 300, reason: 'Es de la casa' }), 'Se perdonaron $300.00. Motivo: Es de la casa'],
    [paso('CANCELLED', 'María', { keep: 200 }), 'María canceló el encargo y el negocio se quedó con $200.00'],
    [paso('CANCELLED', null, { keep: 200 }), 'Se canceló el encargo y el negocio se quedó con $200.00'],
    [paso('CANCELLED', 'María', { keep: 0 }), 'María canceló el encargo'],
    [paso('RECEIVED_BEFORE_SET', 'María', { before: 0, after: 200 }), 'María cambió lo recibido antes de usar Avoqado: $0.00 → $200.00'],
    [paso('RECEIVED_BEFORE_SET', null, { before: null, after: 200 }), 'Cambió lo recibido antes de usar Avoqado: $0.00 → $200.00'],
    [paso('SENT_TO_TERMINAL', 'María', { amount: 700 }), 'María lo mandó a la terminal por $700.00'],
    [paso('SENT_TO_TERMINAL', null, { amount: 700 }), 'Se mandó a la terminal por $700.00'],
    [paso('TERMINAL_REMOVED', 'María'), 'María lo quitó de la terminal'],
    [paso('TERMINAL_REMOVED', null), 'Se quitó de la terminal'],
    [paso('INVOICED_OUTSIDE', 'María', { folio: 'E-0142' }), 'María marcó E-0142 como facturada por tu contador'],
    [paso('INVOICED_OUTSIDE', null, { folio: 'E-0142-2' }), 'Se marcó E-0142-2 como facturada por tu contador'],
    [paso('INVOICED_OUTSIDE_UNDONE', 'María', { folio: 'E-0142' }), 'María le quitó a E-0142 la marca de facturada por tu contador'],
    [paso('INVOICED_OUTSIDE_UNDONE', null, { folio: 'E-0142' }), 'Se le quitó a E-0142 la marca de facturada por tu contador'],
    // En texto (un `Decimal` de la base) vale igual; si falta el importe que la frase dice, la genérica y nunca «$0.00».
    [paso('PAYMENT_ADDED', 'María', { amount: '300.50' }), 'María anotó un abono de $300.50'],
    [paso('PAYMENT_ADDED', 'María', { method: 'CASH' }), 'Hubo un cambio en el encargo', 'Efectivo'],
    [paso('PAYMENT_ADDED', 'María', { amount: 'algo' }), 'Hubo un cambio en el encargo'],
    [paso('REFUNDED', 'María', { amount: null }), 'Hubo un cambio en el encargo'],
    [paso('STILL_OWED', 'María'), 'Hubo un cambio en el encargo'],
    [paso('FORGIVEN', 'María', { reason: 'Es de la casa' }), 'Hubo un cambio en el encargo'],
    [paso('SENT_TO_TERMINAL', 'María'), 'Hubo un cambio en el encargo'],
    [paso('PAYMENT_CORRECTED', 'María', { before: 300 }), 'Hubo un cambio en el encargo'],
    [paso('PAYMENT_CORRECTED', 'María', { before: 300, after: null }), 'Hubo un cambio en el encargo'],
    [paso('PAYMENT_CORRECTED', 'María', { before: null, after: 100 }), 'Hubo un cambio en el encargo'],
    [paso('PAYMENT_CORRECTED', 'María', { before: '300', after: '0' }), 'María corrigió un abono: $300.00 → $0.00'],
    [paso('RECEIVED_BEFORE_SET', 'María', { after: 200 }), 'Hubo un cambio en el encargo'],
    [paso('DELIVERED', 'María', { amount: '0' }), 'María entregó el encargo'],
    [paso('DELIVERED', 'María', { amount: '500' }), 'María entregó el encargo debiendo $500.00'],
    [paso('CANCELLED', 'María', { keep: '0' }), 'María canceló el encargo'],
    [paso('CANCELLED', 'María', { keep: '200' }), 'María canceló el encargo y el negocio se quedó con $200.00'],
    [paso('ALGO_QUE_TODAVIA_NO_EXISTE', 'María'), 'Hubo un cambio en el encargo'],
    [paso('toString', 'María'), 'Hubo un cambio en el encargo'],
  ])('%j → «%s»', async (evento, frase, detalle) => {
    pasos = [evento]
    await abrir(APROBADA)
    const renglon = (await region('Historial').findByText(frase)).closest('li')!
    expect(renglon).toHaveTextContent(/9 ene 2027/)
    if (detalle) expect(renglon).toHaveTextContent(detalle)
    if (evento.data.piece) expect(renglon).toHaveTextContent('Mesa')
    expect(screen.getByRole('region', { name: 'Historial' }).textContent).not.toMatch(/WORK_ORDER|undefined|null|N\/A|{{/)
  })

  it('va de 50 en 50 y «Cargar más» trae los que siguen', async () => {
    pasos = Array.from({ length: 60 }, (_, i) => paso('DRAFT_SAVED', 'María', { quoteNumber: 60 - i }))
    await abrir()
    expect(await region('Historial').findAllByRole('listitem')).toHaveLength(50)
    expect(srv.getWorkOrderHistory).toHaveBeenLastCalledWith('v1', 'e1', { page: 1, pageSize: 50 })
    fireEvent.click(region('Historial').getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(region('Historial').getAllByRole('listitem')).toHaveLength(60))
    expect(srv.getWorkOrderHistory).toHaveBeenLastCalledWith('v1', 'e1', { page: 2, pageSize: 50 })
    expect(region('Historial').queryByRole('button', { name: 'Cargar más' })).toBeNull()
  })

  it('si entró otro paso entre una página y otra, el último no sale dos veces', async () => {
    pasos = Array.from({ length: 60 }, (_, i) => paso('DRAFT_SAVED', 'María', { quoteNumber: 60 - i }))
    await abrir()
    expect(await region('Historial').findAllByRole('listitem')).toHaveLength(50)
    pasos = [paso('QUOTE_SENT', 'María', { quoteNumber: 61 }), ...pasos]
    fireEvent.click(region('Historial').getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(region('Historial').getAllByRole('listitem').length).toBeGreaterThan(50))
    expect(region('Historial').getAllByText('María guardó el borrador de la versión 11')).toHaveLength(1)
    expect(region('Historial').getAllByRole('listitem')).toHaveLength(60)
  })

  it('si no carga, el resto de la ficha sigue y lo dice', async () => {
    srv.getWorkOrderHistory.mockRejectedValue(rechazo(500, '', ''))
    await abrir()
    expect(await region('Historial').findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(boton('Mandar cotización')).toBeEnabled()
  })
})

describe('Ficha · las fotos', () => {
  const foto = (id: string, previewUrl: string) => ({ id, itemId: 'i-mesa', clientKey: `llave-${id}`, previewUrl, locked: false })
  const conFotos = (...photos: FichaVista['photos']) =>
    encargo({ draft: cotizacion(1, { pieces: [{ ...MESA, photoIds: ['f1'] }] }), photos })
  const img = (n: number) => region('Fotos').getByRole('img', { name: `Foto ${n} de Mesa` })

  it('una foto vencida se vuelve a pedir una vez; si tampoco abre, queda un lugar neutro y no se pide sin fin', async () => {
    await abrir(conFotos(foto('f1', 'https://fotos.example.test/f1?v=1')))
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(1)
    guardado = conFotos(foto('f1', 'https://fotos.example.test/f1?v=2'))
    fireEvent.error(img(1))
    await waitFor(() => expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=2'))
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
    fireEvent.error(img(1))
    expect(await region('Fotos').findByText('No se pudo mostrar')).toBeInTheDocument()
    await reposo()
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
  })

  it('al volver a la pestaña se relee, y la que ya se ve no cambia de liga: no parpadea', async () => {
    await abrir(conFotos(foto('f1', 'https://fotos.example.test/f1?v=1')))
    guardado = conFotos(foto('f1', 'https://fotos.example.test/f1?v=2'), foto('f2', 'https://fotos.example.test/f2?v=2'))
    const antes = img(1)
    act(() => void window.dispatchEvent(new Event('visibilitychange')))
    await waitFor(() => expect(img(2)).toHaveAttribute('src', 'https://fotos.example.test/f2?v=2'))
    expect(img(1)).toBe(antes)
    expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=1')
  })

  it('la que sí abrió y vence más tarde tiene otra oportunidad', async () => {
    await abrir(conFotos(foto('f1', 'https://fotos.example.test/f1?v=1')))
    guardado = conFotos(foto('f1', 'https://fotos.example.test/f1?v=2'))
    fireEvent.error(img(1))
    await waitFor(() => expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=2'))
    fireEvent.load(img(1))
    guardado = conFotos(foto('f1', 'https://fotos.example.test/f1?v=3'))
    fireEvent.error(img(1))
    await waitFor(() => expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=3'))
  })

  it('la que ya se ve no cambia de liga con cada lectura; si después se vence, toma la que ya llegó sin pedir otra', async () => {
    const { cliente } = await abrir(conFotos(foto('f1', 'https://fotos.example.test/f1?v=1'), foto('f2', '')))
    await loCambiaron(cliente, conFotos(foto('f1', 'https://fotos.example.test/f1?v=2'), foto('f2', 'https://fotos.example.test/f2?v=2')))
    await waitFor(() => expect(img(2)).toHaveAttribute('src', 'https://fotos.example.test/f2?v=2')) // la que no tenía, sí
    expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=1')
    const van = srv.getWorkOrder.mock.calls.length
    fireEvent.error(img(1))
    expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=2')
    await reposo()
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(van)
  })

  it('dos que vencen juntas se piden una sola vez', async () => {
    const dos = (v: number) =>
      conFotos(foto('f1', `https://fotos.example.test/f1?v=${v}`), foto('f2', `https://fotos.example.test/f2?v=${v}`))
    await abrir(dos(1))
    guardado = dos(2)
    fireEvent.error(img(1))
    fireEvent.error(img(2))
    await waitFor(() => expect(img(2)).toHaveAttribute('src', 'https://fotos.example.test/f2?v=2'))
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
  })

  it('sin liga firmada: el lugar neutro desde el principio, sin pedir nada; y dice cuál ve el cliente', async () => {
    await abrir(conFotos(foto('f1', ''), foto('f2', 'https://fotos.example.test/f2')))
    expect(region('Fotos').getByText('No se pudo mostrar').closest('li')).toHaveTextContent('La verá tu cliente')
    expect(img(2).closest('li')).not.toHaveTextContent('tu cliente')
    await reposo()
    expect(srv.getWorkOrder).toHaveBeenCalledTimes(1)
  })
  it.each([
    ['mandada', { pending: mandada(1, { pieces: [{ ...MESA, photoIds: ['f1'] }] }) }],
    [
      'aprobada, con un borrador que no la lleva',
      { agreed: aprobada(1, { pieces: [{ ...MESA, photoIds: ['f1'] }] }), draft: cotizacion(2) },
    ],
  ])('%s: ya la ve', async (_caso, mas) => {
    await abrir(encargo({ ...mas, photos: [foto('f1', 'https://fotos.example.test/f1')] }))
    expect(img(1).closest('li')).toHaveTextContent('La ve tu cliente')
  })
})
