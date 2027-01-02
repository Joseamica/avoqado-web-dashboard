// El Cotizador cuando ya hay dinero de por medio, desde donde se abre: la lista o la ficha, que son las de verdad. Se fingen la sesión, los permisos y las
// funciones del servicio, con un SERVIDOR chico que cumple el contrato. Lo demás del Cotizador está en `CotizadorModal.test.tsx`. Textos reales de es/.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { guardados } from '@/api'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'
import paymentLinks from '@/locales/es/paymentLinks.json'
import workOrders from '@/locales/es/workOrders.json'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import { avisarDeGuardados, queSeMando } from '@/lib/avisosDeGuardado'
import type { Desenlace } from '@/lib/guardadoSeguro'
import type { AjustesVista, BorradorInput, CotizacionVista, CrearInput, FichaVista } from '@/types/workOrder'
import { fichaConDinero } from '../__fixtures__/fichaConDinero'

const srv = vi.hoisted(() => ({
  getWorkOrderSettings: vi.fn(),
  listWorkOrders: vi.fn(),
  getWorkOrder: vi.fn(),
  getWorkOrderHistory: vi.fn(),
  createWorkOrder: vi.fn(),
  saveWorkOrderDraft: vi.fn(),
  setReceivedBefore: vi.fn(),
  sendWorkOrder: vi.fn(),
  approveWorkOrder: vi.fn(),
  uploadWorkOrderPhoto: vi.fn(),
}))
const clientes = vi.hoisted(() => ({ getCustomers: vi.fn(), createCustomer: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
const h = vi.hoisted(() => ({ sin: [] as string[] }))
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), ...srv }))
vi.mock('@/services/customer.service', () => ({ default: clientes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }), toast }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !h.sin.includes(p), isLoading: false }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))

import WorkOrderDetailPage from '../WorkOrderDetailPage'
import WorkOrdersPage from '../WorkOrdersPage'

const AJUSTES: AjustesVista = {
  configured: true,
  enabled: true,
  hasLive: true,
  version: 3,
  preset: 'general',
  itemNoun: 'pieza',
  depositPercent: 30,
  markupPercent: 30,
  validityDays: 7,
  ivaTratamiento: 'IVA_16',
  terms: null,
  howToPay: null,
  contactPhone: null,
  satProductKey: null,
  satUnitKey: null,
  fields: [],
  stages: [{ id: 's1', name: 'En taller', position: 0, pieces: 1 }],
  presets: [],
}
const { porAprobar, sinCuenta, conDosAbonos, listoYPagado, perdonado, conAdicional, entregadoQueDebe, devueltoQueVuelveADeber } =
  fichaConDinero
/** Un borrador que nunca se ha mandado, de $1,000 y con $200 de antes de usar Avoqado. */
const sinMandar: FichaVista = { ...porAprobar, pending: null, draft: { ...porAprobar.pending, state: 'DRAFT', sentAt: null } }
/** Aprobado en $1,000, con $200 de antes de usar Avoqado y ningún abono. */
const conAntes: FichaVista = { ...sinCuenta, receivedBefore: 200, money: { ...sinCuenta.money, receivedBefore: 200, remaining: 800 } }

// ---------- El SERVIDOR chico ----------
let guardado: FichaVista | null
const rechazo = (status: number, code: string, message: string, details?: object) => ({
  response: { status, data: { code, message, details } },
})
const CAMBIO = rechazo(409, 'WORK_ORDER_CHANGED', 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.')
const BAJA_DE_LO_PAGADO = rechazo(409, 'WORK_ORDER_PRICE_BELOW_PAID', 'Ya recibiste $500. Devuelve $100 antes de bajar el precio.')
const YA_HAY_ABONO = rechazo(409, 'WORK_ORDER_HAS_PAYMENTS', 'Ya hay un abono: lo recibido antes ya no se cambia.')
const SIN_RED = new Error('Network Error')
const cotizacion = (d: BorradorInput, number: number): CotizacionVista => {
  const pieces = d.pieces.map((p, i) => {
    const lines = p.lines.map(l => ({ satProductKey: null, satUnitKey: null, ...l, amount: l.quantity * l.unitPrice }))
    return {
      itemId: p.itemId ?? `i${i + 1}`,
      title: p.title,
      fields: p.fields,
      photoIds: p.photoIds ?? [],
      lines,
      total: lines.reduce((s, l) => s + l.amount, 0),
    }
  })
  const nada = { sentAt: null, acceptedAt: null, acceptedVia: null, acceptedByName: null }
  return { ...nada, ...d, number, state: 'DRAFT', expired: false, total: pieces.reduce((s, p) => s + p.total, 0), pieces }
}
/** Lo que se escribe: sube la versión en uno, o choca. */
const conVersion = (expectedVersion: number, cambio: (f: FichaVista) => Partial<FichaVista>) => {
  if (expectedVersion !== guardado!.version) throw CAMBIO
  return (guardado = { ...guardado!, version: expectedVersion + 1, ...cambio(guardado!) })
}
/** Entra al SERVIDOR, pero la respuesta se pierde. */
function seLePierdeLaRespuestaA(funcion: (typeof srv)[keyof typeof srv]) {
  const deVerdad = funcion.getMockImplementation()!
  funcion.mockImplementationOnce(async (...a: unknown[]) => {
    await deVerdad(...a)
    throw SIN_RED
  })
}

function pintar(ruta: string, ficha: FichaVista | null) {
  guardado = ficha
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, payment, workOrders, paymentLinks } },
  })
  const router = createMemoryRouter(
    [
      { path: '/venues/demo/work-orders', element: <WorkOrdersPage /> },
      { path: '/venues/demo/work-orders/:workOrderId', element: <WorkOrderDetailPage /> },
    ],
    { initialEntries: [ruta] },
  )
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
        <BreadcrumbProvider>
          <RouterProvider router={router} />
        </BreadcrumbProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return router
}
const boton = (name: string | RegExp) => screen.getByRole('button', { name })
const tocar = (name: string | RegExp) => fireEvent.click(boton(name))
const escribir = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } })
const LO_DE_ANTES = 'Recibido antes de usar Avoqado'
const loDeAntes = () => screen.getByLabelText(LO_DE_ANTES)
const precio = () => screen.getByLabelText(/^Precio/)
const cotizador = () => within(screen.getByRole('dialog', { name: /cotización/i }))
/** Se cerró y se ve la ficha. */
const enLaFicha = async () => {
  await screen.findByRole('heading', { level: 1, name: 'E-0142' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Cotización|^Nueva/ })).toBeNull())
}
/** Se mandó: encima de la ficha queda la ventana para pasarle la liga. */
const seCerro = () => waitFor(() => expect(screen.queryByLabelText(LO_DE_ANTES)).toBeNull())
async function nueva() {
  const router = pintar('/venues/demo/work-orders', null)
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Nuevo encargo' })[0]).toBeEnabled())
  fireEvent.click(screen.getAllByRole('button', { name: 'Nuevo encargo' })[0])
  fireEvent.click(await screen.findByRole('button', { name: /Cliente Uno/ }))
  escribir(screen.getByLabelText('¿Qué es?'), 'Mesa')
  escribir(screen.getByLabelText('Concepto'), 'Hechura')
  escribir(precio(), '10000')
  return router
}
async function editar(ficha: FichaVista) {
  const router = pintar(`/venues/demo/work-orders/${ficha.id}`, ficha)
  await screen.findByRole('heading', { level: 1, name: 'E-0142' })
  fireEvent.keyDown(boton('Más acciones'), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Editar' }))
  await screen.findByRole('region', { name: 'Pieza 1' })
  return router
}
async function ponerFoto() {
  const files = [new File(['original'], 'original.jpg', { type: 'image/jpeg' })]
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files } })
  await screen.findByText('Se sube al guardar')
}
const alta = (n = 0): CrearInput => srv.createWorkOrder.mock.calls[n][1]
/** Cada `PUT /received-before`: `[versión, importe]`. */
const cambiosDeLoDeAntes = () => srv.setReceivedBefore.mock.calls.map(([, , { expectedVersion, amount }]) => [expectedVersion, amount])
/** El SERVIDOR ya no contesta una lectura; los 10 s que se le esperan pasan en el momento. */
function lasLecturasFallan(veces = Infinity) {
  let van = 0
  srv.getWorkOrder.mockImplementation(async () => {
    if (van++ < veces) throw SIN_RED
    return guardado
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T18:00:00Z') })
  h.sin = []
  guardado = null
  srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES })
  srv.listWorkOrders.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, counts: { today: 0, tomorrow: 0, overdue: 0 } })
  srv.getWorkOrderHistory.mockResolvedValue({ events: [], total: 0 })
  srv.getWorkOrder.mockImplementation(async () => guardado)
  // Con la misma llave contesta el que ya nació, con lo de entonces.
  srv.createWorkOrder.mockImplementation(
    async (_v, { draft, receivedBefore }: CrearInput) =>
      (guardado ??= { ...porAprobar, id: 'e1', version: 1, receivedBefore, pending: null, draft: cotizacion(draft, 1) }),
  )
  srv.saveWorkOrderDraft.mockImplementation(async (_v, _id, { expectedVersion, draft }) =>
    conVersion(expectedVersion, f => ({ draft: cotizacion(draft, f.draft?.number ?? 2) })),
  )
  srv.setReceivedBefore.mockImplementation(async (_v, _id, { expectedVersion, amount }) => {
    const tope = (guardado!.agreed ?? guardado!.draft ?? guardado!.pending)!.total
    if (amount > tope) throw rechazo(400, 'WORK_ORDER_AMOUNT', 'Es más que el total del encargo.', { suggested: tope })
    return conVersion(expectedVersion, () => ({ receivedBefore: amount || undefined }))
  })
  srv.sendWorkOrder.mockImplementation(async (_v, _id, version) =>
    conVersion(version, f => ({ link: 'https://pay.example.test/encargo/abc', pending: { ...f.draft!, state: 'SENT' }, draft: null })),
  )
  srv.approveWorkOrder.mockImplementation(async (_v, _id, { expectedVersion }) =>
    conVersion(expectedVersion, f => ({
      status: 'ACCEPTED',
      agreed: { ...(f.draft ?? f.pending)!, state: 'ACCEPTED' },
      pending: null,
      draft: null,
    })),
  )
  srv.uploadWorkOrderPhoto.mockImplementation(async (_v, _id, _item, _foto, clientKey) => ({ photoId: `foto-${clientKey}` }))
  clientes.getCustomers.mockResolvedValue({
    data: [{ id: 'c1', firstName: 'Cliente', lastName: 'Uno', email: null, phone: '+525500000001', active: true }],
    meta: { totalCount: 1, currentPage: 1, pageSize: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false },
  })
  vi.stubGlobal('createImageBitmap', async () => ({ width: 100, height: 80, close: () => undefined }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: () => undefined,
    drawImage: () => undefined,
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(cb => cb(new Blob(['redibujada'], { type: 'image/jpeg' })))
  URL.createObjectURL = () => 'blob:foto'
  URL.revokeObjectURL = () => undefined
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('al volver a la pestaña que ya estaba abierta, con el Cotizador a medio escribir', () => {
  const volver = async () => {
    vi.setSystemTime(Date.now() + 31_000)
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')))
  }

  it('🔴 lo escrito sigue, y si otra persona lo cambió se guarda contra lo que se abrió: avisa y no le pisa lo suyo', async () => {
    await editar(sinMandar)
    escribir(precio(), '2000')
    const { version } = guardado!
    const suyo = { ...guardado!, version: version + 1, draft: { ...guardado!.draft!, terms: 'Lo que escribió otra persona' } }
    guardado = suyo
    await volver()
    await waitFor(() => expect(srv.getWorkOrder).toHaveBeenCalledTimes(2))
    await act(async () => undefined)
    expect(precio()).toHaveValue('2000')
    tocar('Guardar borrador')
    expect(await cotizador().findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
    expect(srv.saveWorkOrderDraft.mock.calls.map(([, , { expectedVersion }]) => expectedVersion)).toEqual([version])
    expect(guardado).toBe(suyo)
    expect(precio()).toHaveValue('2000')
  })

  it('🔴 mientras tanto pagó: lo escrito sigue, y el aviso del precio ya cuenta con lo que pagó', async () => {
    await editar(sinCuenta)
    escribir(precio(), '400')
    const accounts = [{ ...conDosAbonos.money.accounts[0], total: 1000, remaining: 500, state: 'OPEN' as const }]
    guardado = { ...guardado!, money: { ...guardado!.money!, received: 500, remaining: 500, accounts } }
    await volver()
    expect(await cotizador().findByText(/^Ya recibiste \$500\.00/)).toBeInTheDocument()
    expect(precio()).toHaveValue('400')
  })

  it('uno nuevo: lo escrito y el cliente siguen', async () => {
    await nueva()
    await volver()
    await waitFor(() => expect(srv.listWorkOrders).toHaveBeenCalledTimes(2))
    expect(precio()).toHaveValue('10000')
    expect(screen.getByLabelText('¿Qué es?')).toHaveValue('Mesa')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(srv.createWorkOrder).toHaveBeenCalledTimes(1)
  })
})

describe('Recibido antes de usar Avoqado · al dar de alta', () => {
  it('🔴 sin permiso de devolver no sale, y no se manda', async () => {
    h.sin = ['work-orders:refund']
    await nueva()
    expect(screen.queryByLabelText(LO_DE_ANTES)).toBeNull()
    tocar('Guardar borrador')
    await enLaFicha()
    expect(Object.keys(alta())).toEqual(['altaKey', 'customerId', 'draft'])
  })

  it.each(['', '0'])('🔴 con «%s» no manda nada', async valor => {
    await nueva()
    escribir(loDeAntes(), valor)
    tocar('Guardar borrador')
    await enLaFicha()
    expect(Object.keys(alta())).toEqual(['altaKey', 'customerId', 'draft'])
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
  })

  it('🔴 lo escrito va en el alta, una sola vez, y la ficha lo enseña', async () => {
    await nueva()
    expect(cotizador().getByText(/^Para un trabajo que ya traías a medias\. No es un cobro ni una venta/)).toBeInTheDocument()
    escribir(loDeAntes(), '3,000')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(alta().receivedBefore).toBe(3000)
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
    expect(guardado!.receivedBefore).toBe(3000)
  })

  it.each([
    ['10000.01', 'Es más que el total del encargo. Anota $10,000.00 o menos.'],
    ['12.345', 'Escribe un importe con hasta 2 decimales.'],
  ])('🔴 «%s» lo dice junto al campo y no guarda', async (valor, texto) => {
    await nueva()
    escribir(loDeAntes(), valor)
    expect(loDeAntes()).toHaveAccessibleDescription(texto)
    tocar('Guardar y mandar')
    expect(loDeAntes()).toHaveFocus()
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
  })

  it('justo el total sí se puede: ya no faltaría nada', async () => {
    await nueva()
    escribir(loDeAntes(), '10000')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(alta().receivedBefore).toBe(10_000)
  })
})

describe('Recibido antes de usar Avoqado · la cifra que queda es la última que se escribió', () => {
  /** Se dio de alta con $300 y su foto no se subió. */
  async function faltaUnaFoto(accion = 'Guardar borrador') {
    await nueva()
    await ponerFoto()
    escribir(loDeAntes(), '300')
    srv.uploadWorkOrderPhoto.mockRejectedValueOnce(SIN_RED)
    tocar(accion)
    await screen.findByText(/^La cotización se guardó, pero faltó subir una foto\./)
    expect(guardado!.receivedBefore).toBe(300)
  }

  it('🔴 falló una foto, se corrige de $300 a $3,000 y se reintenta', async () => {
    await faltaUnaFoto()
    escribir(loDeAntes(), '3000')
    tocar('Reintentar la foto 1')
    await enLaFicha()
    expect(srv.createWorkOrder).toHaveBeenCalledTimes(1)
    expect(cambiosDeLoDeAntes()).toEqual([[1, 3000]])
    expect(guardado!.receivedBefore).toBe(3000)
  })

  it('🔴 lo mismo si iba a mandarla: se corrige, y mandar lo vuelve a tocar la persona', async () => {
    await faltaUnaFoto('Guardar y mandar')
    escribir(loDeAntes(), '3000')
    tocar('Reintentar la foto 1')
    expect(await screen.findByText('Se guardó. Revisa y toca «Guardar y mandar».')).toBeInTheDocument()
    expect(guardado!.receivedBefore).toBe(3000)
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    tocar('Guardar y mandar')
    await enLaFicha()
    expect(srv.sendWorkOrder.mock.calls).toEqual([['v1', 'e1', 2]])
    expect(cambiosDeLoDeAntes()).toHaveLength(1)
  })

  it('si no la cambió, al reintentar no la manda otra vez', async () => {
    await faltaUnaFoto()
    escribir(loDeAntes(), '300.00')
    tocar('Reintentar la foto 1')
    await enLaFicha()
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
  })

  it('🔴 vaciarlo lo quita: manda $0', async () => {
    await faltaUnaFoto()
    escribir(loDeAntes(), '')
    tocar('Reintentar la foto 1')
    await enLaFicha()
    expect(cambiosDeLoDeAntes()).toEqual([[1, 0]])
    expect(guardado!.receivedBefore).toBeUndefined()
  })

  it.each([
    ['sólo esa cifra', '10000', [[1, 3000]]],
    ['también el precio: primero el borrador, que es contra lo que se topa', '2999.50', [[2, 2999.5]]],
  ])('🔴 el alta se quedó sin respuesta y se corrigió %s: queda lo último', async (_caso, total, puts) => {
    await nueva()
    escribir(loDeAntes(), '300')
    seLePierdeLaRespuestaA(srv.createWorkOrder)
    tocar('Guardar borrador')
    await screen.findByText(/^No sabemos si se guardó/)
    escribir(precio(), total)
    escribir(loDeAntes(), String(puts[0][1]))
    tocar('Guardar borrador')
    await enLaFicha()
    expect(alta(1).altaKey).toBe(alta(0).altaKey)
    expect(cambiosDeLoDeAntes()).toEqual(puts)
    expect(guardado!.receivedBefore).toBe(puts[0][1])
  })

  it('al reabrir un borrador enseña lo que se recibió; sin tocarlo, no se manda', async () => {
    await editar(sinMandar)
    expect(loDeAntes()).toHaveValue('200')
    escribir(precio(), '1200')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(1)
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
  })

  it('🔴 en uno guardado: primero el borrador y luego esa cifra', async () => {
    await editar(sinMandar)
    escribir(precio(), '1200')
    escribir(loDeAntes(), '450')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(cambiosDeLoDeAntes()).toEqual([[8, 450]])
  })

  it('🔴 y si el borrador ya era justo ése, la cifra se manda igual', async () => {
    await editar(sinMandar)
    escribir(loDeAntes(), '450')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
    expect(cambiosDeLoDeAntes()).toEqual([[7, 450]])
  })

  it('bajar el total de lo que ya se recibió antes lo dice junto al campo', async () => {
    await editar(sinMandar)
    escribir(precio(), '150')
    expect(loDeAntes()).toHaveAccessibleDescription('Es más que el total del encargo. Anota $150.00 o menos.')
  })

  // Ya mandado o aprobado, guardar esa cifra dejaría además un cambio idéntico por mandar: ahí se corrige en la ficha.
  it.each([
    ['ya mandado y por aprobar', porAprobar],
    ['aprobado, todavía sin abonos', conAntes],
    ['con un abono', conDosAbonos],
    ['sin permiso de devolver', sinMandar],
    ['si el SERVIDOR no lo ofrece', { ...sinMandar, actions: ['CANCEL' as const] }],
  ])('🔴 %s no sale, y no se toca', async (caso, ficha) => {
    if (caso.startsWith('sin')) h.sin = ['work-orders:refund']
    await editar(ficha)
    expect(screen.queryByLabelText(LO_DE_ANTES)).toBeNull()
    escribir(precio(), '5000')
    tocar('Guardar borrador')
    await enLaFicha()
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
    expect(guardado!.receivedBefore).toBe(ficha.receivedBefore)
  })
})

describe('Recibido antes de usar Avoqado · cuando guardarlo falla', () => {
  const FALTO = 'La cotización se guardó, pero no lo que recibiste antes de usar Avoqado.'
  const FALTO_SABER = 'La cotización se guardó, pero no sabemos si quedó lo que recibiste antes de usar Avoqado.'
  const DUDA = new RegExp(`^${FALTO_SABER}`)
  const corregir = async (cuanto = '450') => {
    await editar(sinMandar)
    escribir(loDeAntes(), cuanto)
  }

  it.each([
    ['Guardar borrador', FALTO],
    ['Guardar y mandar', `${FALTO} No se mandó.`],
    ['Guardar y aprobar', `${FALTO} No se aprobó.`],
  ])('🔴 el SERVIDOR dice que no a «%s»: lo dice, no sigue, y no queda como guardado', async (accion, titulo) => {
    await corregir()
    // Alguien anotó un abono: eso no sube la versión.
    srv.setReceivedBefore.mockRejectedValueOnce(YA_HAY_ABONO)
    tocar(accion)
    const aviso = within((await screen.findByText(titulo)).closest<HTMLElement>('[role="alert"]')!)
    expect(aviso.getByText('Ya hay un abono: lo recibido antes ya no se cambia.')).toBeInTheDocument()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(srv.approveWorkOrder).not.toHaveBeenCalled()
    expect(loDeAntes()).toHaveValue('450')
    tocar('Cerrar')
    expect(await screen.findByText('¿Salir sin guardar?')).toBeInTheDocument()
  })

  it('🔴 se perdió la respuesta y sí había entrado: lo reconoce releyendo y sigue', async () => {
    await corregir()
    seLePierdeLaRespuestaA(srv.setReceivedBefore)
    tocar('Guardar y mandar')
    await seCerro()
    expect(srv.sendWorkOrder.mock.calls).toEqual([['v1', 'w1', 8]])
    expect(cambiosDeLoDeAntes()).toEqual([[7, 450]])
    expect(guardado!.receivedBefore).toBe(450)
  })

  it.each([
    ['Guardar borrador', '', 0],
    ['Guardar y mandar', ' No se mandó.', 1],
    ['Guardar y aprobar', ' No se aprobó.', 1],
  ])('🔴 no llegó, con «%s»: no sabe, no sigue y lo dice; al tocar otra vez sí queda', async (accion, ademas, despues) => {
    await corregir()
    srv.setReceivedBefore.mockRejectedValueOnce(SIN_RED)
    tocar(accion)
    const duda = `${FALTO_SABER}${ademas} Toca otra vez el mismo botón: no se anota dos veces.`
    expect(await screen.findByText(duda)).toBeInTheDocument()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(srv.approveWorkOrder).not.toHaveBeenCalled()
    tocar(accion)
    await seCerro()
    expect(guardado!.receivedBefore).toBe(450)
    expect(srv.sendWorkOrder.mock.calls.length + srv.approveWorkOrder.mock.calls.length).toBe(despues)
  })

  it('🔴 si ya se fue y el SERVIDOR no la acepta, el aviso dice por qué', async () => {
    await corregir()
    let rechazar!: (e: unknown) => void
    srv.setReceivedBefore.mockImplementationOnce(() => new Promise((_, no) => (rechazar = no)))
    tocar('Guardar y mandar')
    await waitFor(() => expect(srv.setReceivedBefore).toHaveBeenCalled())
    cleanup()
    await act(async () => rechazar(YA_HAY_ABONO))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0]).toMatchObject({
      title: 'La cotización de Ana (E-0142) se guardó, pero saliste antes de que terminara',
      description: 'Ya hay un abono: lo recibido antes ya no se cambia. Ábrela en Encargos para ver qué le falta.',
    })
  })

  describe('entró, pero ni la respuesta ni la lectura llegaron', () => {
    async function enDuda() {
      await corregir()
      seLePierdeLaRespuestaA(srv.setReceivedBefore)
      lasLecturasFallan()
      tocar('Guardar borrador')
      await screen.findByText(DUDA)
      expect(guardado!.receivedBefore).toBe(450)
    }
    const vuelveLaRed = () => srv.getWorkOrder.mockImplementation(async () => guardado)

    it('🔴 sigue sin poder leerse: sigue sin saberse, y no culpa a nadie', async () => {
      await enDuda()
      escribir(precio(), '2000')
      escribir(loDeAntes(), '500')
      await act(async () => tocar('Guardar borrador'))
      // El precio nuevo tampoco se ha guardado: aquí no se puede decir «la cotización se guardó».
      expect(await screen.findByText(/^No sabemos si se guardó\./)).toBeInTheDocument()
      expect(screen.queryByText(DUDA)).toBeNull()
      expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
      expect(screen.queryByText(/cambió|Alguien más/)).toBeNull()
      expect(loDeAntes()).toHaveValue('500')
    })

    it.each([
      ['sin cambiar nada', undefined, undefined, 450],
      ['con otra cifra', '500', undefined, 500],
      ['con otra cifra y otro precio', '500', '2000', 500],
      ['con otro precio', undefined, '2000', 450],
    ])('🔴 vuelve la red y se toca otra vez %s: queda lo último, y no culpa a nadie', async (_caso, cuanto, total, queda) => {
      await enDuda()
      vuelveLaRed()
      if (cuanto) escribir(loDeAntes(), cuanto)
      if (total) escribir(precio(), total)
      tocar('Guardar borrador')
      await enLaFicha()
      expect(guardado!.receivedBefore).toBe(queda)
      expect(guardado!.draft!.total).toBe(Number(total ?? 1000))
      expect(toast).toHaveBeenLastCalledWith({ title: 'Cotización guardada' })
    })

    it.each([
      ['sin cambiar nada', undefined],
      ['con otro precio', '2000'],
    ])('🔴 pero si mientras tanto otra persona puso otra cifra, al tocar otra vez %s no escribe encima', async (_caso, total) => {
      await enDuda()
      guardado = { ...guardado!, version: guardado!.version + 1, receivedBefore: 700 }
      vuelveLaRed()
      if (total) escribir(precio(), total)
      tocar('Guardar borrador')
      expect(await screen.findByRole('button', { name: 'Dejar esto y ver cómo quedó' })).toBeInTheDocument()
      expect(guardado!.receivedBefore).toBe(700)
      expect(guardado!.draft!.total).toBe(1000)
    })
  })

  it('🔴 otra persona lo cambió primero: no escribe encima, lo dice y deja verlo', async () => {
    await corregir()
    const deVerdad = srv.setReceivedBefore.getMockImplementation()!
    srv.setReceivedBefore.mockImplementationOnce(async (...a: unknown[]) => {
      guardado = { ...guardado!, version: guardado!.version + 1, receivedBefore: 700 }
      return deVerdad(...a)
    })
    tocar('Guardar borrador')
    expect(await screen.findByText(FALTO)).toBeInTheDocument()
    expect(screen.getByText('Alguien más cambió este encargo en ese momento. Revísalo antes de seguir.')).toBeInTheDocument()
    expect(guardado!.receivedBefore).toBe(700)
    tocar('Dejar esto y ver cómo quedó')
    await enLaFicha()
    expect(guardado!.receivedBefore).toBe(700)
  })

  /** Lo de otra persona: sube la versión. */
  const otraPersona = (cambio: Partial<FichaVista>) => (guardado = { ...guardado!, version: guardado!.version + 1, ...cambio })
  /** Lo de aquí entra, y antes de que conteste alguien más cambia algo: la respuesta ya trae lo suyo. */
  function seCuelaEn(funcion: (typeof srv)[keyof typeof srv], cambio: Partial<FichaVista>) {
    const deVerdad = funcion.getMockImplementation()!
    funcion.mockImplementationOnce(async (...a: unknown[]) => {
      await deVerdad(...a)
      return otraPersona(cambio)
    })
  }
  const faltaLaFoto = async (accion: string) => {
    await ponerFoto()
    srv.uploadWorkOrderPhoto.mockRejectedValueOnce(SIN_RED)
    tocar(accion)
    await screen.findByText(/^La cotización se guardó, pero faltó subir una foto\./)
  }

  it('🔴 sólo cambió el precio, se perdió la respuesta y otra persona corrigió la cifra: por más que toque, no se la pisa', async () => {
    await editar(sinMandar)
    escribir(precio(), '1200')
    seLePierdeLaRespuestaA(srv.saveWorkOrderDraft)
    tocar('Guardar borrador')
    await screen.findByText(/^No sabemos si se guardó\./)
    otraPersona({ receivedBefore: 500 })
    for (let toque = 2; toque <= 4; toque++) {
      await act(async () => tocar('Guardar borrador'))
      expect(await screen.findByText(FALTO)).toBeInTheDocument()
      expect(screen.getByText('Alguien más cambió este encargo en ese momento. Revísalo antes de seguir.')).toBeInTheDocument()
    }
    // Ni cambiando otra vez el precio: eso sí se guarda, la cifra no.
    escribir(precio(), '1300')
    await act(async () => tocar('Guardar y mandar'))
    expect(await screen.findByText(`${FALTO} No se mandó.`)).toBeInTheDocument()
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(guardado!.receivedBefore).toBe(500)
  })

  it.each([
    ['la había escrito', '300'],
    ['la dejó vacía', ''],
  ])('🔴 ni en un alta que se quedó sin respuesta (%s)', async (_caso, escrita) => {
    await nueva()
    escribir(loDeAntes(), escrita)
    seLePierdeLaRespuestaA(srv.createWorkOrder)
    tocar('Guardar borrador')
    await screen.findByText(/^No sabemos si se guardó/)
    otraPersona({ receivedBefore: 500 })
    for (let toque = 2; toque <= 3; toque++) {
      await act(async () => tocar('Guardar borrador'))
      expect(await screen.findByText(FALTO)).toBeInTheDocument()
    }
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
    expect(guardado!.receivedBefore).toBe(500)
  })

  it('🔴 ni si la cambió mientras se guardaba el borrador', async () => {
    await corregir()
    escribir(precio(), '1200')
    seCuelaEn(srv.saveWorkOrderDraft, { receivedBefore: 700 })
    for (let toque = 1; toque <= 2; toque++) {
      await act(async () => tocar('Guardar borrador'))
      expect(await screen.findByText(FALTO)).toBeInTheDocument()
    }
    expect(srv.setReceivedBefore).not.toHaveBeenCalled()
    expect(guardado!.receivedBefore).toBe(700)
    tocar('Dejar esto y ver cómo quedó')
    await enLaFicha()
  })

  it('🔴 ni si la cambió justo después de guardarse la de aquí, y una foto dejó la ventana abierta', async () => {
    await corregir()
    seCuelaEn(srv.setReceivedBefore, { receivedBefore: 700 })
    await faltaLaFoto('Guardar borrador')
    tocar('Reintentar la foto 1')
    expect(await screen.findByText(FALTO)).toBeInTheDocument()
    expect(srv.setReceivedBefore).toHaveBeenCalledTimes(1)
    expect(guardado!.receivedBefore).toBe(700)
  })

  it('🔴 ni se manda lo que otra persona tocó mientras se guardaban las fotos elegidas', async () => {
    await editar(sinMandar)
    await ponerFoto()
    fireEvent.click(screen.getByRole('switch', { name: /cliente/ }))
    seCuelaEn(srv.saveWorkOrderDraft, { promisedOn: '2027-01-30' })
    tocar('Guardar y mandar')
    await enLaFicha()
    expect(within(await screen.findByRole('alert')).getByText('Se guardó, pero no se mandó')).toBeInTheDocument()
    expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(1)
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
  })

  it('🔴 y lo que otra persona tocó tampoco se manda en el segundo intento, aunque en medio fallara una foto', async () => {
    await editar(sinMandar)
    escribir(precio(), '1200')
    seCuelaEn(srv.saveWorkOrderDraft, { promisedOn: '2027-01-30' })
    await faltaLaFoto('Guardar y mandar')
    tocar('Reintentar la foto 1')
    await enLaFicha()
    const aviso = within(await screen.findByRole('alert'))
    expect(aviso.getByText('Se guardó, pero no se mandó')).toBeInTheDocument()
    expect(aviso.getByText('Alguien más cambió este encargo en ese momento. Revísalo antes de seguir.')).toBeInTheDocument()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
  })
})

describe('El IVA con un abono', () => {
  const NO_SE_CAMBIA = 'Ya hay un abono: el IVA no se cambia.'
  const tasas = () => within(screen.getByRole('radiogroup', { name: 'IVA' })).getAllByRole('radio')

  it.each([
    ['con abonos', conDosAbonos],
    ['aunque ya se haya regresado completo', regresado()],
  ])('🔴 %s: se ve la tasa, no se cambia y dice por qué', async (_caso, ficha) => {
    await editar(ficha)
    expect(tasas().map(r => r.hasAttribute('disabled'))).toEqual([true, true, true, true])
    expect(screen.getByRole('radio', { name: '16 %' })).toBeChecked()
    expect(screen.getByRole('radiogroup', { name: 'IVA' })).toHaveAccessibleDescription(NO_SE_CAMBIA)
  })

  it.each([
    ['sin abonos', sinCuenta],
    ['sólo con lo de antes de usar Avoqado', conAntes],
  ])('%s se puede cambiar', async (_caso, ficha) => {
    await editar(ficha)
    expect(tasas().every(r => !r.hasAttribute('disabled'))).toBe(true)
    expect(screen.queryByText(NO_SE_CAMBIA)).toBeNull()
  })

  it('🔴 si el borrador se había guardado con otra, abre con la aprobada: con la otra ya no se podría guardar', async () => {
    await editar({ ...conDosAbonos, draft: { ...conDosAbonos.agreed, number: 2, state: 'DRAFT', ivaTratamiento: 'IVA_0' } })
    expect(screen.getByRole('radio', { name: '16 %' })).toBeChecked()
    tocar('Guardar borrador')
    await enLaFicha()
    expect(srv.saveWorkOrderDraft.mock.calls[0][2].draft.ivaTratamiento).toBe('IVA_16')
  })
})

/** Un abono de $300 que se regresó entero: se volvió a deber todo. */
function regresado(): FichaVista {
  const [r1, p1] = devueltoQueVuelveADeber.money.movements
  const { money } = devueltoQueVuelveADeber
  return {
    ...devueltoQueVuelveADeber,
    money: { ...money, received: 0, remaining: 1000, movements: [r1, { ...p1, amount: 300, enteredAmount: 300, refundable: 0 }] },
  }
}

describe('Cambiar el precio con dinero recibido', () => {
  const SIGUE = 'Hasta que tu cliente lo apruebe, sigue en $1,000.00.'
  const PAGADO = 'Este encargo ya está pagado: su precio ya no baja. Si le vas a regresar dinero, hazlo en «Dinero» y quita este cambio.'
  const NO_MENOR = 'El precio no puede ser menor que los $200.00 que recibiste antes de usar Avoqado.'
  const pagadoConAntes = structuredClone({ ...entregadoQueDebe, status: 'ACCEPTED' as const })
  Object.assign(pagadoConAntes.money, { received: 800, remaining: 0 })
  Object.assign(pagadoConAntes.money.accounts[0], { state: 'PAID', remaining: 0 })
  /** Valía más: se le regresó lo que abonó y el precio bajó a lo recibido antes. */
  const enCeros = structuredClone({ ...pagadoConAntes, receivedBefore: 1000 })
  Object.assign(enCeros.money, { received: 0, receivedBefore: 1000 })
  Object.assign(enCeros.money.accounts[0], { state: 'VOID', total: 0 })
  const avisos = () => screen.queryByTestId('cotizador-precio')

  it.each<[string, FichaVista, string, string[]]>([
    ['sube', conDosAbonos, '3000', ['La diferencia de $2,000.00 se suma a lo que falta.', SIGUE]],
    ['sube, sólo con lo de antes', conAntes, '1500.50', ['La diferencia de $500.50 se suma a lo que falta.', SIGUE]],
    ['sube y ya está pagado', listoYPagado, '3000', ['Se abre un adicional por la diferencia.', SIGUE]],
    ['sube y su cuenta había quedado en $0', enCeros, '3000', ['Se abre un adicional por la diferencia.', SIGUE]],
    ['sube y ya se le había perdonado algo', perdonado, '3000', ['Se abre un adicional por la diferencia.', SIGUE]],
    [
      'sube otra vez, con el adicional abierto',
      conAdicional,
      '1700',
      ['La diferencia de $200.00 se suma a lo que falta.', 'Hasta que tu cliente lo apruebe, sigue en $1,500.00.'],
    ],
    ['baja, y cabe en lo que falta', conDosAbonos, '600', [SIGUE]],
    ['baja justo a lo recibido', conDosAbonos, '500', [SIGUE]],
    ['baja de lo recibido', conDosAbonos, '400', ['Ya recibiste $500.00. Devuelve $100.00 antes de bajar el precio.']],
    [
      'baja de lo recibido, contando lo de antes',
      { ...entregadoQueDebe, status: 'ACCEPTED' },
      '400',
      ['Ya recibiste $500.00. Devuelve $100.00 antes de bajar el precio.'],
    ],
    [
      'baja de lo que se había recibido antes',
      conAntes,
      '150',
      ['Corrige primero lo recibido antes de usar Avoqado, en su ficha, en «Dinero».'],
    ],
    // Con un abono, lo de antes ya no se corrige: «Corrige primero…» mandaría a hacer algo que no se puede.
    ['baja de lo que se había recibido antes, ya con un abono', { ...entregadoQueDebe, status: 'ACCEPTED' }, '150', [NO_MENOR]],
    ['baja de lo que se había recibido antes, y lo demás ya está pagado', pagadoConAntes, '150', [NO_MENOR]],
    ['baja justo a lo que se había recibido antes, y lo demás ya está pagado', pagadoConAntes, '200', [PAGADO]],
    ['baja y ya está pagado', listoYPagado, '800', [PAGADO]],
    ['baja y ya está pagado, perdonando una parte', perdonado, '900', [PAGADO]],
    ['baja justo lo que vale el adicional', conAdicional, '1000', ['Ya recibiste $1,200.00. Devuelve $200.00 antes de bajar el precio.']],
    ['baja más de lo que vale el adicional: lo demás ya está pagado', conAdicional, '999', [PAGADO]],
  ])('🔴 %s', async (_caso, ficha, total, textos) => {
    await editar(ficha)
    expect(avisos()).toBeNull()
    escribir(precio(), total)
    expect([...avisos()!.children].map(p => p.textContent)).toEqual(textos)
    escribir(precio(), String(ficha.money!.agreed))
    expect(avisos()).toBeNull()
  })

  it.each<[string, FichaVista, string]>([
    ['aprobado, sin nada recibido', sinCuenta, '3000'],
    ['sin aprobar, que no trae las cifras', porAprobar, '3000'],
    ['un SERVIDOR de antes, que no las manda', { ...conDosAbonos, money: undefined }, '3000'],
    // $0.01 no lo acepta el SERVIDOR, y lo dice él.
    ['sube $0.01', conDosAbonos, '1000.01'],
    ['baja $0.01', conDosAbonos, '999.99'],
    ['faltaría $0.01', conDosAbonos, '500.01'],
  ])('🔴 %s: no dice nada', async (_caso, ficha, total) => {
    await editar(ficha)
    escribir(precio(), total)
    expect(avisos()).toBeNull()
  })

  it('mientras se borra el precio para escribir otro, no dice nada', async () => {
    await editar(conDosAbonos)
    escribir(precio(), '')
    expect(avisos()).toBeNull()
  })

  it('🔴 sólo avisa: el «no» es del SERVIDOR', async () => {
    await editar(conDosAbonos)
    escribir(precio(), '400')
    tocar('Guardar y mandar')
    await waitFor(() => expect(srv.sendWorkOrder).toHaveBeenCalledTimes(1))
  })
})

describe('Se guardó, pero no se mandó', () => {
  const motivo = async () => within(await screen.findByRole('alert'))

  it.each([
    [
      'Guardar y mandar',
      'sendWorkOrder',
      BAJA_DE_LO_PAGADO,
      'Se guardó, pero no se mandó',
      'Ya recibiste $500. Devuelve $100 antes de bajar el precio.',
    ],
    [
      'Guardar y aprobar',
      'approveWorkOrder',
      BAJA_DE_LO_PAGADO,
      'Se guardó, pero no se aprobó',
      'Ya recibiste $500. Devuelve $100 antes de bajar el precio.',
    ],
    ['Guardar y mandar', 'sendWorkOrder', SIN_RED, 'Se guardó, pero no sabemos si se mandó', 'Revisa aquí cómo quedó antes de repetirlo.'],
  ] as const)(
    '🔴 «%s» (%s): el motivo se queda en la ficha, y no en un mensaje que se va',
    async (accion, cual, error, titulo, detalle) => {
      await editar(conDosAbonos)
      escribir(precio(), '400')
      srv[cual].mockRejectedValueOnce(error)
      tocar(accion)
      await enLaFicha()
      expect((await motivo()).getByText(titulo)).toBeInTheDocument()
      expect((await motivo()).getByText(detalle)).toBeInTheDocument()
      expect(toast).not.toHaveBeenCalled()
      // Lo aprobado sigue igual, y el borrador se queda.
      expect(guardado!.money!.agreed).toBe(1000)
      expect(guardado!.draft!.total).toBe(400)
      // Se va con lo siguiente que haga.
      fireEvent.keyDown(boton('Más acciones'), { key: 'Enter' })
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Editar' }))
      await screen.findByRole('region', { name: 'Pieza 1' })
      expect(screen.queryByText(detalle)).toBeNull()
    },
  )

  it.each([
    ['Está esperando en la terminal. Toca «Quitar» para hacer este cambio.', []],
    ['Ya está esperando en la terminal. Para quitarlo hace falta el permiso de cobrar. Pídeselo a tu gerente.', ['work-orders:collect']],
  ])('en todo encargo aprobado, aunque no se haya recibido nada: «%s»', async (dice, leFalta) => {
    h.sin.push(...leFalta)
    await editar(sinCuenta)
    escribir(precio(), '1200')
    srv.approveWorkOrder.mockRejectedValueOnce(
      rechazo(
        409,
        'WORK_ORDER_AT_TERMINAL',
        'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para aprobar el cambio.',
      ),
    )
    tocar('Guardar y aprobar')
    await enLaFicha()
    expect((await motivo()).getByText(dice)).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
  })

  it('🔴 desde la lista, en uno nuevo: también se queda en su ficha, y al recargar ya no sale', async () => {
    const router = await nueva()
    escribir(loDeAntes(), '300')
    srv.sendWorkOrder.mockRejectedValueOnce(rechazo(409, 'X', 'Corrige primero lo recibido antes de usar Avoqado.'))
    tocar('Guardar y mandar')
    await enLaFicha()
    expect((await motivo()).getByText('Se guardó, pero no se mandó')).toBeInTheDocument()
    expect((await motivo()).getByText('Corrige primero lo recibido antes de usar Avoqado.')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
    expect(router.state.location.state).toBeNull() // lo que lee una recarga
  })
})

describe('Aprobar por el cliente · cuánto falta después', () => {
  const cambioA = (ficha: FichaVista, total: number): FichaVista => ({
    ...ficha,
    draft: {
      ...(ficha.agreed ?? ficha.pending)!,
      number: 2,
      state: 'DRAFT',
      total,
      pieces: [{ ...(ficha.agreed ?? ficha.pending)!.pieces[0], total }],
    },
  })
  const centavos = { ...cambioA(conDosAbonos, 2.2), money: { ...conDosAbonos.money!, agreed: 2.3, received: 2.2, remaining: 0.1 } }
  async function preguntar(ficha: FichaVista) {
    pintar(`/venues/demo/work-orders/${ficha.id}`, ficha)
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar por el cliente' }))
    return within(await screen.findByRole('alertdialog'))
  }

  it.each<[string, FichaVista, string]>([
    ['sube', cambioA(conDosAbonos, 3000), 'Después de aprobarla falta $2,500.00.'],
    ['baja', cambioA(conDosAbonos, 600), 'Después de aprobarla falta $100.00.'],
    ['baja justo a lo recibido', cambioA(conDosAbonos, 500), 'Después de aprobarla ya no debe nada.'],
    // 0.1 + 2.2 − 2.3 no da cero en JavaScript: diría «falta $0.00».
    ['con centavos, justo a lo recibido', centavos, 'Después de aprobarla ya no debe nada.'],
    ['sube y ya estaba pagado', cambioA(listoYPagado, 1500.1), 'Después de aprobarla falta $500.10.'],
    ['se le había perdonado algo', cambioA(perdonado, 1200), 'Después de aprobarla falta $200.00.'],
    ['la primera vez, con algo recibido antes', porAprobar, 'Después de aprobarla falta $800.00.'],
  ])('🔴 %s', async (_caso, ficha, texto) => {
    expect((await preguntar(ficha)).getByText(texto)).toBeInTheDocument()
  })

  it.each<[string, FichaVista]>([
    ['el SERVIDOR no manda las cifras', { ...cambioA(conDosAbonos, 3000), money: undefined }],
    ['la primera vez, sin nada recibido', { ...porAprobar, receivedBefore: undefined }],
    ['baja de lo recibido: el SERVIDOR dirá que no', cambioA(conDosAbonos, 400)],
    ['sube $0.01', cambioA(conDosAbonos, 1000.01)],
    ['baja $0.01', cambioA(conDosAbonos, 999.99)],
    ['faltaría $0.01', cambioA(conDosAbonos, 500.01)],
    ['la primera vez, y faltaría $0.01', { ...porAprobar, receivedBefore: 999.99 }],
  ])('🔴 %s: no dice nada', async (_caso, ficha) => {
    expect((await preguntar(ficha)).queryByText(/Después de aprobarla/)).toBeNull()
  })
})

// El de verdad, no uno fingido: lo que aquí se finge es que el guardado seguro avise que no supo en qué quedó.
describe('El aviso general de lo que se quedó sin respuesta', () => {
  type Aviso = { title: string; onOpenChange?: (abierto: boolean) => void }
  const aLaVista = new Set<Aviso>()
  const rojos = () => [...aLaVista].map(a => a.title).filter(titulo => titulo.startsWith('No sabemos'))
  let avisar: (d: Desenlace) => void
  let van = 0
  beforeAll(async () => {
    await i18next.init({ lng: 'es', defaultNS: 'common', interpolation: { escapeValue: false }, resources: { es: { common } } })
    const alSaberse = vi.spyOn(guardados, 'alSaberse')
    avisarDeGuardados()
    avisar = alSaberse.mock.lastCall![0]
  })
  beforeEach(() => void toast.mockImplementation((a: Aviso) => (aLaVista.add(a), { dismiss: () => void aLaVista.delete(a) })))
  afterEach(() => {
    aLaVista.forEach(a => a.onOpenChange?.(false)) // si no, el siguiente diría «2 cambios»
    aLaVista.clear()
  })

  /** La respuesta no llega y nadie sabe en qué quedó. `entro`: el SERVIDOR sí lo hizo. */
  function seQuedaEnDuda(funcion: (typeof srv)[keyof typeof srv], entro: boolean) {
    const deVerdad = funcion.getMockImplementation()!
    funcion.mockImplementationOnce(async (...a: unknown[]) => {
      if (entro) await deVerdad(...a)
      const config = { method: 'put', url: '/encargo', data: JSON.stringify(a[a.length - 1]), headers: new AxiosHeaders() }
      const error = new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)
      avisar({ tipo: 'sin-saber', enPantalla: true, numero: `n${++van}`, desde: Date.now(), que: queSeMando(error) })
      throw error
    })
  }
  const guardarEnDuda = async (funcion: (typeof srv)[keyof typeof srv], entro: boolean) => {
    seQuedaEnDuda(funcion, entro)
    await act(async () => tocar('Guardar borrador'))
    await screen.findByText(/^No sabemos si se guardó/)
  }

  it.each([
    ['sí había entrado', true],
    ['no había llegado', false],
  ])('🔴 el borrador %s: al tocar otra vez queda lo que se ve, y el aviso se quita', async (_caso, entro) => {
    await editar(sinMandar)
    escribir(precio(), '1200')
    await guardarEnDuda(srv.saveWorkOrderDraft, entro)
    expect(rojos()).toEqual([expect.stringMatching(/^No sabemos si tu cambio se guardó/)])
    tocar('Guardar borrador')
    await enLaFicha()
    expect(guardado!.draft!.total).toBe(1200)
    expect(rojos()).toEqual([])
  })

  it('🔴 dos seguidos sin respuesta, con precios distintos: se quitan los dos', async () => {
    await editar(sinMandar)
    escribir(precio(), '1200')
    await guardarEnDuda(srv.saveWorkOrderDraft, false)
    escribir(precio(), '1300')
    await guardarEnDuda(srv.saveWorkOrderDraft, true)
    expect(rojos()).toEqual([expect.stringMatching(/^No sabemos si 2 cambios se guardaron/)])
    tocar('Guardar borrador')
    await enLaFicha()
    expect(rojos()).toEqual([])
  })

  it('🔴 un alta: al repetirla contesta la que ya nació, y el aviso se quita', async () => {
    await nueva()
    await guardarEnDuda(srv.createWorkOrder, true)
    expect(rojos()).toHaveLength(1)
    tocar('Guardar borrador')
    await enLaFicha()
    expect(rojos()).toEqual([])
  })

  it('🔴 lo que hay allá no es lo de aquí: sigue sin saberse, y el aviso se queda', async () => {
    await editar(sinMandar)
    escribir(precio(), '1200')
    await guardarEnDuda(srv.saveWorkOrderDraft, false)
    guardado = { ...guardado!, version: guardado!.version + 1, draft: { ...guardado!.draft!, terms: 'De otra persona' } }
    await act(async () => tocar('Guardar borrador'))
    await screen.findByRole('button', { name: 'Dejar esto y ver cómo quedó' })
    expect(rojos()).toHaveLength(1)
  })
})
