// El Cotizador completo: lo que la persona ve y lo que se manda. Se fingen la sesión, los permisos, las funciones del servicio (con un SERVIDOR chico que
// guarda y contesta como el de verdad) y el dibujo de las fotos, que jsdom no trae. Textos reales de es/.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { useState, type ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import common from '@/locales/es/common.json'
import paymentLinks from '@/locales/es/paymentLinks.json'
import workOrders from '@/locales/es/workOrders.json'
import { useWorkOrderDetail, workOrderKeys } from '@/hooks/use-work-orders'
import type { AjustesVista, BorradorInput, CotizacionVista, CrearInput, FichaVista } from '@/types/workOrder'

const srv = vi.hoisted(() => ({
  getWorkOrderSettings: vi.fn(),
  createWorkOrder: vi.fn(),
  saveWorkOrderDraft: vi.fn(),
  sendWorkOrder: vi.fn(),
  approveWorkOrder: vi.fn(),
  uploadWorkOrderPhoto: vi.fn(),
  deleteWorkOrderPhoto: vi.fn(),
  getWorkOrder: vi.fn(),
}))
const clientes = vi.hoisted(() => ({ getCustomers: vi.fn(), createCustomer: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
const permisos = vi.hoisted(() => ({ can: vi.fn() }))
vi.mock('@/services/workOrder.service', async original => ({ ...(await original<object>()), ...srv }))
vi.mock('@/services/customer.service', () => ({ default: clientes }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }), toast }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: permisos.can, isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))

import { CotizadorModal } from './CotizadorModal'

const AJUSTES: AjustesVista = {
  configured: true,
  enabled: true,
  hasLive: true,
  version: 3,
  preset: 'general',
  itemNoun: 'pieza',
  depositPercent: 50,
  markupPercent: 30,
  validityDays: 7,
  ivaTratamiento: 'IVA_16',
  terms: 'Sin cambios después de aprobar.',
  howToPay: null,
  contactPhone: null,
  satProductKey: null,
  satUnitKey: null,
  fields: [
    { key: 'medidas', label: 'Medidas', visibleToCustomer: true },
    { key: 'color', label: 'Color', visibleToCustomer: false },
  ],
  stages: [],
  presets: [],
}
const CLIENTE = { id: 'c1', firstName: 'Cliente', lastName: 'Uno', email: 'uno@example.test', phone: '+525500000001', active: true }
const OTRO = { ...CLIENTE, id: 'c2', lastName: 'Dos', email: 'dos@example.test', phone: '+525500000002' }

// ---------- El SERVIDOR chico ----------
let guardado: FichaVista | null
let piezas = 0
const centavos = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
/** `antes`: la versión anterior. Los costos que no vienen se quedan como estaban; `lines: []` los quita. */
function cotizacion(d: BorradorInput, mas: Partial<CotizacionVista> = {}, antes?: CotizacionVista | null): CotizacionVista {
  const pieces = d.pieces.map(p => {
    const lines = p.lines.map(l => ({ satProductKey: null, satUnitKey: null, ...l, amount: centavos(l.quantity * l.unitPrice) }))
    const costs = p.costs ?? (p.itemId && antes?.pieces.find(a => a.itemId === p.itemId)?.costs)
    return {
      itemId: p.itemId ?? `i${++piezas}`,
      title: p.title,
      fields: p.fields.filter(f => f.value.trim()),
      photoIds: p.photoIds ?? [],
      lines,
      total: lines.reduce((s, l) => s + l.amount, 0),
      ...(costs && costs.lines.length > 0 && { costs }),
    }
  })
  return {
    number: 1,
    state: 'DRAFT',
    expired: false,
    ivaTratamiento: d.ivaTratamiento,
    total: pieces.reduce((s, p) => s + p.total, 0),
    depositAmount: d.depositAmount,
    validUntil: d.validUntil,
    promisedOn: d.promisedOn,
    promisedTime: d.promisedTime,
    terms: d.terms,
    sentAt: null,
    acceptedAt: null,
    acceptedVia: null,
    acceptedByName: null,
    pieces,
    ...mas,
  }
}
const encargo = (mas: Partial<FichaVista> = {}): FichaVista => ({
  id: 'e1',
  folio: 'E-0142',
  status: 'QUOTED',
  version: 1,
  createdAt: '2026-12-29T18:00:00.000Z',
  customer: { id: 'c1', name: 'Cliente Uno', phone: '+525500000001' },
  seller: null,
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
  costsVisible: true,
  ...mas,
})
const rechazo = (status: number, code: string, message: string) => ({ response: { status, data: { code, message } } })
const CAMBIO = rechazo(409, 'WORK_ORDER_CHANGED', 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.')
const SIN_RED = new Error('Network Error')
/** Entró otra persona en este navegador: así lo contesta `guardadoSeguro`. */
const OTRA_SESION = rechazo(503, 'GUARDADO_OTRA_SESION', common.guardado.OTRA_SESION)
/** Contesta cuando la prueba lo diga. */
function aplazada<T>() {
  let contestar!: (v: T) => void
  let fallar!: (e: unknown) => void
  const promesa = new Promise<T>((si, no) => ((contestar = si), (fallar = no)))
  return { promesa, contestar, fallar }
}

const BORRADOR: BorradorInput = {
  ivaTratamiento: 'IVA_16',
  pieces: [
    {
      itemId: 'i-a',
      title: 'Mesa',
      fields: [{ key: 'medidas', label: 'Medidas', value: '60 cm', visibleToCustomer: true }],
      lines: [{ concept: 'Hechura', quantity: 1, unitPrice: 10_000, satProductKey: null, satUnitKey: null }],
      costs: { markupPercent: 30, lines: [{ concept: 'Material', quantity: 5, unit: 'g', unitCost: 1000, extraPercent: 10 }] },
      photoIds: [],
    },
  ],
  depositAmount: 4000,
  validUntil: '2027-01-02',
  promisedOn: '2027-02-14',
  promisedTime: '17:30',
  terms: 'Lo acordado.',
}
const con = (cambio: Partial<BorradorInput>) => ({ ...BORRADOR, ...cambio })
const pieza = (cambio: Partial<BorradorInput['pieces'][number]>) => con({ pieces: [{ ...BORRADOR.pieces[0], ...cambio }] })

let cliente: QueryClient
type Props = Parameters<typeof CotizadorModal>[0]
let onClose: Mock<Props['onClose']>
let onGuardada: Mock<Props['onGuardada']>
function pintar(ficha: FichaVista | null = null, loAbre?: ReactElement) {
  guardado = ficha
  const i18n = i18next.createInstance()
  void i18n.use(initReactI18next).init({
    lng: 'es',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    resources: { es: { common, workOrders, paymentLinks } },
  })
  cliente = new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })
  onClose = vi.fn()
  onGuardada = vi.fn()
  const router = createMemoryRouter([
    { path: '/', element: loAbre ?? <CotizadorModal venueId="v1" ficha={ficha} open onClose={onClose} onGuardada={onGuardada} /> },
    { path: '/otra', element: <p>Otra página</p> },
  ])
  const vista = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={cliente}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { ...vista, router }
}
const region = (n = 1) => screen.getByRole('region', { name: `Pieza ${n}` })
const enPieza = (n = 1) => within(region(n))
const renglon = (n = 1, p = 1) => within(enPieza(p).getByRole('group', { name: `Renglón ${n}` }))
const costo = (n = 1, p = 1) => within(enPieza(p).getByRole('group', { name: `Costo ${n}` }))
const foto = (n = 1, p = 1) => within(enPieza(p).getByRole('group', { name: `Foto ${n}` }))
const escribir = (campo: HTMLElement, value: string) => fireEvent.change(campo, { target: { value } })
const boton = (name: string | RegExp) => screen.getByRole('button', { name })
const tocar = (name: string | RegExp) => fireEvent.click(boton(name))
const enLaPregunta = async () => within(await screen.findByRole('alertdialog'))
const precio = (n = 1, p = 1) => renglon(n, p).getByLabelText(/^Precio/)
const anticipo = () => screen.getByLabelText('Anticipo')
const total = () => screen.getByTestId('cotizador-total')
const entrega = () => screen.getByLabelText('Día de entrega (opcional)')
const vigencia = () => screen.getByLabelText('Vigente hasta')

async function abrir(ficha: FichaVista | null = null) {
  const vista = pintar(ficha)
  await screen.findByRole('region', { name: 'Pieza 1' })
  return vista
}
const elegirCliente = async (nombre = /Cliente Uno/) => fireEvent.click(await screen.findByRole('button', { name: nombre }))
/** Lo mínimo para poder guardar. */
async function llenar(valor = '1000') {
  await elegirCliente()
  escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa')
  escribir(renglon().getByLabelText('Concepto'), 'Hechura')
  if (valor) escribir(precio(), valor)
}
/** 5 g a $1,000 con 10 % extra: $5,500 de costo, $8,294 con 30 % de ganancia e IVA. */
function ponerCosto() {
  fireEvent.click(enPieza().getByRole('button', { name: 'Agregar costo' }))
  escribir(costo().getByLabelText('Concepto'), 'Material')
  escribir(costo().getByLabelText('Cantidad'), '5')
  escribir(costo().getByLabelText('Unidad'), 'g')
  escribir(costo().getByLabelText('Costo por unidad'), '1000')
  escribir(costo().getByLabelText('Extra (%)'), '10')
}
function elegirArchivos(p: number, ...nombres: string[]) {
  const files = nombres.map(nombre => new File(['original'], nombre, { type: 'image/jpeg' }))
  fireEvent.change(region(p).querySelector('input[type="file"]')!, { target: { files } })
}
const cuantasFotos = (p = 1) => enPieza(p).queryAllByRole('group', { name: /^Foto/ }).length
async function ponerFoto(p = 1) {
  const antes = cuantasFotos(p)
  elegirArchivos(p, 'original.jpg')
  await waitFor(() => expect(cuantasFotos(p)).toBe(antes + 1))
  await waitFor(() => expect(enPieza(p).queryByText('Preparando…')).toBeNull())
}
const alta = (): CrearInput => srv.createWorkOrder.mock.lastCall![1]
const edicion = (n = 0): { expectedVersion: number; draft: BorradorInput } => srv.saveWorkOrderDraft.mock.calls[n][2]
const termino = () => waitFor(() => expect(onGuardada).toHaveBeenCalled())
/** Entra al SERVIDOR, pero la respuesta se pierde. */
function seLePierdeLaRespuestaA(funcion: Mock<(...a: unknown[]) => Promise<FichaVista>>) {
  const deVerdad = funcion.getMockImplementation()!
  funcion.mockImplementationOnce(async (...a: unknown[]) => {
    await deVerdad(...a)
    throw SIN_RED
  })
}
/** Ya no contesta nada, y los 10 s que se le espera a una lectura pasan en el momento. */
function seQuedaMudo() {
  srv.getWorkOrder.mockImplementation(() => new Promise(() => undefined))
  const { setTimeout: deVerdad } = globalThis
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number, ...a: unknown[]) => deVerdad(f, ms === 10_000 ? 0 : ms, ...a))
}
/** Los ajustes cambian con el Cotizador abierto. */
async function cambianLosAjustes(cambio: Partial<AjustesVista>) {
  srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, ...cambio })
  await act(async () => {
    cliente.setQueryData(workOrderKeys.settings('v1'), { available: true, ...AJUSTES, ...cambio })
    await new Promise(listo => setTimeout(listo)) // TanStack avisa en el siguiente turno
  })
}

beforeEach(() => {
  // En la sucursal todavía es 29 de diciembre; en UTC ya es 30.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T04:00:00Z') })
  piezas = 0
  guardado = null
  permisos.can.mockReturnValue(true)
  srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES })
  // Con la misma llave contesta el que ya nació, sin tocarlo.
  srv.createWorkOrder.mockImplementation(async (_v, { draft }: CrearInput) => (guardado ??= encargo({ draft: cotizacion(draft) })))
  srv.saveWorkOrderDraft.mockImplementation(async (_v, _id, { expectedVersion, draft }) => {
    if (expectedVersion !== guardado!.version) throw CAMBIO
    const { draft: antes, pending, agreed } = guardado!
    const nueva = cotizacion(draft, { number: antes?.number ?? 2 }, antes ?? pending ?? agreed)
    return (guardado = { ...guardado!, version: expectedVersion + 1, draft: nueva })
  })
  srv.sendWorkOrder.mockImplementation(async (_v, _id, version) => {
    if (version !== guardado!.version) throw CAMBIO
    return (guardado = { ...guardado!, version: version + 1, pending: { ...guardado!.draft!, state: 'SENT' }, draft: null })
  })
  srv.approveWorkOrder.mockImplementation(async (_v, _id, { expectedVersion }) => {
    if (expectedVersion !== guardado!.version) throw CAMBIO
    return (guardado = { ...guardado!, version: expectedVersion + 1, status: 'ACCEPTED', agreed: guardado!.draft, draft: null })
  })
  srv.uploadWorkOrderPhoto.mockImplementation(async (_v, _id, _item, _foto, clientKey) => ({ photoId: `foto-${clientKey}` }))
  srv.getWorkOrder.mockImplementation(async () => guardado)
  clientes.getCustomers.mockResolvedValue({
    data: [CLIENTE, OTRO],
    meta: { totalCount: 2, currentPage: 1, pageSize: 20, totalPages: 1, hasNextPage: false, hasPrevPage: false },
  })
  // El dibujo: lo que sale del lienzo se distingue de lo que entró.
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

describe('Cotizador · el precio y la ganancia', () => {
  it('con un renglón de cantidad 1, el costo llena el precio y sale en el total y el anticipo', async () => {
    await abrir()
    ponerCosto()
    expect(precio()).toHaveValue('8294.00')
    expect(total()).toHaveTextContent('$8,294.00')
    expect(screen.getByLabelText('Anticipo')).toHaveValue('4147.00')
    expect(enPieza().getByText('Ganancia: $1,650.00 (30 % sobre el costo)')).toBeInTheDocument()
  })

  it('sin costos no enseña ganancia', async () => {
    await abrir()
    escribir(precio(), '1000')
    expect(total()).toHaveTextContent('$1,000.00')
    expect(enPieza().queryByText(/^Ganancia:/)).toBeNull()
    expect(enPieza().queryByLabelText('Ganancia (%)')).toBeNull()
  })

  it('con cantidad 3 no llena el renglón: enseña $8,294.00 calculado y el total real que se manda', async () => {
    await abrir()
    await llenar('')
    ponerCosto()
    escribir(renglon().getByLabelText('Cantidad'), '3')
    expect(enPieza().getByText('Precio calculado: $8,294.00')).toBeInTheDocument()
    expect(enPieza().queryByRole('button', { name: 'Usar el calculado' })).toBeNull()
    expect(precio()).toHaveValue('')

    escribir(precio(), '3000')
    expect(total()).toHaveTextContent('$9,000.00')
    expect(renglon().getByLabelText('Precio por unidad')).toHaveValue('3000')
    expect(renglon().getByText('3 × $3,000.00 = $9,000.00')).toBeInTheDocument()
    // 9,000 / 1.16 − 5,500
    expect(enPieza().getByText('Ganancia: $2,258.62 (41.07 % sobre el costo)')).toBeInTheDocument()
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.pieces[0].lines).toEqual([expect.objectContaining({ quantity: 3, unitPrice: 3000 })])
    expect(guardado!.draft!.total).toBe(9000)
  })

  it('escribir el precio a mano deja de recalcularlo; «Usar el calculado» lo regresa', async () => {
    await abrir()
    ponerCosto()
    escribir(precio(), '9000')
    escribir(costo().getByLabelText('Costo por unidad'), '2000')
    expect(precio()).toHaveValue('9000')
    expect(enPieza().getByText('Precio calculado: $16,588.00')).toBeInTheDocument()
    fireEvent.click(enPieza().getByRole('button', { name: 'Usar el calculado' }))
    expect(precio()).toHaveValue('16588.00')
    escribir(costo().getByLabelText('Costo por unidad'), '1000')
    expect(precio()).toHaveValue('8294.00')
  })

  it('quitar un costo recalcula el precio; al quitar el último se queda el que se veía, como escrito a mano', async () => {
    await abrir()
    await llenar('')
    ponerCosto()
    fireEvent.click(enPieza().getByRole('button', { name: 'Agregar costo' }))
    escribir(costo(2).getByLabelText('Concepto'), 'Acabado')
    escribir(costo(2).getByLabelText('Costo por unidad'), '100')
    expect(precio()).toHaveValue('8444.80')
    fireEvent.click(costo(2).getByRole('button', { name: 'Quitar «Acabado»' }))
    expect(precio()).toHaveValue('8294.00')

    fireEvent.click(costo().getByRole('button', { name: 'Quitar «Material»' }))
    expect(precio()).toHaveValue('8294.00')
    expect(total()).toHaveTextContent('$8,294.00')
    expect(enPieza().queryByText(/^Precio calculado/)).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Exento' }))
    expect(precio()).toHaveValue('8294.00')
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.pieces[0].lines[0].unitPrice).toBe(8294)
    expect(alta().draft.pieces[0]).not.toHaveProperty('costs')
  })

  it('agregar otro renglón no borra el precio que ya se veía', async () => {
    await abrir()
    ponerCosto()
    fireEvent.click(enPieza().getByRole('button', { name: 'Agregar renglón' }))
    expect(precio(1)).toHaveValue('8294.00')
    expect(precio(2)).toHaveValue('')
    escribir(precio(2), '500')
    expect(total()).toHaveTextContent('$8,794.00')
    expect(enPieza().getByText('Precio calculado: $8,294.00')).toBeInTheDocument()
  })

  it('cobrar menos de lo que cuesta lo dice', async () => {
    await abrir()
    ponerCosto()
    escribir(precio(), '1160')
    expect(enPieza().getByText('Cobras $4,500.00 menos de lo que te cuesta.')).toBeInTheDocument()
  })

  it('la tasa se puede cambiar aquí: exento deja el precio en $7,150.00 y así se manda', async () => {
    await abrir()
    await llenar('')
    ponerCosto()
    fireEvent.click(screen.getByRole('radio', { name: 'Exento' }))
    expect(precio()).toHaveValue('7150.00')
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft).toMatchObject({ ivaTratamiento: 'EXENTO', pieces: [{ lines: [{ unitPrice: 7150 }] }] })
  })

  it('el anticipo sigue al total mientras nadie lo toque, y no puede pasar de él', async () => {
    await abrir()
    await llenar('1001')
    expect(screen.getByLabelText('Anticipo')).toHaveValue('501.00')
    escribir(screen.getByLabelText('Anticipo'), '800')
    escribir(precio(), '700')
    expect(screen.getByLabelText('Anticipo')).toHaveValue('800')
    expect(screen.getByText('El anticipo no puede pasar del total.')).toBeInTheDocument()
    tocar('Guardar borrador')
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
  })
})

describe('Cotizador · reabrir lo guardado', () => {
  const de = (total: number, depositAmount: number) => ({
    ...pieza({ costs: undefined, lines: [{ ...BORRADOR.pieces[0].lines[0], unitPrice: total }] }),
    depositAmount,
  })
  const AUTOMATICO = 'Es el 50 % de tus ajustes, a peso cerrado. Puedes cambiarlo.'
  const usarlo = () => screen.queryByRole('button', { name: 'Usarlo' })

  it.each(['draft', 'pending'] as const)(
    'el anticipo que salió solo (%s) sigue al total: con diez veces más, pide diez veces más',
    async donde => {
      await abrir(encargo({ [donde]: cotizacion(de(1000, 500)) }))
      expect(anticipo()).toHaveValue('500.00')
      expect(screen.getByText(AUTOMATICO)).toBeInTheDocument()
      escribir(precio(), '10000')
      expect(anticipo()).toHaveValue('5000.00')
      tocar('Guardar borrador')
      await termino()
      expect(edicion().draft.depositAmount).toBe(5000)
    },
  )

  it.each([
    ['se escribió a mano', 400, {}, 50, 'El 50 % de este total son $5,000.00', '5000.00'],
    [
      'ya hay algo acordado',
      500,
      { agreed: cotizacion(de(1000, 500), { state: 'ACCEPTED' }) },
      50,
      'El 50 % de este total son $5,000.00',
      '5000.00',
    ],
    ['desde entonces cambió el % de los ajustes', 500, {}, 30, 'El 30 % de este total son $3,000.00', '3000.00'],
  ])(
    'si %s, el anticipo se queda; dice cuánto saldría hoy y «Usarlo» lo regresa',
    async (_caso, deposito, mas, depositPercent, dice, queda) => {
      srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, depositPercent })
      await abrir(encargo({ draft: cotizacion(de(1000, deposito)), ...mas }))
      escribir(precio(), '10000')
      expect(anticipo()).toHaveValue(`${deposito}.00`)
      expect(screen.queryByText(/de tus ajustes/)).toBeNull()
      expect(screen.getByText(dice)).toBeInTheDocument()
      fireEvent.click(usarlo()!)
      expect(anticipo()).toHaveValue(queda)
      expect(screen.queryByText(dice)).toBeNull()
      expect(screen.getByText(/de tus ajustes/)).toBeInTheDocument()
      escribir(precio(), '20000')
      expect(anticipo()).toHaveValue(`${Number(queda) * 2}.00`)
    },
  )

  it('si lo guardado es justo lo que saldría hoy, no ofrece nada, aunque ya esté acordado', async () => {
    await abrir(encargo({ agreed: cotizacion(de(1000, 500), { state: 'ACCEPTED' }) }))
    expect(anticipo()).toHaveValue('500.00')
    expect(screen.queryByText(AUTOMATICO)).toBeNull()
    expect(usarlo()).toBeNull()
    // Sin total todavía no hay de qué sacar un porcentaje.
    escribir(precio(), '')
    expect(usarlo()).toBeNull()
  })

  it('con el 100 % pide el total exacto, con centavos, y no dice que va a peso cerrado', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, depositPercent: 100 })
    await abrir()
    await llenar('333.33')
    expect(anticipo()).toHaveValue('333.33')
    expect(screen.getByText('Es el 100 % de tus ajustes. Puedes cambiarlo.')).toBeInTheDocument()
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.depositAmount).toBe(333.33)
  })

  it('si el negocio no pide anticipo, no ofrece «El 0 % de este total son $0.00»', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, depositPercent: 0 })
    await abrir(encargo({ draft: cotizacion(de(1000, 500)) }))
    expect(anticipo()).toHaveValue('500.00')
    expect(screen.queryByText(/de este total/)).toBeNull()
    expect(usarlo()).toBeNull()
  })

  const deSusCostos = pieza({ lines: [{ ...BORRADOR.pieces[0].lines[0], unitPrice: 8294 }] })
  it('el precio que salió de los costos los sigue; con el IVA de lo guardado, no con el de los ajustes', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, ivaTratamiento: 'EXENTO' })
    await abrir(encargo({ draft: cotizacion(deSusCostos) }))
    expect(precio()).toHaveValue('8294.00')
    expect(enPieza().getByText('Sale de lo que te cuesta. Puedes escribir otro.')).toBeInTheDocument()
    escribir(costo().getByLabelText('Costo por unidad'), '2000')
    expect(precio()).toHaveValue('16588.00')
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].lines[0].unitPrice).toBe(16_588)
  })

  const renglonDe = (cambio: object) => pieza({ lines: [{ ...BORRADOR.pieces[0].lines[0], ...cambio }] })
  it.each([
    ['escrito a mano', { draft: cotizacion(renglonDe({ unitPrice: 9000 })) }, '9000.00', true],
    ['ya acordado', { agreed: cotizacion(deSusCostos, { state: 'ACCEPTED' }) }, '8294.00', true],
    ['de varias', { draft: cotizacion(renglonDe({ unitPrice: 8294, quantity: 2 })) }, '8294.00', false],
  ])('un precio %s se queda aunque cambien los costos', async (_caso, mas, queda, ofrece) => {
    await abrir(encargo(mas as Partial<FichaVista>))
    escribir(costo().getByLabelText('Costo por unidad'), '2000')
    expect(precio()).toHaveValue(queda)
    expect(!!enPieza().queryByRole('button', { name: 'Usar el calculado' })).toBe(ofrece)
  })

  it('un precio y unos costos en $0 no se confunden con uno sin escribir', async () => {
    const costs = { markupPercent: 30, lines: [{ ...BORRADOR.pieces[0].costs!.lines[0], unitCost: 0 }] }
    await abrir(
      encargo({
        draft: cotizacion({
          ...renglonDe({ unitPrice: 0 }),
          pieces: [{ ...renglonDe({ unitPrice: 0 }).pieces[0], costs }],
          depositAmount: 0,
        }),
      }),
    )
    expect(precio()).toHaveValue('0.00')
  })
})

describe('Cotizador · lo que se escribe', () => {
  it('el importe del renglón sale sólo si la cantidad no es 1', async () => {
    await abrir()
    escribir(precio(), '1500')
    expect(renglon().getByLabelText('Precio')).toHaveValue('1500')
    expect(renglon().queryByText(/ = /)).toBeNull()
    escribir(renglon().getByLabelText('Cantidad'), '2.5')
    expect(renglon().getByText('2.5 × $1,500.00 = $3,750.00')).toBeInTheDocument()
    escribir(precio(), '')
    expect(renglon().getByLabelText('Precio por unidad')).toHaveValue('')
    expect(renglon().queryByText(/ = /)).toBeNull()
  })

  it('con un cliente elegido sólo se ve él; «Cambiar cliente» vuelve a abrir la lista, y elegir la cierra', async () => {
    await abrir()
    const buscar = () => screen.queryByLabelText('Buscar por nombre, correo o teléfono')
    await elegirCliente()
    expect(screen.getByTestId('selected-customer')).toHaveTextContent('Cliente Uno')
    expect(buscar()).toBeNull()
    expect(screen.queryByRole('button', { name: /Cliente Dos/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Nuevo cliente' })).toBeNull()
    expect(boton('Cambiar cliente')).toHaveFocus()

    // Abrirla no pierde al que ya estaba.
    tocar('Cambiar cliente')
    expect(buscar()).toBeInTheDocument()
    expect(screen.getByTestId('selected-customer')).toHaveTextContent('Cliente Uno')
    fireEvent.click(await screen.findByRole('button', { name: /Cliente Dos/ }))
    expect(screen.getByTestId('selected-customer')).toHaveTextContent('Cliente Dos')
    expect(buscar()).toBeNull()
    expect(boton('Cambiar cliente')).toHaveFocus()
  })

  it('sin permiso para ver clientes lo dice y no guarda; uno que ya tiene el suyo se edita igual', async () => {
    permisos.can.mockImplementation((permiso: string) => permiso !== 'customers:read')
    const { unmount } = await abrir()
    expect(screen.getByText('Necesitas permiso para ver clientes: sin uno no se puede hacer el encargo.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Buscar por nombre, correo o teléfono')).toBeNull()
    expect(clientes.getCustomers).not.toHaveBeenCalled()
    escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa')
    escribir(renglon().getByLabelText('Concepto'), 'Hechura')
    escribir(precio(), '1000')
    tocar('Guardar borrador')
    expect(screen.getByText('Elige un cliente.')).toBeInTheDocument()
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
    unmount()

    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    expect(screen.getByText('Cliente Uno')).toBeInTheDocument()
    escribir(precio(), '11000')
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].lines[0].unitPrice).toBe(11_000)
  })

  it('«1,500» se lee como 1500 y «12.345» en un importe marca error sin borrar lo escrito', async () => {
    await abrir()
    await llenar('1,500')
    expect(total()).toHaveTextContent('$1,500.00')
    escribir(precio(), '12.345')
    expect(precio()).toHaveValue('12.345')
    expect(precio()).toHaveAttribute('aria-invalid', 'true')
    expect(precio()).toHaveAccessibleDescription('Escribe un importe con hasta 2 decimales.')
    tocar('Guardar borrador')
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
    escribir(precio(), '1,500')
    tocar('Guardar borrador')
    await waitFor(() => expect(srv.createWorkOrder).toHaveBeenCalled())
    expect(alta().draft.pieces[0].lines[0].unitPrice).toBe(1500)
  })

  it('lo que falta se dice hasta tocar «Guardar», y lleva a lo primero', async () => {
    await abrir()
    await screen.findByRole('button', { name: /Cliente Uno/ })
    expect(screen.queryByText('Elige un cliente.')).toBeNull()
    tocar('Guardar borrador')
    for (const falta of ['Elige un cliente.', 'Escribe qué es.', 'Escribe el concepto.', 'Escribe un importe con hasta 2 decimales.'])
      expect(screen.getByText(falta)).toBeInTheDocument()
    expect(screen.getByLabelText('Buscar por nombre, correo o teléfono')).toHaveFocus()
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
  })

  it.each([
    ['nombre', () => enPieza().getByLabelText('¿Qué es?'), 'x'.repeat(121), 'Usa hasta 120 caracteres. Llevas 121.'],
    ['concepto', () => renglon().getByLabelText('Concepto'), 'x'.repeat(161), 'Usa hasta 160 caracteres. Llevas 161.'],
    ['dato', () => enPieza().getByLabelText('Medidas'), 'x'.repeat(201), 'Usa hasta 200 caracteres. Llevas 201.'],
    ['condiciones', () => screen.getByLabelText('Condiciones'), 'x'.repeat(3001), 'Usa hasta 3,000 caracteres. Llevas 3,001.'],
    [
      'cantidad',
      () => renglon().getByLabelText('Cantidad'),
      '1.23456',
      'Escribe una cantidad mayor a 0, sin comas y con hasta 4 decimales.',
    ],
    [
      'cantidad en cero',
      () => renglon().getByLabelText('Cantidad'),
      '0',
      'Escribe una cantidad mayor a 0, sin comas y con hasta 4 decimales.',
    ],
    ['total', () => precio(), '99,999,999.99', 'El total no puede pasar de $99,999,999.99.'],
  ])('no cabe (%s): se dice en el momento y no se manda', async (caso, campo, valor, aviso) => {
    await abrir()
    await llenar()
    if (caso === 'total') escribir(renglon().getByLabelText('Cantidad'), '2')
    escribir(campo(), valor)
    expect(screen.getByText(aviso)).toBeInTheDocument()
    tocar('Guardar borrador')
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
  })

  it('30 renglones, 40 costos y 20 piezas: ahí se acaba «Agregar» y dice por qué', async () => {
    await abrir()
    const agregar = (nombre: string, veces: number) => {
      for (let i = 0; i < veces; i++) fireEvent.click(screen.getAllByText(nombre)[0])
    }
    agregar('Agregar pieza', 19)
    expect(boton('Agregar pieza')).toBeDisabled()
    expect(screen.getByText('Puedes poner hasta 20 en un encargo.')).toBeInTheDocument()
    agregar('Agregar renglón', 29)
    expect(enPieza().getByText('Agregar renglón').closest('button')).toBeDisabled()
    expect(screen.getByText('Puedes poner hasta 30 renglones.')).toBeInTheDocument()
    agregar('Agregar costo', 40)
    expect(enPieza().getByText('Agregar costo').closest('button')).toBeDisabled()
    expect(screen.getByText('Puedes poner hasta 40 costos.')).toBeInTheDocument()
  })

  it('la pieza se llama como la llama el negocio; una vacía se quita sin preguntar', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, itemNoun: 'vehículo' })
    pintar()
    expect(await screen.findByRole('region', { name: 'Vehículo 1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar «Vehículo 1»' })).toBeNull()
    tocar('Agregar vehículo')
    tocar('Quitar «Vehículo 2»')
    expect(screen.queryByRole('region', { name: 'Vehículo 2' })).toBeNull()
  })

  it('un encargo nuevo manda justo lo que se ve, sin vendedor', async () => {
    await abrir()
    await llenar()
    escribir(enPieza().getByLabelText('Medidas'), '60 cm')
    tocar('Guardar borrador')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
    expect(alta()).toEqual({
      altaKey: expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
      customerId: 'c1',
      draft: {
        ivaTratamiento: 'IVA_16',
        pieces: [
          {
            title: 'Mesa',
            fields: [{ key: 'medidas', label: 'Medidas', value: '60 cm', visibleToCustomer: true }],
            lines: [{ concept: 'Hechura', quantity: 1, unitPrice: 1000 }],
            photoIds: [],
          },
        ],
        depositAmount: 500,
        validUntil: '2027-01-05',
        promisedOn: null,
        promisedTime: null,
        terms: 'Sin cambios después de aprobar.',
      },
    })
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith({ title: 'Cotización guardada' })
  })
})

describe('Cotizador · abrir', () => {
  it('si los ajustes no cargan, lo dice y deja reintentar', async () => {
    srv.getWorkOrderSettings.mockRejectedValue(SIN_RED)
    pintar()
    expect(screen.getByRole('status', { name: 'Cargando…' })).toBeInTheDocument()
    expect(await screen.findByText(/^No pudimos abrirla/)).toBeInTheDocument()
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES })
    tocar('Reintentar')
    expect(await screen.findByRole('region', { name: 'Pieza 1' })).toBeInTheDocument()
  })

  it('si una lectura de los ajustes ya no la ofrece con el Cotizador abierto, lo escrito se queda', async () => {
    await abrir()
    escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa')
    await act(async () => {
      cliente.setQueryData(workOrderKeys.settings('v1'), { available: false })
      await new Promise(listo => setTimeout(listo))
    })
    expect(enPieza().getByLabelText('¿Qué es?')).toHaveValue('Mesa')
  })

  it('su pie lleva la marca que manda los avisos arriba: abajo tapaban «Guardar y mandar»', async () => {
    await abrir()
    expect(boton('Guardar y mandar').closest('[data-pie-pegado]')).toHaveClass('sticky', 'bottom-0')
  })

  it('mientras se da de alta un cliente no se guarda con otro, y dice qué espera', async () => {
    await abrir()
    await llenar()
    const { promesa, contestar } = aplazada<unknown>()
    clientes.createCustomer.mockReturnValueOnce(promesa)
    tocar('Cambiar cliente')
    tocar('Nuevo cliente')
    escribir(screen.getByLabelText('Correo'), 'nuevo@example.test')
    tocar('Guardar cliente')
    expect(boton('Guardar borrador')).toBeDisabled()
    expect(await screen.findByRole('status')).toHaveTextContent(/^Guardando/)
    await act(async () => contestar({ customer: { ...CLIENTE, id: 'c3' } }))
    tocar('Guardar borrador')
    await termino()
    expect(alta().customerId).toBe('c3')
  })

  it('si el teléfono del alta ya era de alguien, dice de quién y que se eligió su ficha, hasta que se elija a otro', async () => {
    const dice = 'Ese teléfono ya es de Cliente Dos. Elegimos su ficha.'
    await abrir()
    await llenar()
    tocar('Cambiar cliente')
    tocar('Nuevo cliente')
    escribir(screen.getByLabelText('Nombre (opcional)'), 'Persona Nueva')
    escribir(screen.getByLabelText('Teléfono'), OTRO.phone)
    clientes.createCustomer.mockRejectedValueOnce(rechazo(400, 'CUSTOMER_PHONE_TAKEN', 'Ya existe.'))
    clientes.getCustomers.mockResolvedValueOnce({ data: [OTRO], meta: { totalCount: 1 } })
    tocar('Guardar cliente')
    expect(await screen.findByText(dice)).toHaveAttribute('role', 'status')
    expect(screen.queryByLabelText('Teléfono')).toBeNull() // la lista ya se cerró
    tocar('Cambiar cliente')
    await elegirCliente()
    expect(screen.queryByText(dice)).toBeNull()
  })

  it('el alta falló y el SERVIDOR se quedó mudo al buscarlo: lo dice, y se puede repetir o cancelar; salir, en todo momento', async () => {
    const pideSalir = async () => {
      tocar('Cerrar')
      const pregunta = within(await screen.findByRole('alertdialog', { name: '¿Salir sin guardar?' }))
      expect(pregunta.getByRole('button', { name: 'Salir sin guardar' })).toBeEnabled()
      fireEvent.click(pregunta.getByRole('button', { name: 'Seguir aquí' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    }
    await abrir()
    await llenar()
    tocar('Cambiar cliente')
    tocar('Nuevo cliente')
    escribir(screen.getByLabelText('Teléfono'), OTRO.phone)
    seQuedaMudo()
    const { promesa, fallar } = aplazada<unknown>()
    clientes.createCustomer.mockReturnValueOnce(promesa)
    clientes.getCustomers.mockReturnValue(new Promise(() => undefined))
    tocar('Guardar cliente')
    await pideSalir()
    await act(async () => fallar(SIN_RED))
    expect(await screen.findByText(/^No se pudo confirmar el alta del cliente\./)).toBeInTheDocument()
    expect(screen.getByLabelText('Teléfono')).toHaveValue(OTRO.phone)
    expect(boton('Guardar cliente')).toBeEnabled()
    await pideSalir()
    tocar('Cancelar alta')
    tocar('Guardar borrador')
    await termino()
    expect(alta().customerId).toBe('c1')
  })

  it.each(['elegirlo de la lista', 'darlo de alta'])('después de %s, «Nuevo cliente» empieza en blanco', async como => {
    clientes.createCustomer.mockResolvedValueOnce({ customer: { ...CLIENTE, id: 'c3' } })
    await abrir()
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo cliente' }))
    escribir(screen.getByLabelText('Nombre (opcional)'), 'Persona Nueva')
    escribir(screen.getByLabelText('Correo'), 'nueva@example.test')
    escribir(screen.getByLabelText('Teléfono'), '5500000009')
    if (como === 'darlo de alta') tocar('Guardar cliente')
    else await elegirCliente()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar cliente' }))
    tocar('Nuevo cliente')
    for (const campo of ['Nombre (opcional)', 'Correo', 'Teléfono']) expect(screen.getByLabelText(campo), campo).toHaveValue('')
  })

  describe('con un cliente nuevo a medio escribir', () => {
    const FALTA = 'Falta guardar al cliente nuevo. Toca «Guardar cliente» o «Cancelar alta».'
    async function aMedias() {
      await abrir()
      await llenar()
      tocar('Cambiar cliente')
      tocar('Nuevo cliente')
      escribir(screen.getByLabelText('Teléfono'), '5500000009')
    }

    it.each(['Guardar borrador', 'Guardar y mandar', 'Guardar y aprobar'])(
      '«%s» no guarda con el anterior: dice qué falta y lleva ahí',
      async accion => {
        await aMedias()
        expect(screen.queryByText(FALTA)).toBeNull()
        tocar(accion)
        expect(screen.getByText(FALTA)).toBeInTheDocument()
        expect(screen.getByText(FALTA).closest('fieldset')).toContainElement(screen.getByLabelText('Nombre (opcional)'))
        expect(screen.getByLabelText('Nombre (opcional)')).toHaveFocus()
        expect(srv.createWorkOrder).not.toHaveBeenCalled()

        tocar('Cancelar alta')
        expect(screen.queryByText(FALTA)).toBeNull()
        tocar(accion)
        await termino()
        expect(alta().customerId).toBe('c1')
      },
    )

    it('sin nadie elegido dice sólo eso, y no «Elige un cliente.»', async () => {
      await abrir()
      fireEvent.click(await screen.findByRole('button', { name: 'Nuevo cliente' }))
      escribir(screen.getByLabelText('Nombre (opcional)'), 'Persona Nueva')
      tocar('Guardar borrador')
      expect(screen.getByText(FALTA)).toBeInTheDocument()
      expect(screen.queryByText('Elige un cliente.')).toBeNull()
    })

    it('abierta y vacía, o escondida con «Cambiar cliente», no estorba', async () => {
      await aMedias()
      tocar('Cambiar cliente') // se queda con el que estaba a la vista
      tocar('Guardar borrador')
      await termino()
      expect(alta().customerId).toBe('c1')
    })

    it('también cuenta al salir', async () => {
      await abrir()
      fireEvent.click(await screen.findByRole('button', { name: 'Nuevo cliente' }))
      tocar('Cerrar')
      expect(onClose).toHaveBeenCalledTimes(1) // vacía no hay nada que perder
      escribir(screen.getByLabelText('Nombre (opcional)'), 'Persona Nueva')
      tocar('Cerrar')
      expect(await screen.findByRole('alertdialog', { name: '¿Salir sin guardar?' })).toBeInTheDocument()
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })
})

describe('Cotizador · costos y permisos', () => {
  const COSTOS = BORRADOR.pieces[0].costs!
  const YA_PUEDES = 'Ya puedes ver lo que te cuesta. Para verlo aquí, cierra y vuelve a abrir el encargo.'
  it('sin permiso de costos no hay sección de costos y el cuerpo no lleva costs', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, markupPercent: null })
    await abrir(encargo({ costsVisible: false, draft: cotizacion(pieza({ costs: undefined })) }))
    expect(screen.queryByText('Lo que te cuesta')).toBeNull()
    expect(screen.queryByText(/ganancia/i)).toBeNull()
    expect(screen.queryByText(YA_PUEDES)).toBeNull()
    escribir(precio(), '11000')
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0]).not.toHaveProperty('costs')
  })

  it('quien los ve y guarda otra cosa no los manda, y se quedan', async () => {
    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    expect(enPieza().getByText('Ganancia: $3,120.69 (56.74 % sobre el costo)')).toBeInTheDocument()
    escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa grande')
    tocar('Guardar borrador')
    await termino()
    const { costs: _costs, ...sinCostos } = BORRADOR.pieces[0]
    expect(edicion()).toEqual({ expectedVersion: 1, draft: con({ pieces: [{ ...sinCostos, title: 'Mesa grande' }] }) })
    expect(edicion().draft.pieces[0]).not.toHaveProperty('costs')
    expect(guardado!.draft!.pieces[0].costs).toEqual(COSTOS)
  })

  it.each([
    ['un costo', () => escribir(costo().getByLabelText('Cantidad'), '6'), { ...COSTOS, lines: [{ ...COSTOS.lines[0], quantity: 6 }] }],
    ['la ganancia', () => escribir(enPieza().getByLabelText('Ganancia (%)'), '40'), { ...COSTOS, markupPercent: 40 }],
  ])('si cambió %s, los manda completos', async (_caso, cambiarlos, costs) => {
    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    cambiarlos()
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].costs).toEqual(costs)
    expect(guardado!.draft!.pieces[0].costs).toEqual(costs)
  })

  it('si quitó el último, manda la lista vacía, aunque la ganancia haya quedado a medias', async () => {
    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    escribir(enPieza().getByLabelText('Ganancia (%)'), 'x')
    fireEvent.click(costo().getByRole('button', { name: 'Quitar «Material»' }))
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].costs).toEqual({ markupPercent: 0, lines: [] })
    expect(guardado!.draft!.pieces[0].costs).toBeUndefined()
  })

  it('una pieza nueva en un encargo guardado manda los suyos; la que ya estaba, no', async () => {
    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    tocar('Agregar pieza')
    escribir(enPieza(2).getByLabelText('¿Qué es?'), 'Silla')
    escribir(renglon(1, 2).getByLabelText('Concepto'), 'Hechura')
    fireEvent.click(enPieza(2).getByRole('button', { name: 'Agregar costo' }))
    escribir(costo(1, 2).getByLabelText('Concepto'), 'Tela')
    escribir(costo(1, 2).getByLabelText('Costo por unidad'), '100')
    tocar('Guardar borrador')
    await termino()
    const [mesa, silla] = edicion().draft.pieces
    expect(mesa).not.toHaveProperty('costs')
    expect(silla.costs).toEqual({
      markupPercent: 30,
      lines: [{ concept: 'Tela', quantity: 1, unit: 'pieza', unitCost: 100, extraPercent: 0 }],
    })
  })

  it('quitar una pieza con costos y volver a ponerla igual, sin ellos, sí se guarda', async () => {
    await abrir(encargo({ draft: cotizacion(pieza({ fields: [] })) }))
    tocar('Agregar pieza')
    escribir(enPieza(2).getByLabelText('¿Qué es?'), 'Mesa')
    escribir(renglon(1, 2).getByLabelText('Concepto'), 'Hechura')
    escribir(precio(1, 2), '10000')
    tocar('Quitar «Pieza 1»')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces).toEqual([expect.not.objectContaining({ itemId: 'i-a' })])
    expect(guardado!.draft!.pieces[0].costs).toBeUndefined()
  })

  it('quitar una pieza y poner otra igual es otra pieza: cuenta como cambio, y al guardar no se conserva la que se quitó', async () => {
    await abrir(encargo({ draft: cotizacion(pieza({ fields: [], costs: undefined })) }))
    tocar('Agregar pieza')
    escribir(enPieza(2).getByLabelText('¿Qué es?'), 'Mesa')
    escribir(renglon(1, 2).getByLabelText('Concepto'), 'Hechura')
    escribir(precio(1, 2), '10000')
    tocar('Quitar «Pieza 1»')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    tocar('Cerrar')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Seguir aquí' }))
    // Que se pierda la respuesta no cambia nada: la nueva trae el id que le puso el SERVIDOR, y es la nuestra.
    seLePierdeLaRespuestaA(srv.saveWorkOrderDraft)
    tocar('Guardar borrador')
    await screen.findByText(/^No sabemos si se guardó/)
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces).toEqual([expect.not.objectContaining({ itemId: expect.anything() })])
    expect(guardado!.draft!.pieces.map(p => p.itemId)).toEqual(['i1'])
    expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(2)
    expect(guardado!.version).toBe(2)
  })

  it('si le quitan el permiso con el Cotizador abierto, lo dice y ya no los manda', async () => {
    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    await cambianLosAjustes({ markupPercent: null })
    expect(screen.queryByText('Lo que te cuesta')).toBeNull()
    expect(screen.getByText(/^Ya no tienes permiso para ver costos/)).toBeInTheDocument()
    escribir(precio(), '11000')
    tocar('Guardar borrador')
    await waitFor(() => expect(srv.saveWorkOrderDraft).toHaveBeenCalled())
    expect(edicion().draft.pieces[0]).not.toHaveProperty('costs')
  })

  it('si le quitan el permiso en una nueva, el precio que ya veía se queda como escrito a mano', async () => {
    await abrir()
    await llenar('')
    ponerCosto()
    await cambianLosAjustes({ markupPercent: null })
    expect(precio()).toHaveValue('8294.00')
    expect(total()).toHaveTextContent('$8,294.00')
    fireEvent.click(screen.getByRole('radio', { name: 'Exento' }))
    expect(precio()).toHaveValue('8294.00')
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.pieces[0].lines[0].unitPrice).toBe(8294)
    expect(alta().draft.pieces[0]).not.toHaveProperty('costs')
  })

  it('si se los quitaron antes de abrir y la ficha es de cuando los veía, el precio no se vacía', async () => {
    srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, markupPercent: null })
    await abrir(encargo({ draft: cotizacion(pieza({ lines: [{ ...BORRADOR.pieces[0].lines[0], unitPrice: 8294 }] })) }))
    expect(screen.queryByText('Lo que te cuesta')).toBeNull()
    expect(screen.getByText(/^Ya no tienes permiso para ver costos/)).toBeInTheDocument()
    expect(precio()).toHaveValue('8294.00')
    escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa grande')
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].lines[0].unitPrice).toBe(8294)
    expect(edicion().draft.pieces[0]).not.toHaveProperty('costs')
  })

  it('si la ficha trae los costos y no hay ninguno, la sección sale vacía y se puede escribir', async () => {
    await abrir(encargo({ draft: cotizacion(pieza({ costs: undefined })) }))
    expect(enPieza().getByText('Lo que te cuesta')).toBeInTheDocument()
    expect(screen.queryByText(YA_PUEDES)).toBeNull()
    ponerCosto()
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].costs).toEqual(COSTOS)
  })

  describe('la ficha se leyó sin permiso y ya se lo dieron', () => {
    const SIN_VERLOS = encargo({ costsVisible: false, draft: cotizacion(pieza({ costs: undefined })) })
    const CON_ELLOS = encargo({ draft: cotizacion(BORRADOR) })

    it.each([
      ['lo dice', SIN_VERLOS],
      ['no lo dice', { ...SIN_VERLOS, costsVisible: undefined }],
    ])('la ficha %s: no sale una sección vacía ni se mandan, tampoco los de una pieza nueva', async (_caso, ficha) => {
      await abrir(ficha)
      guardado = { ...CON_ELLOS } // los que esa lectura no trajo
      tocar('Agregar pieza')
      for (const n of [1, 2]) {
        expect(enPieza(n).queryByText('Lo que te cuesta')).toBeNull()
        expect(enPieza(n).queryByRole('button', { name: 'Agregar costo' })).toBeNull()
        expect(enPieza(n).getByText(YA_PUEDES)).toBeInTheDocument()
      }
      escribir(enPieza(2).getByLabelText('¿Qué es?'), 'Silla')
      escribir(renglon(1, 2).getByLabelText('Concepto'), 'Hechura')
      escribir(precio(1, 2), '500')
      tocar('Guardar y mandar')
      await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
      for (const p of edicion().draft.pieces) expect(p).not.toHaveProperty('costs')
      expect(guardado!.pending!.pieces[0].costs).toEqual(COSTOS)
    })

    /** Como la página de la ficha: abre con lo último que leyó, y mientras lo vuelve a leer no deja. */
    function Ficha() {
      const query = useWorkOrderDetail('v1', 'e1')
      const [abierto, setAbierto] = useState(false)
      if (!query.data) return null
      return (
        <>
          <button disabled={query.vieja} onClick={() => setAbierto(true)}>
            Editar
          </button>
          <CotizadorModal venueId="v1" ficha={query.data} open={abierto} onClose={() => setAbierto(false)} onGuardada={onGuardada} />
        </>
      )
    }
    const editar = async () => {
      await waitFor(() => expect(boton('Editar')).toBeEnabled())
      tocar('Editar')
      await screen.findByRole('region', { name: 'Pieza 1' })
    }
    const cerrar = async () => {
      tocar('Cerrar')
      await waitFor(() => expect(screen.queryByRole('region', { name: 'Pieza 1' })).toBeNull())
    }

    it('al cerrar y volver a tocar «Editar» ya vienen: hasta que se releen, «Editar» espera', async () => {
      srv.getWorkOrderSettings.mockResolvedValue({ available: true, ...AJUSTES, markupPercent: null })
      pintar(SIN_VERLOS, <Ficha />)
      await screen.findByRole('button', { name: 'Editar' })
      await editar()
      expect(screen.queryByText(YA_PUEDES)).toBeNull()
      expect(srv.getWorkOrder).toHaveBeenCalledTimes(1)

      const relectura = aplazada<FichaVista>()
      srv.getWorkOrder.mockReturnValueOnce(relectura.promesa)
      await cambianLosAjustes({ markupPercent: 30 })
      expect(enPieza().getByText(YA_PUEDES)).toBeInTheDocument()
      expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
      await cerrar()
      expect(boton('Editar')).toBeDisabled()

      guardado = CON_ELLOS
      await act(async () => relectura.contestar(CON_ELLOS))
      await editar()
      expect(screen.queryByText(YA_PUEDES)).toBeNull()
      expect(costo().getByLabelText('Costo por unidad')).toHaveValue('1000.00')
      escribir(costo().getByLabelText('Cantidad'), '6')
      tocar('Guardar borrador')
      await termino()
      expect(edicion().draft.pieces[0].costs).toEqual({ ...COSTOS, lines: [{ ...COSTOS.lines[0], quantity: 6 }] })
      expect(srv.getWorkOrder).toHaveBeenCalledTimes(2)
    })

    it('si llegan con el Cotizador abierto, lo que se está escribiendo no se vuelve una sección vacía', async () => {
      pintar(SIN_VERLOS, <Ficha />)
      await screen.findByRole('button', { name: 'Editar' })
      guardado = CON_ELLOS
      await editar()
      escribir(precio(), '11000')
      await waitFor(() => expect(cliente.getQueryData(workOrderKeys.detail('v1', 'e1'))).toEqual(CON_ELLOS))
      expect(enPieza().getByText(YA_PUEDES)).toBeInTheDocument()
      expect(enPieza().queryByText('Lo que te cuesta')).toBeNull()
      tocar('Guardar borrador')
      await termino()
      expect(edicion().draft.pieces[0]).not.toHaveProperty('costs')
      expect(guardado!.draft!.pieces[0].costs).toEqual(COSTOS)
    })

    it('si la relectura sigue sin traerlos, al reabrir pasa lo mismo, y no se queda preguntando', async () => {
      pintar(SIN_VERLOS, <Ficha />)
      await screen.findByRole('button', { name: 'Editar' })
      for (const lecturas of [2, 3]) {
        await editar()
        expect(enPieza().getByText(YA_PUEDES)).toBeInTheDocument()
        expect(enPieza().queryByText('Lo que te cuesta')).toBeNull()
        await waitFor(() => expect(boton('Cerrar')).toBeEnabled())
        await cerrar()
        await waitFor(() => expect(boton('Editar')).toBeEnabled())
        expect(srv.getWorkOrder).toHaveBeenCalledTimes(lecturas)
      }
    })
  })
})

describe('Cotizador · los datos de la pieza', () => {
  const YA_CAMBIO =
    'Un dato de las piezas cambió en Configuración. Lo que escribiste sigue aquí: toca «Usarlo así» junto a ese dato y guarda otra vez.'

  it('si los ajustes cambiaron y aquí no se sabía, el rechazo los trae y «Usarlo así» sale solo', async () => {
    await abrir()
    await llenar()
    escribir(enPieza().getByLabelText('Color'), 'Rojo')
    srv.getWorkOrderSettings.mockResolvedValue({
      available: true,
      ...AJUSTES,
      fields: [AJUSTES.fields[0], { key: 'color', label: 'Tono', visibleToCustomer: false }],
    })
    srv.createWorkOrder.mockRejectedValueOnce(rechazo(409, 'WORK_ORDER_SETTINGS_CHANGED', 'Cambiaron los datos.'))
    tocar('Guardar borrador')
    expect(await screen.findByText(YA_CAMBIO)).toBeInTheDocument()
    fireEvent.click(await enPieza().findByRole('button', { name: 'Usarlo así' }))
    expect(enPieza().getByLabelText('Tono')).toHaveValue('Rojo')
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.pieces[0].fields).toEqual([{ key: 'color', label: 'Tono', value: 'Rojo', visibleToCustomer: false }])
  })

  it('lo escrito conserva el nombre y la visibilidad con que se capturó aunque los ajustes se refresquen; lo vacío sigue a los de hoy', async () => {
    await abrir()
    await llenar()
    escribir(enPieza().getByLabelText('Color'), 'Rojo')
    await cambianLosAjustes({
      fields: [
        { key: 'medidas', label: 'Largo', visibleToCustomer: true },
        { key: 'color', label: 'Color', visibleToCustomer: true },
      ],
    })
    expect(enPieza().getByLabelText('Largo')).toHaveValue('')
    srv.createWorkOrder.mockRejectedValueOnce(
      rechazo(409, 'WORK_ORDER_SETTINGS_CHANGED', 'Cambiaron los datos que se piden por pieza. Vuelve a abrir esta pantalla.'),
    )
    tocar('Guardar borrador')
    expect(await screen.findByText(YA_CAMBIO)).toBeInTheDocument()
    expect(screen.queryByText(/Vuelve a abrir esta pantalla/)).toBeNull()
    expect(alta().draft.pieces[0].fields).toEqual([{ key: 'color', label: 'Color', value: 'Rojo', visibleToCustomer: false }])
    expect(enPieza().getByLabelText('Color')).toHaveValue('Rojo')
    expect(precio()).toHaveValue('1000')

    // La salida, sin volver a teclear: la persona acepta cómo es hoy.
    expect(enPieza().getByText('En Configuración este dato ahora es «Color» y lo ve tu cliente.')).toBeInTheDocument()
    tocar('Usarlo así')
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.pieces[0].fields).toEqual([{ key: 'color', label: 'Color', value: 'Rojo', visibleToCustomer: true }])
  })

  it('si el SERVIDOR dice que un dato ya no se pide, se lee completo, y vaciándolo sí se guarda', async () => {
    await abrir()
    await llenar()
    escribir(enPieza().getByLabelText('Color'), 'Rojo')
    const YA_NO = 'El dato «Color» ya no se pide en Configuración. Déjalo vacío y guarda otra vez.'
    srv.createWorkOrder.mockRejectedValueOnce(rechazo(400, 'BAD_REQUEST', YA_NO))
    tocar('Guardar borrador')
    const aviso = (await screen.findByText('No se guardó')).closest<HTMLElement>('[role="alert"]')!
    expect(within(aviso).getByText(YA_NO)).toBeInTheDocument()
    escribir(enPieza().getByLabelText('Color'), '')
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft.pieces[0].fields).toEqual([])
  })

  it('al abrir salen de los ajustes de hoy; uno que ya no se pide, como lo traía la pieza, y vaciarlo no lo esconde', async () => {
    const fields = [
      { key: 'medidas', label: 'Ancho', value: '60 cm', visibleToCustomer: false },
      { key: 'grabado', label: 'Grabado', value: 'Con amor', visibleToCustomer: true },
    ]
    await abrir(encargo({ draft: cotizacion(pieza({ fields })) }))
    expect(enPieza().getByLabelText('Medidas')).toHaveValue('60 cm')
    escribir(enPieza().getByLabelText('Grabado'), '')
    escribir(enPieza().getByLabelText('Grabado'), 'Con cariño')
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces[0].fields).toEqual([
      { key: 'medidas', label: 'Medidas', value: '60 cm', visibleToCustomer: true },
      { key: 'grabado', label: 'Grabado', value: 'Con cariño', visibleToCustomer: true },
    ])
  })
})

describe('Cotizador · entrega y vigencia', () => {
  it('la vigencia es lo que llegue antes: los días de los ajustes o la entrega; escrita a mano ya no se mueve', async () => {
    await abrir()
    // Hoy es el 29 en la sucursal, aunque en UTC ya sea 30.
    expect(vigencia()).toHaveValue('2027-01-05')
    escribir(entrega(), '2026-12-31')
    expect(vigencia()).toHaveValue('2026-12-31')
    escribir(vigencia(), '2026-12-30')
    escribir(entrega(), '2027-02-14')
    expect(vigencia()).toHaveValue('2026-12-30')
  })

  it.each([
    ['pasa de la entrega', '2027-01-20', '2027-01-10', 'La vigencia pasa del día de entrega. Para mandarla, pon ese día o uno antes.'],
    ['ya pasó', '2026-12-28', '', 'La vigencia ya pasó. Para mandarla, pon una de hoy en adelante.'],
  ])('la vigencia %s: lo dice junto al campo, no deja mandar y sí guardar y aprobar', async (_caso, hasta, dia, aviso) => {
    await abrir()
    await llenar()
    escribir(entrega(), dia)
    escribir(vigencia(), hasta)
    expect(vigencia()).toHaveAccessibleDescription(aviso)
    tocar('Guardar y mandar')
    expect(vigencia()).toHaveFocus()
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
    tocar('Guardar y aprobar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
    expect(alta().draft.validUntil).toBe(hasta)
    expect(srv.approveWorkOrder).toHaveBeenCalledWith('v1', 'e1', { expectedVersion: 1, quoteNumber: 1 })
    expect(toast).toHaveBeenCalledWith({ title: 'Encargo aprobado' })
  })

  it('una entrega que ya pasó avisa y no frena', async () => {
    await abrir()
    await llenar()
    escribir(entrega(), '2026-12-28')
    expect(screen.getByText(/^Ese día ya pasó\./)).toBeInTheDocument()
    tocar('Guardar borrador')
    await termino()
    expect(alta().draft).toMatchObject({ promisedOn: '2026-12-28', validUntil: '2026-12-29' })
  })

  it('la hora sola pide el día', async () => {
    await abrir()
    await llenar()
    escribir(screen.getByLabelText('Hora de entrega (opcional)'), '17:30')
    tocar('Guardar borrador')
    expect(screen.getByText('Elige también el día de entrega.')).toBeInTheDocument()
    expect(srv.createWorkOrder).not.toHaveBeenCalled()
  })

  describe('un día o una hora a medio escribir, o que no existe (31/02)', () => {
    /** El navegador da '' y sólo lo distingue de vacío en `validity`, sin avisar con ningún evento. jsdom no lo arma. */
    const aMedias = (campo: HTMLElement, si = true) =>
      Object.defineProperty(campo, 'validity', { configurable: true, value: { badInput: si } })
    const hora = () => screen.getByLabelText('Hora de entrega (opcional)')

    it.each([
      ['el día de entrega', entrega, 'Escribe un día completo.'],
      ['la hora', hora, 'Escribe una hora completa.'],
    ])('%s: lo dice al salir del campo y no se guarda como vacío; vacío de verdad, sí', async (_caso, campo, aviso) => {
      await abrir()
      await llenar()
      aMedias(campo())
      fireEvent.keyUp(campo())
      expect(campo()).not.toHaveAttribute('aria-invalid') // todavía lo está escribiendo
      fireEvent.blur(campo())
      expect(campo()).toHaveAccessibleDescription(aviso)
      expect(campo()).toHaveAttribute('value', '') // con otra cosa, el navegador borra lo que se lleva escrito
      expect(vigencia()).toHaveValue('2027-01-05')
      for (const accion of ['Guardar borrador', 'Guardar y aprobar', 'Guardar y mandar']) {
        precio().focus()
        tocar(accion)
        expect(campo()).toHaveFocus()
      }
      expect(srv.createWorkOrder).not.toHaveBeenCalled()

      // Con el foco todavía adentro: si el aviso se quita al salir, la ventana se queda con el foco y el siguiente toque se pierde.
      aMedias(campo(), false)
      fireEvent.keyUp(campo())
      expect(campo()).not.toHaveAttribute('aria-invalid')
      tocar('Guardar borrador')
      await termino()
      expect(alta().draft).toMatchObject({ promisedOn: null, promisedTime: null })
    })

    it('un día que estaba completo y se deja a medias tampoco se pierde en silencio; al completarlo, se guarda', async () => {
      await abrir(encargo({ draft: cotizacion(con({ promisedOn: '2027-02-14', promisedTime: null })) }))
      aMedias(entrega())
      escribir(entrega(), '')
      expect(entrega()).toHaveAccessibleDescription('Escribe un día completo.')
      tocar('Guardar borrador')
      expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
      aMedias(entrega(), false)
      escribir(entrega(), '2027-02-28')
      expect(entrega()).not.toHaveAttribute('aria-invalid')
      tocar('Guardar borrador')
      await termino()
      expect(edicion().draft.promisedOn).toBe('2027-02-28')
    })

    it('la vigencia: igual, sin volver sola a la automática; y pasar por el campo sin tocarlo no la vuelve escrita a mano', async () => {
      await abrir()
      await llenar()
      fireEvent.blur(vigencia())
      escribir(entrega(), '2026-12-31')
      expect(vigencia()).toHaveValue('2026-12-31')
      aMedias(vigencia())
      escribir(vigencia(), '')
      expect(vigencia()).toHaveValue('')
      expect(vigencia()).toHaveAccessibleDescription('Escribe un día completo.')
      tocar('Guardar borrador')
      expect(vigencia()).toHaveFocus()
      expect(srv.createWorkOrder).not.toHaveBeenCalled()
    })
  })

  const aprobado = (mas: Partial<FichaVista> = {}) =>
    encargo({
      status: 'ACCEPTED',
      version: 7,
      promisedOn: '2027-02-20',
      promisedTime: '12:00',
      agreed: cotizacion(BORRADOR, { state: 'ACCEPTED' }),
      ...mas,
    })

  it('al editar un encargo ya aprobado avisa: «Tu cliente tiene que aprobar este cambio.»', async () => {
    await abrir(aprobado())
    expect(screen.getByText('Tu cliente tiene que aprobar este cambio.')).toBeInTheDocument()
    // La entrega de HOY, no la que se aprobó; la vigencia, nueva.
    expect(entrega()).toHaveValue('2027-02-20')
    expect(screen.getByLabelText('Hora de entrega (opcional)')).toHaveValue('12:00')
    expect(vigencia()).toHaveValue('2027-01-05')
    expect(precio()).toHaveValue('10000.00')
    expect(screen.queryByRole('button', { name: 'Quitar cliente' })).toBeNull()
    tocar('Guardar borrador')
    await termino()
    expect(edicion()).toEqual({
      expectedVersion: 7,
      draft: { ...pieza({ costs: undefined }), promisedOn: '2027-02-20', promisedTime: '12:00', validUntil: '2027-01-05' },
    })
    expect(guardado!.draft!.pieces[0].costs).toEqual(BORRADOR.pieces[0].costs)
  })

  it('un cambio pendiente con su propia fecha conserva la suya', async () => {
    await abrir(aprobado({ pending: cotizacion(con({ promisedOn: '2027-03-01', promisedTime: null }), { number: 2, state: 'SENT' }) }))
    expect(entrega()).toHaveValue('2027-03-01')
    expect(screen.getByLabelText('Hora de entrega (opcional)')).toHaveValue('')
  })

  it.each(['pending', 'draft'] as const)('a un cambio guardado sin fecha (%s) no se le pone la del encargo', async donde => {
    await abrir(aprobado({ [donde]: cotizacion(con({ promisedOn: null, promisedTime: null }), { number: 2 }) }))
    expect(entrega()).toHaveValue('')
    expect(screen.getByLabelText('Hora de entrega (opcional)')).toHaveValue('')
  })

  it.each([
    ['la que se mandó', { state: 'SENT', expired: true }, 'pending'],
    ['un borrador', {}, 'draft'],
  ] as const)('renovar una vencida (%s): abre con la vigencia nueva y se manda sin tocar nada más', async (_caso, mas, donde) => {
    const vencida = cotizacion(con({ validUntil: '2026-12-20', promisedOn: null, promisedTime: null }), mas)
    await abrir(encargo({ version: 3, [donde]: vencida }))
    expect(vigencia()).toHaveValue('2027-01-05')
    tocar('Guardar y mandar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
    expect(edicion().draft.validUntil).toBe('2027-01-05')
  })
})

describe('Cotizador · guardar, mandar y aprobar', () => {
  it('guardar y mandar: guarda, manda esa versión y avisa que sigue «Mandar»', async () => {
    await abrir()
    await llenar()
    tocar('Guardar y mandar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledTimes(1))
    expect(srv.sendWorkOrder.mock.calls).toEqual([['v1', 'e1', 1]])
    expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar')
    expect(guardado!.pending).not.toBeNull()
  })

  it('un borrador que ya estaba igual no se vuelve a guardar: se manda tal cual', async () => {
    await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
    tocar('Guardar y mandar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
    expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
    expect(srv.sendWorkOrder).toHaveBeenCalledWith('v1', 'e1', 4)
  })

  it('alta sin respuesta: no crea otra al volver a tocar', async () => {
    await abrir()
    await llenar()
    seLePierdeLaRespuestaA(srv.createWorkOrder)
    tocar('Guardar borrador')
    expect(await screen.findByText('No sabemos si se guardó. Toca otra vez el mismo botón: no se crea dos veces.')).toBeInTheDocument()
    expect(precio()).toHaveValue('1000')
    // Mientras no se sepa, el cliente no se cambia: el encargo pudo nacer a su nombre.
    expect(
      screen.getByText('Puede que ya se haya guardado a nombre de Cliente Uno. Toca otra vez el mismo botón antes de cambiarlo.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cliente Dos/ })).toBeNull()
    tocar('Guardar borrador')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
    const [una, otra] = srv.createWorkOrder.mock.calls
    expect(otra[1]).toEqual(una[1])
    expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
  })

  describe('su puesto no puede ver el teléfono de los clientes (hz:e255fb63:D1)', () => {
    const contactoOculto = { telefono: true, correo: true }

    it('el de un encargo guardado dice «Teléfono oculto», y su nombre tapado nunca se manda', async () => {
      const customer = { id: 'c1', name: 'Cliente', phone: null, contactoOculto: { telefono: true, correo: false } }
      await abrir(encargo({ customer, draft: cotizacion(BORRADOR) }))
      expect(screen.getByText('Teléfono oculto')).toBeInTheDocument()
      escribir(precio(), '20000')
      tocar('Guardar borrador')
      await termino()
      expect(Object.keys(edicion())).toEqual(['expectedVersion', 'draft'])
      expect(JSON.stringify(edicion())).not.toContain('"Cliente"')
    })

    it('uno sin nombre se elige y se nombra igual, sin dejar el hueco en blanco', async () => {
      const data = [{ ...CLIENTE, firstName: null, lastName: null, email: null, phone: null, contactoOculto }]
      clientes.getCustomers.mockResolvedValue({ data, meta: { totalCount: 1, totalPages: 1 } })
      await abrir()
      const nadie = await screen.findByRole('button', { name: /^Cliente sin nombre/ })
      expect(nadie).toHaveTextContent('Contacto oculto')
      fireEvent.click(nadie)
      escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa')
      escribir(renglon().getByLabelText('Concepto'), 'Hechura')
      escribir(precio(), '1000')
      seLePierdeLaRespuestaA(srv.createWorkOrder)
      tocar('Guardar borrador')
      expect(await screen.findByText(/^Puede que ya se haya guardado a nombre de Cliente sin nombre\./)).toBeInTheDocument()
      expect(screen.getByText('Teléfono oculto')).toBeInTheDocument()
      expect(Object.keys(alta())).toEqual(['altaKey', 'customerId', 'draft'])
    })
  })

  it('si entró otra persona en este navegador tampoco se sabe: dice eso, y no «No se guardó» ni que toque otra vez', async () => {
    await abrir()
    await llenar()
    srv.createWorkOrder.mockRejectedValueOnce(OTRA_SESION)
    tocar('Guardar borrador')
    expect(
      await screen.findByText('Cambió la cuenta en este navegador antes de confirmar el último cambio. No sabemos si se guardó.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('No se guardó')).toBeNull()
    expect(screen.queryByText(/no se crea dos veces/)).toBeNull()
    expect(screen.getByText(/^Puede que ya se haya guardado a nombre de Cliente Uno/)).toBeInTheDocument()
    tocar('Cerrar')
    expect((await enLaPregunta()).getByText(/^No sabemos si se guardó\. Si sales, búscala/)).toBeInTheDocument()
  })

  it('si cambió algo antes de repetir el alta, lo nuevo se guarda encima y eso es lo que se manda', async () => {
    await abrir()
    await llenar()
    seLePierdeLaRespuestaA(srv.createWorkOrder)
    tocar('Guardar y mandar')
    await screen.findByText(/^No sabemos si se guardó/)
    escribir(precio(), '2000')
    tocar('Guardar y mandar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
    expect(srv.createWorkOrder.mock.calls[1][1].altaKey).toBe(srv.createWorkOrder.mock.calls[0][1].altaKey)
    expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(1)
    expect(edicion()).toMatchObject({ expectedVersion: 1, draft: { pieces: [{ lines: [{ unitPrice: 2000 }] }] } })
    expect(srv.sendWorkOrder).toHaveBeenCalledWith('v1', 'e1', 2)
    expect(guardado!.pending!.total).toBe(2000)
  })

  it('si al repetir el alta alguien ya lo había cambiado, no escribe encima ni manda: lo dice y deja verlo', async () => {
    await abrir()
    await llenar()
    srv.createWorkOrder.mockImplementation(async () => (guardado = encargo({ version: 3, draft: cotizacion(BORRADOR) })))
    tocar('Guardar y mandar')
    expect(await screen.findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
    expect(precio()).toHaveValue('1000')
    expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(onGuardada).not.toHaveBeenCalled()
    tocar('Dejar esto y ver cómo quedó')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
  })

  it('si alguien lo tocó entre guardar y mandar, no manda: abre el encargo y lo dice', async () => {
    await abrir()
    await llenar()
    srv.createWorkOrder.mockImplementation(async (_v, { draft }) => (guardado = encargo({ version: 2, draft: cotizacion(draft) })))
    tocar('Guardar y mandar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith({
      variant: 'destructive',
      title: 'Se guardó, pero no se mandó',
      description: 'Alguien más cambió este encargo en ese momento. Revísalo antes de seguir.',
    })
  })

  describe.each([
    ['Guardar y mandar', 'sendWorkOrder', 'Se guardó, pero no se mandó', 'Se guardó, pero no sabemos si se mandó'],
    ['Guardar y aprobar', 'approveWorkOrder', 'Se guardó, pero no se aprobó', 'Se guardó, pero no sabemos si se aprobó'],
  ] as const)('%s: si sólo falla lo segundo, dice justo eso y abre el encargo guardado', (accion, segundo, no, quizas) => {
    it.each([
      ['un rechazo', rechazo(400, 'X', 'Ya no se puede.'), no, 'Ya no se puede.'],
      ['sin respuesta', SIN_RED, quizas, 'Revisa aquí cómo quedó antes de repetirlo.'],
      ['otra persona en el navegador', OTRA_SESION, quizas, common.guardado.OTRA_SESION],
    ])('%s', async (_caso, error, title, description) => {
      await abrir()
      await llenar()
      srv[segundo].mockRejectedValueOnce(error)
      tocar(accion)
      await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
      expect(guardado!.draft).not.toBeNull()
      expect(toast.mock.calls).toEqual([[{ variant: 'destructive', title, description }]])
    })
  })

  it('mientras guarda no se cierra ni se manda dos veces; con error conserva todo lo escrito', async () => {
    await abrir()
    await llenar()
    const { promesa, fallar } = aplazada<FichaVista>()
    srv.createWorkOrder.mockReturnValueOnce(promesa)
    // En el mismo instante: antes de que la pantalla alcance a apagar los botones.
    const [mandar, borrador] = [boton('Guardar y mandar'), boton('Guardar borrador')]
    act(() => {
      mandar.click()
      mandar.click()
      borrador.click()
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Guardando…')
    expect(srv.createWorkOrder).toHaveBeenCalledTimes(1)
    expect(boton('Guardar y mandar')).toBeDisabled()
    expect(boton('Cerrar')).toBeDisabled()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => fallar(rechazo(400, 'X', 'Ese cliente ya no existe.')))
    expect(await screen.findByText('No se guardó')).toBeInTheDocument()
    expect(screen.getByText('Ese cliente ya no existe.')).toBeInTheDocument()
    expect(enPieza().getByLabelText('¿Qué es?')).toHaveValue('Mesa')
    expect(precio()).toHaveValue('1000')
    expect(boton('Guardar y mandar')).toBeEnabled()
    expect(srv.createWorkOrder).toHaveBeenCalledTimes(1)
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
  })

  it('409 WORK_ORDER_CHANGED: «Este encargo cambió mientras lo editabas» y no pierde lo escrito', async () => {
    await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
    guardado = { ...guardado!, version: 5, draft: cotizacion(pieza({ title: 'De otra persona' })) }
    escribir(precio(), '12000')
    tocar('Guardar y mandar')
    expect(await screen.findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
    expect(precio()).toHaveValue('12000')
    expect(enPieza().getByLabelText('¿Qué es?')).toHaveValue('Mesa')
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(onGuardada).not.toHaveBeenCalled()
  })

  it('si cambió porque la clienta la aprobó, lo dice con las palabras de la ficha', async () => {
    await abrir(encargo({ version: 4, pending: cotizacion(BORRADOR, { state: 'SENT' }) }))
    guardado = { ...guardado!, version: 5, status: 'ACCEPTED', agreed: { ...guardado!.pending!, state: 'ACCEPTED' }, pending: null }
    escribir(precio(), '12000')
    tocar('Guardar borrador')
    const aviso = (await screen.findByText('Este encargo cambió mientras lo editabas')).closest('[role]')!
    expect(aviso).toHaveTextContent('Pasó de «Por aprobar» a «Aprobado». Lo que escribiste sigue aquí, pero no se guardó.')
    expect(precio()).toHaveValue('12000')
  })

  it('409 y luego el SERVIDOR se queda mudo: no espera sin fin a leerlo, y se puede salir', async () => {
    await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
    guardado = { ...guardado!, version: 5 }
    seQuedaMudo()
    escribir(precio(), '12000')
    tocar('Guardar borrador')
    expect(await screen.findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
    expect(boton('Guardar borrador')).toBeEnabled()
    expect(boton('Cerrar')).toBeEnabled()
    expect(precio()).toHaveValue('12000')
  })

  it('si el 409 es de un guardado propio cuya respuesta se perdió, lo reconoce y sigue', async () => {
    await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
    escribir(precio(), '12000')
    seLePierdeLaRespuestaA(srv.saveWorkOrderDraft)
    tocar('Guardar y mandar')
    await screen.findByText(/^No sabemos si se guardó/)
    tocar('Guardar y mandar')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
    expect(srv.sendWorkOrder.mock.calls).toEqual([['v1', 'e1', 5]])
    expect(guardado!.pending!.total).toBe(12_000)
  })

  describe('dos piezas iguales: quita la segunda, con su foto interna, y pone otra idéntica', () => {
    const PIEZA = { ...BORRADOR.pieces[0], fields: [], costs: undefined }
    // Una ya mandada estrena vigencia al editarla: 7 días desde hoy.
    const DOS = cotizacion(con({ validUntil: '2027-01-05', pieces: [PIEZA, { ...PIEZA, itemId: 'i-b' }] }))
    const interna = (itemId: string) => ({
      id: `f-${itemId}`,
      itemId,
      clientKey: `llave-${itemId}`,
      previewUrl: 'https://fotos.test/x',
      locked: false,
    })
    async function cambiaLaSegunda(cual: Partial<FichaVista>) {
      await abrir(encargo({ version: 4, photos: [interna('i-a'), interna('i-b')], ...cual }))
      tocar('Quitar «Pieza 2»')
      const pregunta = await enLaPregunta()
      if (cual.draft) expect(pregunta.getByText(/También se borran sus fotos\./)).toBeInTheDocument()
      fireEvent.click(pregunta.getByRole('button', { name: 'Quitar' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
      tocar('Agregar pieza')
      escribir(enPieza(2).getByLabelText('¿Qué es?'), 'Mesa')
      escribir(renglon(1, 2).getByLabelText('Concepto'), 'Hechura')
      escribir(precio(1, 2), '10000')
    }

    it.each([
      ['Guardar y mandar', 'un borrador', { draft: DOS }],
      ['Guardar borrador', 'un borrador', { draft: DOS }],
      ['Guardar y mandar', 'una ya mandada', { pending: { ...DOS, state: 'SENT' as const } }],
    ])('«%s» de %s que alguien más tocó: la que se quitó no es la nueva; lo dice y no manda nada', async (accion, _cual, ficha) => {
      await cambiaLaSegunda(ficha)
      // La otra persona quitó la foto de la primera: el SERVIDOR conserva las dos piezas de antes.
      guardado = { ...guardado!, version: 5, draft: DOS, photos: [interna('i-b')] }
      tocar(accion)
      expect(await screen.findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
      expect(srv.sendWorkOrder).not.toHaveBeenCalled()
      expect(onGuardada).not.toHaveBeenCalled()
      // Lo escrito sigue, y la nueva sigue siendo nueva: al repetirlo choca otra vez.
      expect(enPieza(2).getByLabelText('¿Qué es?')).toHaveValue('Mesa')
      tocar(accion)
      await waitFor(() => expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(2))
      expect(edicion(1).draft.pieces.map(p => p.itemId)).toEqual(['i-a', undefined])
      await screen.findByText('Este encargo cambió mientras lo editabas')
      expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    })

    it('si fue nuestro guardado, que entró y se quedó sin respuesta, la nueva trae otro id: lo reconoce y sigue', async () => {
      await cambiaLaSegunda({ draft: DOS })
      seLePierdeLaRespuestaA(srv.saveWorkOrderDraft)
      tocar('Guardar y mandar')
      await screen.findByText(/^No sabemos si se guardó/)
      tocar('Guardar y mandar')
      await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
      expect(srv.sendWorkOrder.mock.calls).toEqual([['v1', 'e1', 5]])
      expect(guardado!.pending!.pieces.map(p => p.itemId)).toEqual(['i-a', 'i1'])
    })
  })
})

describe('Cotizador · fotos', () => {
  const verFoto = (n: number) => fireEvent.click(foto(n).getByRole('switch', { name: `Tu cliente ve la foto ${n}` }))
  const FOTO = { id: 'f1', itemId: 'i-a', clientKey: 'llave-1', previewUrl: 'https://fotos.test/x', locked: false }

  it('guardar y mandar con una foto que falla: no manda, conserva el encargo y retoma en la foto', async () => {
    await abrir()
    await llenar()
    await ponerFoto()
    await ponerFoto()
    await ponerFoto()
    verFoto(1)
    verFoto(2)
    const deVerdad = srv.uploadWorkOrderPhoto.getMockImplementation()!
    srv.uploadWorkOrderPhoto.mockImplementationOnce(deVerdad).mockRejectedValueOnce(SIN_RED)
    tocar('Guardar y mandar')
    expect(await screen.findByText('La cotización se guardó, pero faltó subir una foto. No se mandó.')).toBeInTheDocument()
    expect(foto(1).getByText('Lista')).toBeInTheDocument()
    expect(foto(2).getByText('No se subió')).toBeInTheDocument()
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(2)
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    expect(onGuardada).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Cotización E-0142' })).toBeInTheDocument()

    tocar('Reintentar la foto 2')
    await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, 'mandar'))
    expect(srv.createWorkOrder).toHaveBeenCalledTimes(1)
    // La primera no se repite; la segunda va con su misma llave y su mismo archivo.
    const [primera, fallida, otraVez, tercera] = srv.uploadWorkOrderPhoto.mock.calls
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(4)
    expect(otraVez[4]).toBe(fallida[4])
    expect(otraVez[3]).toBe(fallida[3])
    expect(new Set([primera[4], fallida[4], tercera[4]]).size).toBe(3)
    // Un solo guardado más, con las dos elegidas y la versión del primero.
    expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(1)
    expect(edicion().expectedVersion).toBe(1)
    expect(edicion().draft.pieces[0]).toMatchObject({ itemId: 'i1', photoIds: [`foto-${primera[4]}`, `foto-${fallida[4]}`] })
    expect(srv.sendWorkOrder).toHaveBeenCalledWith('v1', 'e1', 2)
  })

  describe('«Reintentar»', () => {
    async function seCae(accion: string) {
      await abrir()
      await llenar()
      await ponerFoto()
      srv.uploadWorkOrderPhoto.mockRejectedValueOnce(SIN_RED)
      tocar(accion)
      await screen.findByText(/^La cotización se guardó, pero faltó subir una foto\./)
    }

    it('con otra foto en «Preparando…» no manda nada, igual que los botones', async () => {
      await seCae('Guardar y mandar')
      const { promesa, contestar } = aplazada<unknown>()
      vi.stubGlobal('createImageBitmap', () => promesa)
      const reintentar = boton('Reintentar la foto 1')
      // En el mismo instante: antes de que la pantalla alcance a apagarlo.
      act(() => {
        elegirArchivos(1, 'otra.jpg')
        reintentar.click()
      })
      await act(async () => void (await new Promise(listo => setTimeout(listo)))) // lo que hubiera salido, ya salió
      expect(foto(2).getByText('Preparando…')).toBeInTheDocument()
      expect(boton('Guardar y mandar')).toBeDisabled()
      expect(reintentar).toBeDisabled()
      expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(1)
      expect(srv.sendWorkOrder).not.toHaveBeenCalled()

      await act(async () => contestar({ width: 100, height: 80, close: () => undefined }))
      await waitFor(() => expect(reintentar).toBeEnabled())
      expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['Guardar y mandar', 'sendWorkOrder', 'mandar'],
      ['Guardar y aprobar', 'approveWorkOrder', undefined],
    ] as const)(
      'si algo cambió desde que falló «%s», guarda y sube, pero eso lo vuelve a tocar la persona',
      async (accion, segundo, siguiente) => {
        await seCae(accion)
        escribir(precio(), '2000')
        // Se vuelve a caer: lo que cambió sigue sin que nadie lo haya revisado.
        srv.uploadWorkOrderPhoto.mockRejectedValueOnce(SIN_RED)
        tocar('Reintentar la foto 1')
        await waitFor(() => expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(boton('Reintentar la foto 1')).toBeEnabled())
        tocar('Reintentar la foto 1')
        const aviso = await screen.findByText(`Se guardó. Revisa y toca «${accion}».`)
        expect(aviso.closest('[role]')).toHaveAttribute('role', 'status')
        expect(foto(1).getByText('Lista')).toBeInTheDocument()
        expect(guardado!.draft!.total).toBe(2000)
        expect(srv[segundo]).not.toHaveBeenCalled()
        expect(onGuardada).not.toHaveBeenCalled()
        expect(toast).not.toHaveBeenCalled()

        tocar(accion)
        await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, siguiente))
        expect(srv[segundo]).toHaveBeenCalledTimes(1)
        expect(srv.saveWorkOrderDraft).toHaveBeenCalledTimes(1)
      },
    )

    it('si lo que cambió es cuánto se pide de anticipo en Configuración, tampoco lo manda solo', async () => {
      await seCae('Guardar y mandar')
      await cambianLosAjustes({ depositPercent: 30 })
      tocar('Reintentar la foto 1')
      expect(await screen.findByText('Se guardó. Revisa y toca «Guardar y mandar».')).toBeInTheDocument()
      expect(edicion().draft.depositAmount).toBe(300)
      expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    })

    it('si sólo guardaba, termina aunque algo haya cambiado', async () => {
      await seCae('Guardar borrador')
      escribir(precio(), '2000')
      tocar('Reintentar la foto 1')
      await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
      expect(guardado!.draft!.total).toBe(2000)
    })

    it('si además alguien más cambió el encargo, abre el encargo y lo dice', async () => {
      await seCae('Guardar y mandar')
      escribir(precio(), '2000')
      const deVerdad = srv.saveWorkOrderDraft.getMockImplementation()!
      srv.saveWorkOrderDraft.mockImplementationOnce(async (...a: unknown[]) => {
        await deVerdad(...a)
        return (guardado = { ...guardado!, version: 7 })
      })
      tocar('Reintentar la foto 1')
      await waitFor(() => expect(onGuardada).toHaveBeenCalledWith(guardado, undefined))
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Se guardó, pero no se mandó' }))
      expect(srv.sendWorkOrder).not.toHaveBeenCalled()
    })
  })

  it('se suben de una en una, y cada una dice en qué va', async () => {
    await abrir()
    await llenar()
    await ponerFoto()
    await ponerFoto()
    expect(foto(1).getByText('Se sube al guardar')).toBeInTheDocument()
    const primera = aplazada<unknown>()
    srv.uploadWorkOrderPhoto.mockReturnValueOnce(primera.promesa)
    tocar('Guardar borrador')
    expect(await screen.findByText('Subiendo foto 1 de 2…')).toBeInTheDocument()
    expect(foto(1).getByText('Subiendo…')).toBeInTheDocument()
    expect(foto(2).getByText('Se sube al guardar')).toBeInTheDocument()
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(1)
    await act(async () => primera.contestar({ photoId: 'a' }))
    await termino()
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(2)
  })

  it('una foto que sólo ve el negocio no necesita otro guardado', async () => {
    await abrir()
    await llenar()
    await ponerFoto()
    tocar('Guardar borrador')
    await termino()
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(1)
    expect(srv.saveWorkOrderDraft).not.toHaveBeenCalled()
  })

  it('la elegida es la que contestó su subida, y ese guardado lleva la versión del primero aunque alguien haya cambiado algo', async () => {
    await abrir()
    await llenar()
    await ponerFoto()
    verFoto(1)
    srv.uploadWorkOrderPhoto.mockImplementationOnce(async () => {
      guardado = { ...guardado!, version: 9, photos: [{ ...FOTO, id: 'de-otra-persona', itemId: 'i1' }] }
      return { photoId: 'la-mia' }
    })
    tocar('Guardar y mandar')
    expect(await screen.findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
    expect(edicion()).toMatchObject({ expectedVersion: 1, draft: { pieces: [{ photoIds: ['la-mia'] }] } })
    expect(srv.sendWorkOrder).not.toHaveBeenCalled()
  })

  it('cada foto va a su pieza, aunque dos se llamen igual', async () => {
    await abrir()
    await llenar()
    tocar('Agregar pieza')
    escribir(enPieza(2).getByLabelText('¿Qué es?'), 'Mesa')
    escribir(renglon(1, 2).getByLabelText('Concepto'), 'Hechura')
    escribir(precio(1, 2), '1000')
    await ponerFoto(2)
    tocar('Guardar borrador')
    await termino()
    expect(srv.uploadWorkOrderPhoto.mock.calls.map(c => c[2])).toEqual(['i2'])
  })

  it('se sube la redibujada, nunca la original; si no se puede leer, lo dice y no sale ninguna petición', async () => {
    await abrir()
    await llenar()
    await ponerFoto()
    vi.stubGlobal('createImageBitmap', async () => {
      throw new Error('decode')
    })
    elegirArchivos(1, 'rota.jpg')
    expect(await enPieza().findByText(/No pudimos leer esta foto\. Prueba con otra\./)).toBeInTheDocument()
    tocar('Guardar borrador')
    await termino()
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(1)
    const subida: File = srv.uploadWorkOrderPhoto.mock.calls[0][3]
    expect([subida.name, subida.size]).toEqual(['foto.jpg', 'redibujada'.length])
  })

  it('los 8 MB se miden en lo que se manda: si la redibujada pesa más, lo dice y no se queda', async () => {
    await abrir()
    vi.mocked(HTMLCanvasElement.prototype.toBlob).mockImplementationOnce(cb => cb(new Blob([new Uint8Array(8 * 1024 * 1024 + 1)])))
    elegirArchivos(1, 'enorme.jpg')
    expect(await enPieza().findByText('enorme.jpg: La foto pesa más de 8 MB.')).toBeInTheDocument()
    expect(cuantasFotos()).toBe(0)
  })

  it('caben 6 por pieza, contando las que ya mandó; las mandadas no se borran', async () => {
    const photos = ['f1', 'f2', 'f3', 'f4', 'f5'].map(id => ({ ...FOTO, id, locked: id === 'f1' }))
    await abrir(encargo({ version: 4, photos, draft: cotizacion(pieza({ photoIds: ['f1', 'f2'] })) }))
    expect(foto(1).getByRole('switch')).toBeChecked()
    expect(foto(3).getByRole('switch')).not.toBeChecked()
    expect(foto(1).queryByRole('button')).toBeNull()
    elegirArchivos(1, 'una.jpg', 'dos.jpg')
    await waitFor(() => expect(cuantasFotos()).toBe(6))
    expect(enPieza().getByText('Sólo cabía 1 más: puedes tener hasta 6 fotos.')).toBeInTheDocument()
    expect(enPieza().getByRole('button', { name: 'Agregar fotos' })).toBeDisabled()
  })

  it('borrar una ya subida pregunta, sale en el momento, y lo siguiente se guarda con la versión nueva', async () => {
    await abrir(encargo({ version: 4, photos: [FOTO], draft: cotizacion(pieza({ photoIds: ['f1'] })) }))
    srv.deleteWorkOrderPhoto.mockImplementation(async (_v, _id, _foto, version) => {
      if (version !== guardado!.version) throw CAMBIO
      return (guardado = { ...guardado!, version: version + 1, photos: [], draft: cotizacion(pieza({ photoIds: [] })) })
    })
    tocar('Quitar la foto 1')
    const pregunta = await enLaPregunta()
    expect(srv.deleteWorkOrderPhoto).not.toHaveBeenCalled()
    fireEvent.click(pregunta.getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(cuantasFotos()).toBe(0))
    expect(srv.deleteWorkOrderPhoto).toHaveBeenCalledWith('v1', 'e1', 'f1', 4)
    await waitFor(() => expect(boton('Guardar borrador')).toBeEnabled())
    escribir(precio(), '11000')
    tocar('Guardar borrador')
    await termino()
    expect(edicion()).toMatchObject({ expectedVersion: 5, draft: { pieces: [{ photoIds: [] }] } })
  })

  it('borrar una foto y el SERVIDOR se queda mudo al releer: lo dice y se puede salir', async () => {
    await abrir(encargo({ version: 4, photos: [FOTO], draft: cotizacion(pieza({ photoIds: ['f1'] })) }))
    srv.deleteWorkOrderPhoto.mockRejectedValue(SIN_RED)
    seQuedaMudo()
    tocar('Quitar la foto 1')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    expect(await screen.findByText('No se quitó la foto')).toBeInTheDocument()
    expect(cuantasFotos()).toBe(1)
    expect(boton('Cerrar')).toBeEnabled()
  })

  it('si al borrarla el encargo ya había cambiado de estado, también lo dice', async () => {
    await abrir(encargo({ version: 4, photos: [FOTO], pending: cotizacion(pieza({ photoIds: [] }), { state: 'SENT' }) }))
    guardado = { ...guardado!, version: 5, status: 'CANCELLED' }
    srv.deleteWorkOrderPhoto.mockRejectedValue(CAMBIO)
    tocar('Quitar la foto 1')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    expect(await screen.findByText(/^Pasó de «Por aprobar» a «Cancelado»\. Lo que escribiste sigue aquí/)).toBeInTheDocument()
  })

  describe('una que se quedó sin respuesta al subirla', () => {
    /** `entro`: el SERVIDOR sí la guardó, y se perdió la respuesta. */
    async function seQuedaEnDuda(entro: boolean) {
      await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
      await ponerFoto()
      srv.uploadWorkOrderPhoto.mockImplementationOnce(async (_v, _id, itemId, _foto, clientKey) => {
        if (entro) guardado = { ...guardado!, photos: [{ ...FOTO, id: 'en-el-servidor', itemId, clientKey }] }
        throw SIN_RED
      })
      tocar('Guardar borrador')
      expect(await foto().findByText('No se subió')).toBeInTheDocument()
      await waitFor(() => expect(boton('Guardar borrador')).toBeEnabled())
    }
    const quitarla = async () => {
      tocar('Quitar la foto 1')
      fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    }

    it('sí había entrado: al quitarla se borra allá, y volver a subirla no deja dos', async () => {
      await seQuedaEnDuda(true)
      srv.deleteWorkOrderPhoto.mockImplementation(async (_v, _id, photoId, version) => {
        if (version !== guardado!.version) throw CAMBIO
        const photos = guardado!.photos.filter(f => f.id !== photoId)
        return (guardado = { ...guardado!, version: version + 1, photos })
      })
      await quitarla()
      await waitFor(() => expect(cuantasFotos()).toBe(0))
      expect(srv.deleteWorkOrderPhoto.mock.calls).toEqual([['v1', 'e1', 'en-el-servidor', 4]])
      expect(guardado!.photos).toEqual([])
      escribir(precio(), '11000')
      tocar('Guardar borrador')
      await termino()
      expect(edicion().expectedVersion).toBe(5)
    })

    it('no había entrado: sólo se quita, y la versión sigue siendo la misma', async () => {
      await seQuedaEnDuda(false)
      await quitarla()
      await waitFor(() => expect(cuantasFotos()).toBe(0))
      expect(srv.getWorkOrder).toHaveBeenCalledTimes(1)
      expect(srv.deleteWorkOrderPhoto).not.toHaveBeenCalled()
      // Todo lo demás ya estaba guardado.
      tocar('Cerrar')
      expect(onClose).toHaveBeenCalledTimes(1)
      escribir(precio(), '11000')
      tocar('Guardar borrador')
      await termino()
      expect(edicion().expectedVersion).toBe(4)
    })

    it.each([
      ['no hay red', () => void srv.getWorkOrder.mockRejectedValue(SIN_RED)],
      ['el SERVIDOR está mudo', seQuedaMudo],
    ])('%s y no se puede saber: se queda y lo dice', async (_caso, falla) => {
      await seQuedaEnDuda(true)
      falla()
      await quitarla()
      expect(await screen.findByText('No sabemos si se subió. Revisa tu internet y quítala otra vez.')).toBeInTheDocument()
      expect(cuantasFotos()).toBe(1)
      expect(srv.deleteWorkOrderPhoto).not.toHaveBeenCalled()
      expect(boton('Cerrar')).toBeEnabled()
      expect(boton('Guardar borrador')).toBeEnabled()
    })

    it('un no a la segunda no dice nada de la primera: se sigue averiguando', async () => {
      await seQuedaEnDuda(true)
      srv.uploadWorkOrderPhoto.mockRejectedValueOnce(rechazo(403, 'X', 'Ya no tienes permiso.'))
      tocar('Reintentar la foto 1')
      expect(await screen.findByText('Ya no tienes permiso.')).toBeInTheDocument()
      srv.deleteWorkOrderPhoto.mockImplementation(async () => (guardado = { ...guardado!, version: 5, photos: [] }))
      await quitarla()
      await waitFor(() => expect(srv.deleteWorkOrderPhoto).toHaveBeenCalledWith('v1', 'e1', 'en-el-servidor', 4))
    })
  })

  it('una que el SERVIDOR rechazó se quita en el momento: no está allá', async () => {
    await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
    await ponerFoto()
    srv.uploadWorkOrderPhoto.mockRejectedValueOnce(rechazo(400, 'X', 'No es una foto.'))
    tocar('Guardar borrador')
    await foto().findByText('No se subió')
    await waitFor(() => expect(boton('Guardar borrador')).toBeEnabled())
    tocar('Quitar la foto 1')
    expect(cuantasFotos()).toBe(0)
    expect(srv.getWorkOrder).not.toHaveBeenCalled()
  })

  it('las lecturas se marcan viejas una sola vez, al terminar de subir o al interrumpirse', async () => {
    const { detail, history } = { detail: workOrderKeys.detail('v1', 'e1'), history: workOrderKeys.history('v1', 'e1') }
    await abrir(encargo({ version: 4, draft: cotizacion(BORRADOR) }))
    for (let i = 0; i < 4; i++) await ponerFoto()
    const marcar = vi.spyOn(cliente, 'invalidateQueries')
    const deVerdad = srv.uploadWorkOrderPhoto.getMockImplementation()!
    srv.uploadWorkOrderPhoto.mockImplementationOnce(deVerdad).mockRejectedValueOnce(rechazo(400, 'X', 'No es una foto.'))
    tocar('Guardar borrador')
    await screen.findByText(/^La cotización se guardó, pero faltó subir una foto\./)
    const marcadas = () => marcar.mock.calls.map(([f]) => f?.queryKey)
    expect(marcadas()).toEqual([detail, history])
    tocar('Reintentar la foto 2')
    await termino()
    expect(srv.uploadWorkOrderPhoto).toHaveBeenCalledTimes(5)
    expect(marcadas()).toEqual([detail, history, detail, history])
    expect(cliente.getQueryData(detail)).toBeUndefined()
  })

  it.each([
    ['ya no está: se quita', {}, true],
    ['ya no está, y alguien más guardó otra cosa: se quita, y lo siguiente no pisa lo ajeno', { version: 6 }, false],
  ])('borrar una foto sin respuesta, y al releer %s', async (_caso, ajeno, seGuarda) => {
    await abrir(encargo({ version: 4, photos: [FOTO], draft: cotizacion(pieza({ photoIds: ['f1'] })) }))
    srv.deleteWorkOrderPhoto.mockImplementation(async () => {
      guardado = { ...guardado!, version: 5, photos: [], draft: cotizacion(pieza({ photoIds: [] })), ...ajeno }
      throw SIN_RED
    })
    tocar('Quitar la foto 1')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(cuantasFotos()).toBe(0))
    await waitFor(() => expect(boton('Guardar borrador')).toBeEnabled())
    expect(screen.queryByText('No se quitó la foto')).toBeNull()
    escribir(precio(), '11000')
    tocar('Guardar borrador')
    if (seGuarda) await termino()
    else expect(await screen.findByText('Este encargo cambió mientras lo editabas')).toBeInTheDocument()
    expect(edicion().expectedVersion).toBe(5)
  })

  it('borrar una foto sin respuesta y sigue ahí: lo dice y no la esconde', async () => {
    await abrir(encargo({ version: 4, photos: [FOTO], draft: cotizacion(pieza({ photoIds: ['f1'] })) }))
    srv.deleteWorkOrderPhoto.mockRejectedValue(SIN_RED)
    tocar('Quitar la foto 1')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    expect(await screen.findByText('No se quitó la foto')).toBeInTheDocument()
    expect(cuantasFotos()).toBe(1)
  })

  it('borrar una foto y entró otra persona: no se sabe, y no se lee a su nombre', async () => {
    await abrir(encargo({ version: 4, photos: [FOTO], draft: cotizacion(pieza({ photoIds: ['f1'] })) }))
    srv.deleteWorkOrderPhoto.mockRejectedValue(OTRA_SESION)
    tocar('Quitar la foto 1')
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
    expect(await screen.findByText(common.guardado.OTRA_SESION)).toBeInTheDocument()
    expect(screen.queryByText('No se quitó la foto')).toBeNull()
    expect(cuantasFotos()).toBe(1)
    expect(srv.getWorkOrder).not.toHaveBeenCalled()
  })

  const DOS = con({ pieces: [BORRADOR.pieces[0], { ...BORRADOR.pieces[0], itemId: 'i-b', title: 'Silla' }] })
  it.each([
    ['de una que nadie ha visto', {}, {}, true],
    ['que ya va en una mandada', { locked: true }, {}, false],
    ['de una que va en lo aprobado', {}, { agreed: cotizacion(DOS, { state: 'ACCEPTED' }) }, false],
    ['de una que va en lo mandado', {}, { pending: cotizacion(DOS, { state: 'SENT' }) }, false],
    ['de una que no va en lo mandado', {}, { pending: cotizacion(BORRADOR, { state: 'SENT' }) }, true],
  ])('quitar una pieza con una foto %s: pregunta, y dice que se borran sólo si se borran', async (_caso, suya, mas, loDice) => {
    await abrir(encargo({ version: 4, photos: [{ ...FOTO, itemId: 'i-b', ...suya }], draft: cotizacion(DOS), ...mas }))
    tocar('Quitar «Pieza 2»')
    const pregunta = await enLaPregunta()
    expect(pregunta.getByText('¿Quitar «Silla»?')).toBeInTheDocument()
    expect(!!pregunta.queryByText(/También se borran sus fotos\./)).toBe(loDice)
    fireEvent.click(pregunta.getByRole('button', { name: 'Quitar' }))
    expect(screen.queryByRole('region', { name: 'Pieza 2' })).toBeNull()
    tocar('Guardar borrador')
    await termino()
    expect(edicion().draft.pieces.map(p => p.title)).toEqual(['Mesa'])
  })
})

describe('Cotizador · salir', () => {
  it('salir con cambios pregunta antes de perderlos', async () => {
    await abrir()
    escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa')
    tocar('Cerrar')
    const pregunta = await screen.findByRole('alertdialog', { name: '¿Salir sin guardar?' })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(within(pregunta).getByRole('button', { name: 'Seguir aquí' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(enPieza().getByLabelText('¿Qué es?')).toHaveValue('Mesa')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Salir sin guardar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('sin cambios se cierra sin preguntar', async () => {
    await abrir(encargo({ draft: cotizacion(BORRADOR) }))
    tocar('Cerrar')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('«Atrás» y los enlaces también preguntan', async () => {
    const { router } = await abrir()
    escribir(enPieza().getByLabelText('¿Qué es?'), 'Mesa')
    await act(() => router.navigate('/otra'))
    fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Salir sin guardar' }))
    expect(await screen.findByText('Otra página')).toBeInTheDocument()
  })

  it('al terminar, quien lo abrió puede navegar sin que nadie pregunte', async () => {
    const { router } = await abrir()
    await llenar()
    onGuardada.mockImplementation(() => void router.navigate('/otra'))
    tocar('Guardar borrador')
    expect(await screen.findByText('Otra página')).toBeInTheDocument()
  })

  it('si no se sabe si se guardó, al salir lo dice', async () => {
    await abrir()
    await llenar()
    srv.createWorkOrder.mockRejectedValueOnce(SIN_RED)
    tocar('Guardar borrador')
    await screen.findByText(/^No sabemos si se guardó/)
    // Un no a la segunda no dice nada de la primera: el SERVIDOR revisa permisos y forma antes de buscar la llave.
    srv.createWorkOrder.mockRejectedValueOnce(rechazo(403, 'X', 'Ya no tienes permiso.'))
    tocar('Guardar borrador')
    await screen.findByText('Ya no tienes permiso.')
    tocar('Cerrar')
    expect((await enLaPregunta()).getByText(/^No sabemos si se guardó\. Si sales, búscala/)).toBeInTheDocument()
  })

  describe('la pantalla ya no está cuando el SERVIDOR contesta', () => {
    async function irseGuardando(accion = 'Guardar y mandar') {
      const { unmount } = await abrir()
      await llenar()
      const pendiente = aplazada<FichaVista>()
      srv.createWorkOrder.mockReturnValueOnce(pendiente.promesa)
      tocar(accion)
      await waitFor(() => expect(srv.createWorkOrder).toHaveBeenCalled())
      unmount()
      return pendiente
    }

    it('dice que no: un aviso que se entiende solo', async () => {
      const { fallar } = await irseGuardando()
      await act(async () => fallar(rechazo(409, 'WORK_ORDER_DISABLED', 'Prende Encargos en Configuración para crear uno.')))
      await waitFor(() =>
        expect(toast.mock.calls).toEqual([
          [
            {
              variant: 'destructive',
              title: 'No se guardó la cotización de Cliente Uno',
              description: 'Prende Encargos en Configuración para crear uno.',
              duration: 10_000,
            },
          ],
        ]),
      )
      expect(onGuardada).not.toHaveBeenCalled()
    })

    it.each([
      ['no contesta: dice que no se sabe y dónde buscarla', SIN_RED, 'Búscala en Encargos antes de hacerla otra vez.'],
      ['entró otra persona: dice que no se sabe y por qué', OTRA_SESION, common.guardado.OTRA_SESION],
    ])('%s', async (_caso, error, description) => {
      const { fallar } = await irseGuardando()
      await act(async () => fallar(error))
      await waitFor(() =>
        expect(toast.mock.calls).toEqual([
          [
            {
              variant: 'destructive',
              title: 'No sabemos si se guardó la cotización de Cliente Uno',
              description,
              duration: 10_000,
            },
          ],
        ]),
      )
    })

    it('se guardó y el SERVIDOR no la dejó mandar: dice que quedó a medias y dónde verla', async () => {
      const { unmount } = await abrir()
      await llenar()
      const pendiente = aplazada<FichaVista>()
      srv.sendWorkOrder.mockReturnValueOnce(pendiente.promesa)
      tocar('Guardar y mandar')
      await waitFor(() => expect(srv.sendWorkOrder).toHaveBeenCalled())
      unmount()
      await act(async () => pendiente.fallar(rechazo(400, 'X', 'Ya no se puede.')))
      await waitFor(() =>
        expect(toast.mock.calls).toEqual([
          [
            {
              variant: 'destructive',
              title: 'La cotización de Cliente Uno (E-0142) se guardó, pero saliste antes de que terminara',
              description: 'Ábrela en Encargos para ver qué le falta.',
              duration: 10_000,
            },
          ],
        ]),
      )
    })

    it('ya se había mandado: el aviso dice eso, y no que quedó a medias', async () => {
      const { unmount } = await abrir()
      await llenar()
      const pendiente = aplazada<FichaVista>()
      srv.sendWorkOrder.mockReturnValueOnce(pendiente.promesa)
      tocar('Guardar y mandar')
      await waitFor(() => expect(srv.sendWorkOrder).toHaveBeenCalled())
      unmount()
      await act(async () => pendiente.contestar({ ...guardado!, version: 2 }))
      await waitFor(() =>
        expect(toast.mock.calls).toEqual([
          [
            {
              title: 'La cotización de Cliente Uno (E-0142) ya se mandó',
              description: 'Ábrela en Encargos para pasarle la liga a tu cliente.',
              duration: 10_000,
            },
          ],
        ]),
      )
      expect(onGuardada).not.toHaveBeenCalled()
    })

    it.each([
      ['dice que no', rechazo(409, 'WORK_ORDER_PHOTO_IN_QUOTE', 'Esa foto ya va en una cotización.'), 'Esa foto ya va en una cotización.'],
      ['no contesta', SIN_RED, 'Ábrela en Encargos para ver si sigue ahí.', 'No sabemos si se quitó una foto'],
      ['entró otra persona', OTRA_SESION, common.guardado.OTRA_SESION, 'No sabemos si se quitó una foto'],
      ['choca', CAMBIO, 'Este encargo cambió mientras lo editabas'],
    ])('borrar una foto, y %s: también avisa', async (_caso, error, description, title = 'No se quitó una foto') => {
      const photos = [{ id: 'f1', itemId: 'i-a', clientKey: 'llave-1', previewUrl: 'https://fotos.test/x', locked: false }]
      const { unmount } = await abrir(encargo({ version: 4, photos, draft: cotizacion(BORRADOR) }))
      const pendiente = aplazada<FichaVista>()
      srv.deleteWorkOrderPhoto.mockReturnValueOnce(pendiente.promesa)
      tocar('Quitar la foto 1')
      fireEvent.click((await enLaPregunta()).getByRole('button', { name: 'Quitar' }))
      await waitFor(() => expect(srv.deleteWorkOrderPhoto).toHaveBeenCalled())
      unmount()
      await act(async () => pendiente.fallar(error))
      await waitFor(() =>
        expect(toast.mock.calls).toEqual([
          [
            {
              variant: 'destructive',
              title: `${title} de la cotización de Cliente Uno (E-0142)`,
              description,
              duration: 10_000,
            },
          ],
        ]),
      )
    })

    it.each(['Guardar y mandar', 'Guardar y aprobar'])('dice que sí a «%s»: no sigue con lo segundo, y lo dice', async accion => {
      const { contestar } = await irseGuardando(accion)
      await act(async () => contestar(encargo({ draft: cotizacion(alta().draft) })))
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ title: 'La cotización de Cliente Uno (E-0142) se guardó, pero saliste antes de que terminara' }),
        ),
      )
      expect(srv.sendWorkOrder).not.toHaveBeenCalled()
      expect(srv.approveWorkOrder).not.toHaveBeenCalled()
      expect(onGuardada).not.toHaveBeenCalled()
    })
  })
})
