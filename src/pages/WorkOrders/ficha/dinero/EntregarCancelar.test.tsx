// Entregar, deshacer, perdonar y cancelar con dinero, desde la ficha completa: la página, `api.ts`, el guardado seguro y TanStack son los de verdad.
// Sólo se finge la red, con un SERVIDOR chico que cumple el contrato. Se comprueba lo que la persona ve y lo que sale. Textos reales de es/.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'
import workOrders from '@/locales/es/workOrders.json'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import type { DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'

const red = vi.hoisted(() => ({ atiende: null as unknown as (config: InternalAxiosRequestConfig) => Promise<unknown> }))
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  return { ...real, default: Object.assign(real.default, { getAdapter: () => (c: InternalAxiosRequestConfig) => red.atiende(c) }) }
})
const { toast, sin } = vi.hoisted(() => ({ toast: vi.fn(() => ({ dismiss: () => {} })), sin: [] as string[] }))
vi.mock('@/hooks/use-toast', () => ({ toast, useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('../../cotizador/CotizadorModal', () => ({ CotizadorModal: () => null }))

import { fichaConDinero } from '../../__fixtures__/fichaConDinero'
import WorkOrderDetailPage from '../../WorkOrderDetailPage'

const {
  conDosAbonos,
  sinCuenta,
  listoYPagado,
  listoYDebe,
  perdonado,
  pagadoConDevolucion,
  entregadoQueDebe,
  entregadoYPagado,
  conAdicional,
} = fichaConDinero

// ---------- El SERVIDOR chico ----------
/** Qué pasa con cada escritura, en orden; sin guion, sale bien. `pierde`: la hace y su respuesta no llega. Un objeto: eso contesta, sin hacer nada. */
type Paso = 'bien' | 'pierde' | 'no-llega' | { status: number; code?: string; required?: string; message: string }
let ficha: FichaVista
let guion: Paso[]
/** Lo que tarda cada respuesta. */
let demora: number
/** ¿El guardado seguro logra saber en qué quedó? */
let averigua: boolean
let hayLecturas: boolean
let escrituras: { ruta: string; cuerpo: Record<string, unknown> }[]
let folios: Map<string, { status: number; data: object }>

const CAMBIO = { status: 409, code: 'WORK_ORDER_CHANGED', message: 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.' }
const SIN_DIA = { status: 400, code: 'WORK_ORDER_DUE_ON', message: 'Falta qué día paga.' }

/** Las cifras nuevas, y lo que con ellas se puede hacer. */
function poner(money: Partial<DineroVista>, mas: Partial<FichaVista> = {}) {
  const nueva = { ...ficha, ...mas, money: { ...ficha.money!, ...money } }
  const debe = nueva.money.remaining > 0
  const vivo = nueva.status === 'ACCEPTED'
  const actions: FichaVista['actions'] =
    nueva.status === 'CANCELLED'
      ? []
      : vivo
        ? [...(debe ? (['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE'] as const) : (['DELIVER'] as const)), 'CANCEL_WITH_MONEY']
        : [...(debe ? (['COLLECT', 'FORGIVE'] as const) : []), 'UNDO_DELIVERY']
  ficha = { ...nueva, actions }
}
/** Otra persona anota un abono en la cuenta que sigue abierta. No sube la versión. */
function abonar(amount: number) {
  const { received, remaining, movements, accounts } = ficha.money!
  const [de] = movements
  const abono = { ...de, id: `n${movements.length}`, amount, refundable: amount, at: new Date().toISOString() }
  poner({
    received: received + amount,
    remaining: remaining - amount,
    accounts: accounts.map(a =>
      a.state === 'OPEN' ? { ...a, remaining: a.remaining - amount, state: a.remaining === amount ? 'PAID' : 'OPEN' } : a,
    ),
    movements: [abono, ...movements],
  })
}
/** Otra persona le cambió algo que no es dinero. */
const otroCambio = () => (ficha = { ...ficha, version: ficha.version + 1 })
/** Regresar todo o una parte de ese abono: si su cuenta sigue abierta, vuelve a deberse. */
function regresar(id: string, amount: number) {
  const { received, remaining, returned, movements, accounts } = ficha.money!
  const de = movements.find(m => m.id === id)!
  const abierta = accounts.some(a => a.orderId === de.orderId && a.state === 'OPEN')
  const refundable = de.refundable - amount
  poner({
    received: received - amount,
    ...(abierta ? { remaining: remaining + amount } : { returned: returned + amount }),
    accounts: accounts.map(a => (abierta && a.orderId === de.orderId ? { ...a, remaining: a.remaining + amount } : a)),
    movements: [
      { ...de, id: `r${movements.length}`, kind: 'REFUND', amount, of: id, refundable: 0, refundWays: [], correctable: false },
      ...movements.map(m => (m === de ? { ...m, refundable, ...(refundable === 0 && { refundWays: [] }) } : m)),
    ],
  })
}
function hacer(ruta: string, cuerpo: Record<string, unknown>): { status: number; data: object } {
  const no = ({ status, ...data }: { status: number }) => ({ status, data })
  const { money, version } = ficha
  const [, que, id] = ruta.split('/')
  if (que === 'payments') {
    if (cuerpo.seenRefundable !== money!.movements.find(m => m.id === id)!.refundable) return no(CAMBIO)
    regresar(id, cuerpo.amount as number)
    return { status: 200, data: ficha }
  }
  if (cuerpo.expectedVersion !== version) return no(CAMBIO)
  const sube = { version: version + 1 }
  if (que === 'deliver') {
    const debe = money!.remaining > 0
    if (debe && !cuerpo.dueOn) return no(SIN_DIA)
    if (debe && cuerpo.expectedRemaining !== money!.remaining) return no(CAMBIO)
    poner({ dueOn: debe ? (cuerpo.dueOn as string) : null, deliveredAt: '2027-01-10T23:12:00.000Z' }, { ...sube, status: 'DELIVERED' })
  }
  if (que === 'undo-delivery') poner({ dueOn: null, deliveredAt: null }, { ...sube, status: 'ACCEPTED' })
  if (que === 'forgive') {
    if (cuerpo.amount !== money!.remaining) return no(CAMBIO)
    poner({ remaining: 0, forgiven: Math.round((money!.forgiven + money!.remaining) * 100) / 100 }, sube)
  }
  if (que === 'cancel') {
    if (cuerpo.keep !== money!.received) return no(CAMBIO)
    poner(
      { remaining: 0 },
      { ...sube, status: 'CANCELLED', cancelledAt: '2027-01-10T23:12:00.000Z', cancelReason: cuerpo.reason as string },
    )
  }
  return { status: 200, data: ficha }
}

function atiende(config: InternalAxiosRequestConfig) {
  const ruta = new URL(config.url!, 'http://x').pathname
  const folio = AxiosHeaders.from(config.headers).get('Idempotency-Key') as string
  const corte = () =>
    new Promise((_, mal) => setTimeout(() => mal(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)), demora))
  const responder = (status: number, data: object, estado?: string) =>
    new Promise((ok, mal) => {
      const headers = { 'content-type': 'application/json', 'x-envio-unico': 'sesion-a', ...(estado && { 'x-envio-estado': estado }) }
      const response = { status, statusText: '', headers, config, data: JSON.stringify(data), request: {} }
      const vale = config.validateStatus ? config.validateStatus(status) : true
      setTimeout(
        () => (vale ? ok(response) : mal(new AxiosError(`status ${status}`, 'ERR_BAD_REQUEST', config, {}, response as never))),
        demora,
      )
    })
  if (config.method === 'get') {
    const que = ruta.split('/work-orders/')[1]
    if (!hayLecturas) return corte()
    if (que === 'settings') return responder(200, { available: true, enabled: true, stages: [], itemNoun: 'pieza', markupPercent: 30 })
    if (que.endsWith('/history')) return responder(200, { events: [], total: 0 })
    return responder(200, que === 'cash-registers' ? { open: [], usesCash: false } : ficha)
  }
  if (ruta.endsWith('/envios/cerrar')) {
    if (!averigua) return responder(409, { message: 'x' }, 'sin-saber')
    const hecho = folios.get(folio)
    return hecho ? responder(hecho.status, hecho.data, 'hecho') : responder(409, { message: 'x' }, 'cerrado')
  }
  const paso = guion.shift() ?? 'bien'
  const envio = { ruta: ruta.split('/work-orders/')[1], cuerpo: JSON.parse(config.data as string) }
  escrituras.push(envio)
  if (paso === 'no-llega') return corte()
  const hecho = typeof paso === 'object' ? { status: paso.status, data: { ...paso, status: undefined } } : hacer(envio.ruta, envio.cuerpo)
  folios.set(folio, hecho)
  return paso === 'pierde' ? corte() : responder(hecho.status, hecho.data, 'nuevo')
}

// ---------- La persona ----------
let qc: QueryClient
/** De a pocos: React pinta al acabar cada `act`, y lo que se pinta pide lo siguiente (los ajustes, luego la ficha). */
async function pasan(ms: number) {
  const paso = Math.max(10, ms / 20)
  for (let van = 0; van < ms; van += paso) await act(() => vi.advanceTimersByTimeAsync(Math.min(paso, ms - van)))
}
/** Lo que tarda el guardado seguro en averiguar, y de sobra. */
const YA_AVERIGUO = 3_000
/** Se releyó, y ya pasó el rato del toque de más. */
const YA_ABRIO = 600
const ventana = () => within(screen.getByRole('alertdialog'))
const cerrada = () => expect(screen.queryByRole('alertdialog')).toBeNull()
const boton = (name: string | RegExp) => ventana().getByRole('button', { name })
const confirmar = () => document.querySelector<HTMLButtonElement>('[data-tour$="-confirm"]')!
const arriba = () =>
  ventana()
    .queryAllByRole('alert')
    .filter(a => a.dataset.slot === 'alert' || !a.id)
    .map(a => a.textContent)
const nota = () =>
  ventana()
    .queryAllByRole('status')
    .map(n => n.textContent)
const mandar = async (ms = 50) => {
  fireEvent.click(confirmar())
  await pasan(ms)
}
/** Lo que dice en rojo junto a ese campo. */
const junto = (campo: HTMLElement) => document.getElementById(campo.getAttribute('aria-describedby') ?? '')?.textContent
const DIA = '¿Qué día te lo paga?'
const dia = () => ventana().getByLabelText<HTMLInputElement>(DIA)
const sinDia = () => expect(ventana().queryByLabelText(DIA)).toBeNull()
const ponerDia = (value: string) => fireEvent.change(dia(), { target: { value } })
const motivo = () => ventana().getByRole<HTMLTextAreaElement>('textbox')
const escribirMotivo = (value: string) => fireEvent.change(motivo(), { target: { value } })
const dice = () => screen.getByRole('alertdialog')

async function entrar(de: FichaVista) {
  ficha = structuredClone(de)
  const router = createMemoryRouter([{ path: '/venues/demo/work-orders/:workOrderId', element: <WorkOrderDetailPage /> }], {
    initialEntries: ['/venues/demo/work-orders/w1'],
  })
  render(
    <QueryClientProvider client={qc}>
      <BreadcrumbProvider>
        <RouterProvider router={router} />
      </BreadcrumbProvider>
    </QueryClientProvider>,
  )
  await pasan(4 * demora + 50)
}
type Que = 'Entregar' | 'Deshacer entrega' | 'Perdonar lo que falta' | 'Cancelar encargo'
/** A la vista en el encabezado, o en su «⋯». */
function tocar(que: Que) {
  const encabezado = within(screen.getByRole('banner'))
  const suelto = encabezado.queryByRole('button', { name: que })
  if (suelto) return fireEvent.click(suelto)
  fireEvent.keyDown(encabezado.getByRole('button', { name: 'Más acciones' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: que }))
}
async function abrir(que: Que, de: FichaVista) {
  await entrar(de)
  tocar(que)
  await pasan(YA_ABRIO)
}
const DUDA = 'No sabemos si quedó. Intenta otra vez: no se hace dos veces.'
const YA_NO = 'Este encargo cambió y esto ya no se puede hacer. Cierra y revisa cómo quedó.'
const CAMBIÓ = 'Este encargo cambió mientras lo tenías abierto.'
const conDinero = (de: FichaVista, money: Partial<DineroVista>, mas: Partial<FichaVista> = {}): FichaVista => ({
  ...de,
  ...mas,
  money: { ...de.money!, ...money },
})

beforeEach(async () => {
  await i18next.use(initReactI18next).init({
    lng: 'es',
    resources: { es: { common, payment, workOrders } },
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  })
  vi.useFakeTimers({ now: new Date('2027-01-10T23:12:00Z') }) // 5:12 p.m. en la sucursal
  sin.length = 0
  guion = []
  demora = 10
  averigua = true
  hayLecturas = true
  escrituras = []
  folios = new Map()
  toast.mockClear()
  qc = new QueryClient()
  red.atiende = atiende
})
afterEach(() => {
  qc.clear()
  vi.useRealTimers()
})

describe('Entregar', () => {
  it('pagado: un toque, sin día', async () => {
    await abrir('Entregar', listoYPagado)
    expect(screen.getByRole('alertdialog', { name: '¿Entregar E-0142?' })).toHaveAccessibleDescription('Ana · Ya está pagado completo.')
    sinDia()
    expect(ventana().queryByText(/Falta terminar/)).toBeNull()
    expect(confirmar()).toHaveTextContent(/^Entregar$/)
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/deliver', cuerpo: { expectedVersion: 7, expectedRemaining: 0 } }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se entregó E-0142', description: undefined })
    expect(screen.getByRole('banner')).toHaveTextContent('Entregado')
  })

  it('con piezas por terminar lo dice, y no frena', async () => {
    await abrir('Entregar', {
      ...perdonado,
      items: [
        { id: 'i1', title: 'Mesa', stageId: 's1', ready: false },
        { id: 'i2', title: 'Banca', stageId: null, ready: true },
        { id: 'i3', title: 'Silla', stageId: 's1', ready: false },
      ],
    })
    expect(ventana().getByText('Falta terminar: Mesa, Silla.')).toBeInTheDocument()
    await mandar()
    cerrada()
    expect(escrituras).toHaveLength(1)
  })

  it('🔴 debiendo: dice cuánto, pide el día y manda lo que falta', async () => {
    await abrir('Entregar', conDinero(listoYDebe, { agreed: 3300, remaining: 3000 }))
    expect(dice()).toHaveAccessibleDescription('Ana · Debe $3,000.00. Se lo lleva y te lo paga después.')
    expect(confirmar()).toHaveTextContent(/^Entregar debiendo \$3,000\.00$/)
    expect(dia()).toHaveValue('')
    expect(junto(dia())).toBeUndefined()
    await mandar()
    expect(junto(dia())).toBe('Escoge qué día te lo paga.')
    expect(dia()).toHaveFocus()
    ponerDia('2027-01-09')
    await mandar()
    expect(junto(dia())).toBe('Ese día ya pasó. Escoge hoy o uno después.')
    expect(escrituras).toEqual([])
    ponerDia('2027-01-15')
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/deliver', cuerpo: { expectedVersion: 7, expectedRemaining: 3000, dueOn: '2027-01-15' } }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se entregó E-0142', description: 'Debe $3,000.00' })
  })

  it('🔴 «Falta» cambió desde que lo vio: manda la cifra nueva, y se nota', async () => {
    await entrar(listoYDebe)
    regresar('p1', 100)
    tocar('Entregar')
    expect(confirmar()).toBeDisabled() // todavía con lo de antes
    expect(nota().join()).not.toContain('Ahora falta')
    await pasan(YA_ABRIO)
    expect(nota()).toEqual(['Ahora falta $800.00.'])
    expect(confirmar()).toHaveTextContent('Entregar debiendo $800.00')
    ponerDia('2027-01-15')
    await mandar()
    expect(escrituras[0].cuerpo).toMatchObject({ expectedRemaining: 800 })
    cerrada()
  })

  it('🔴 cambió con la ventana abierta: arriba la cifra nueva, el día sigue y hay que tocar otra vez', async () => {
    await abrir('Entregar', listoYDebe)
    expect(nota()).toEqual([])
    ponerDia('2027-01-15')
    regresar('p1', 100)
    await mandar()
    expect(arriba()).toEqual([`${CAMBIÓ} Ahora falta $800.00.`])
    expect(nota()).toEqual([])
    expect(dia()).toHaveValue('2027-01-15')
    expect(ficha.status).toBe('ACCEPTED')
    await pasan(500) // la cifra es otra: primero se alcanza a leer
    await mandar()
    expect(escrituras.map(e => e.cuerpo.expectedRemaining)).toEqual([700, 800])
    cerrada()
  })

  it('🔴 debía y ya pagó: se entrega sin pedir día', async () => {
    await entrar(listoYDebe)
    abonar(700)
    tocar('Entregar')
    await pasan(YA_ABRIO)
    sinDia()
    expect(nota()).toEqual(['Ya no debe nada.'])
    expect(dice()).toHaveAccessibleDescription('Ana · Ya está pagado completo.')
    expect(confirmar()).toHaveTextContent(/^Entregar$/)
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ expectedVersion: 7, expectedRemaining: 0 })
  })
  it('🔴 pagó con la ventana abierta: arriba lo dice, y hay que tocar otra vez', async () => {
    await abrir('Entregar', listoYDebe)
    ponerDia('2027-01-15')
    abonar(700)
    otroCambio()
    await mandar()
    expect(arriba()).toEqual([`${CAMBIÓ} Ya no debe nada.`])
    expect(ficha.status).toBe('ACCEPTED')
  })

  it('🔴 estaba pagado y ya debe: no se fía sin escoger el día', async () => {
    await entrar(listoYPagado)
    poner({ remaining: 500 })
    tocar('Entregar')
    await pasan(YA_ABRIO)
    expect(nota()).toEqual(['Ahora falta $500.00.'])
    await mandar()
    expect(dia()).toHaveFocus()
    expect(escrituras).toEqual([])
  })

  describe('estaba pagado, ya debe y esta persona no puede fiar', () => {
    const HACE_FALTA = 'Faltan $500.00. Para entregarlo así hace falta el permiso de entregar debiendo. Pídeselo a tu gerente.'
    /** Otra persona le regresó dinero. A ésta, el SERVIDOR no le deja ni entregar ni entregar debiendo. */
    const yaDebe = () => {
      poner({ remaining: 500 })
      ficha = { ...ficha, actions: ficha.actions!.filter(a => a !== 'DELIVER_OWING' && a !== 'FORGIVE') }
    }
    beforeEach(() => void sin.push('work-orders:credit'))
    it('🔴 al releer dice qué permiso falta, no que «ya no se puede»', async () => {
      await entrar(listoYPagado)
      yaDebe()
      tocar('Entregar')
      await pasan(YA_ABRIO)
      expect(arriba()).toEqual([HACE_FALTA])
      expect(confirmar()).toBeDisabled()
      sinDia()
    })
    it('🔴 y también si se enteró al mandarlo', async () => {
      await abrir('Entregar', listoYPagado)
      yaDebe()
      otroCambio()
      await mandar()
      expect(arriba()).toEqual([HACE_FALTA])
      expect(confirmar()).toBeDisabled()
    })
    it.each<[string, Partial<FichaVista>]>([
      ['ya lo entregaron', { status: 'DELIVERED' }],
      ['tiene un cambio por aprobar', { pending: { ...listoYPagado.agreed!, state: 'SENT' } }],
    ])('🔴 si %s, lo que falta no es el permiso: no lo pide', async (_, cambio) => {
      await entrar(listoYPagado)
      poner({}, cambio)
      yaDebe()
      ficha = { ...ficha, actions: [] }
      tocar('Entregar')
      await pasan(YA_ABRIO)
      expect(arriba()).toEqual([YA_NO])
    })
  })

  it('🔴 si al releer ya no se puede, el botón se apaga y lo dice', async () => {
    await entrar(listoYDebe)
    hacer('w1/deliver', { expectedVersion: 7, expectedRemaining: 700, dueOn: '2027-01-20' })
    tocar('Entregar')
    await pasan(YA_ABRIO)
    expect(arriba()).toEqual([YA_NO])
    expect(confirmar()).toBeDisabled()
    sinDia()
    expect(dice()).toHaveAccessibleDescription('E-0142 · Ana')
  })

  it('el «no» del día va junto al día; el del cambio sin aprobar, arriba', async () => {
    await abrir('Entregar', listoYDebe)
    guion = [
      { status: 400, code: 'WORK_ORDER_DUE_ON', message: 'Ese día es de más de un año.' },
      { status: 409, message: 'Falta que apruebe el cambio.' },
    ]
    ponerDia('2028-06-15')
    await mandar()
    expect(junto(dia())).toBe('Ese día es de más de un año.')
    expect(arriba()).toEqual([])
    ponerDia('2027-01-15')
    await mandar()
    expect(arriba()).toEqual(['Falta que apruebe el cambio.'])
  })

  describe('se pierde la respuesta', () => {
    beforeEach(() => void (averigua = false))
    it.each([
      ['pagado', listoYPagado, null],
      ['debiendo', listoYDebe, '2027-01-15'],
    ])('🔴 %s: la ficha ya lo trae, así que quedó', async (_, de, dueOn) => {
      await abrir('Entregar', de)
      if (dueOn) ponerDia(dueOn)
      guion = ['pierde']
      await mandar(YA_AVERIGUO)
      cerrada()
      expect(escrituras).toHaveLength(1)
    })
    it('🔴 al llegar ya no debía nada: quedó, sin el día que se escogió', async () => {
      await abrir('Entregar', listoYDebe)
      ponerDia('2027-01-15')
      abonar(700)
      guion = ['pierde']
      await mandar(YA_AVERIGUO)
      cerrada()
      expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se entregó E-0142', description: undefined })
    })
    it('🔴 lo entregó otra persona con otro día: no fue la nuestra, y se ve qué se mandó', async () => {
      await abrir('Entregar', listoYDebe)
      ponerDia('2027-01-15')
      guion = ['no-llega']
      hacer('w1/deliver', { expectedVersion: 7, expectedRemaining: 700, dueOn: '2027-01-20' })
      await mandar(YA_AVERIGUO)
      expect(arriba()).toEqual([DUDA])
      expect(ventana().getByText('Debe $700.00 · Paga el 15 ene')).toBeInTheDocument()
      sinDia()
      expect(boton('Cerrar')).toBeEnabled()
      await mandar()
      expect(escrituras[1]).toEqual(escrituras[0])
      expect(arriba()).toEqual([YA_NO])
      expect(confirmar()).toBeDisabled()
    })
    it('🔴 no llegó y alguien cambió otra cosa: no se da por entregado', async () => {
      await abrir('Entregar', listoYPagado)
      guion = ['no-llega']
      otroCambio()
      await mandar(YA_AVERIGUO)
      expect(arriba()).toEqual([DUDA])
    })
    it('🔴 ya había cambiado «Falta» al abrirla: en duda sólo se ve lo que se mandó', async () => {
      await entrar(listoYDebe)
      abonar(100)
      tocar('Entregar')
      await pasan(YA_ABRIO)
      ponerDia('2027-01-15')
      guion = ['no-llega']
      await mandar(YA_AVERIGUO)
      expect(nota().join()).not.toContain('Ahora falta')
      expect(ventana().getByText('Debe $600.00 · Paga el 15 ene')).toBeInTheDocument()
    })
    it('🔴 no llegó y alguien abonó: sigue diciendo lo que se mandó, y repetir no fía otra cifra', async () => {
      await abrir('Entregar', listoYDebe)
      ponerDia('2027-01-15')
      guion = ['no-llega']
      abonar(200)
      await mandar(YA_AVERIGUO)
      expect(arriba()).toEqual([DUDA])
      expect(dice()).toHaveAccessibleDescription('Ana · Debe $700.00. Se lo lleva y te lo paga después.')
      expect(confirmar()).toHaveTextContent('Intentar otra vez')
      await mandar()
      expect(arriba()).toEqual([`${CAMBIÓ} Ahora falta $500.00.`])
      expect(ficha.status).toBe('ACCEPTED')
    })
  })
})

// La ficha se relee sola, y al quedar llega antes de que la ventana se cierre.
it('🔴 mientras se manda, la ventana sigue diciendo lo que se tocó', async () => {
  await abrir('Entregar', listoYDebe)
  ponerDia('2027-01-15')
  demora = 3_000
  fireEvent.click(confirmar())
  await pasan(1_000)
  abonar(200)
  act(() => void qc.setQueryData(['work-orders', 'v1', 'detail', 'w1'], ficha))
  await pasan(20)
  expect(dice()).toHaveAccessibleDescription('Ana · Debe $700.00. Se lo lleva y te lo paga después.')
})

describe('Deshacer entrega', () => {
  it('dice qué pasa, sale con la versión y vuelve a su etapa', async () => {
    await abrir('Deshacer entrega', entregadoQueDebe)
    expect(screen.getByRole('alertdialog', { name: '¿Deshacer la entrega de E-0142?' })).toHaveAccessibleDescription(
      'Vuelve a su etapa. Lo que pagó se queda como está.',
    )
    expect(confirmar()).toHaveTextContent('Deshacer entrega')
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/undo-delivery', cuerpo: { expectedVersion: 7 } }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se deshizo la entrega de E-0142' })
    expect(screen.getByRole('banner')).not.toHaveTextContent('Entregado')
  })
  it('🔴 otra persona ya la deshizo: lo dice y no deja', async () => {
    await entrar(entregadoYPagado)
    hacer('w1/undo-delivery', { expectedVersion: 7 })
    tocar('Deshacer entrega')
    await pasan(YA_ABRIO)
    expect(arriba()).toEqual([YA_NO])
    expect(confirmar()).toBeDisabled()
  })
  it.each(['pierde', 'no-llega'] as const)('🔴 sin respuesta (%s): sólo queda si ya no se ve entregado', async paso => {
    await abrir('Deshacer entrega', entregadoYPagado)
    averigua = false
    guion = [paso]
    // Otro cambio también sube la versión: no basta con eso.
    if (paso === 'no-llega') otroCambio()
    await mandar(YA_AVERIGUO)
    if (paso === 'pierde') return cerrada()
    expect(arriba()).toEqual([DUDA])
    expect(toast).not.toHaveBeenCalledWith({ title: 'Se deshizo la entrega de E-0142' })
  })
})

describe('Perdonar lo que falta', () => {
  it('🔴 dice cuánto y qué pasa, pide el motivo y manda todo lo que falta', async () => {
    await abrir(
      'Perdonar lo que falta',
      conDinero(perdonado, { forgiven: 0, remaining: 300, accounts: conDosAbonos.money.accounts }, { actions: ['FORGIVE'] }),
    )
    expect(screen.getByRole('alertdialog', { name: '¿Perdonar lo que falta de E-0142?' })).toHaveAccessibleDescription(
      'Se le perdonan $300.00. Queda pagado y cuenta como venta de hoy.',
    )
    expect(confirmar()).toHaveTextContent(/^Perdonar \$300\.00$/)
    expect(junto(motivo())).toBeUndefined()
    escribirMotivo('   ')
    await mandar()
    expect(junto(motivo())).toBe('Escribe por qué se lo perdonas.')
    expect(motivo()).toHaveFocus()
    escribirMotivo('a'.repeat(501))
    await mandar()
    expect(junto(motivo())).toBe('Usa hasta 500 caracteres. Llevas 501.')
    expect(escrituras).toEqual([])
    escribirMotivo('  Salió con un detalle ')
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/forgive', cuerpo: { expectedVersion: 7, amount: 300, reason: 'Salió con un detalle' } }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se perdonaron $300.00 en E-0142' })
  })
  it.each([
    ['sin nada recibido no hay venta', sinCuenta, 'Se le perdonan $1,000.00. Ya no debe nada.'],
    [
      'con la principal ya pagada, sólo cuenta lo que faltaba por contar',
      conAdicional,
      'Se le perdonan $300.00. Ya no debe nada. Lo que todavía no era venta cuenta como venta de hoy.',
    ],
    [
      'con lo recibido ya devuelto, tampoco',
      conDinero(listoYDebe, { received: 0, remaining: 1000, accounts: [{ ...listoYDebe.money.accounts[0], remaining: 1000 }] }),
      'Se le perdonan $1,000.00. Ya no debe nada.',
    ],
  ])('🔴 %s', async (_, de, texto) => {
    await abrir('Perdonar lo que falta', de)
    expect(dice()).toHaveAccessibleDescription(texto)
  })
  it('🔴 le acaban de quitar el permiso: dice cuál le falta, en español, y el motivo sigue', async () => {
    await abrir('Perdonar lo que falta', listoYDebe)
    escribirMotivo('Salió con un detalle')
    guion = [{ status: 403, required: 'work-orders:credit', message: "Permission 'work-orders:credit' required" }]
    await mandar()
    expect(arriba()).toEqual(['Para esto hace falta el permiso de entregar debiendo. Pídeselo a tu gerente.'])
    expect(motivo()).toHaveValue('Salió con un detalle')
  })
  it('🔴 cambió: la cifra nueva arriba, el motivo sigue y se perdona lo de ahora', async () => {
    await abrir('Perdonar lo que falta', listoYDebe)
    escribirMotivo('Salió con un detalle')
    abonar(200)
    await mandar()
    expect(arriba()).toEqual([`${CAMBIÓ} Ahora falta $500.00.`])
    expect(motivo()).toHaveValue('Salió con un detalle')
    expect(confirmar()).toHaveTextContent('Perdonar $500.00')
    await pasan(500) // la cifra es otra: primero se alcanza a leer
    await mandar()
    expect(escrituras.map(e => e.cuerpo.amount)).toEqual([700, 500])
    cerrada()
  })
  it('🔴 ya faltaba otra cifra al abrirla: se nota sin tener que tocar', async () => {
    await entrar(listoYDebe)
    abonar(200)
    tocar('Perdonar lo que falta')
    await pasan(YA_ABRIO)
    expect(nota()).toEqual(['Ahora falta $500.00.'])
  })
  it('🔴 lo pagó mientras tanto: ya no hay qué perdonar', async () => {
    await entrar(listoYDebe)
    abonar(700)
    tocar('Perdonar lo que falta')
    await pasan(YA_ABRIO)
    expect(arriba()).toEqual([YA_NO])
    expect(nota()).toEqual([])
    expect(dice()).toHaveAccessibleDescription('E-0142 · Ana')
    expect(confirmar()).toBeDisabled()
    expect(confirmar()).toHaveTextContent(/^Perdonar$/)
  })
  it('🔴 sin respuesta, y ahora falta $0 porque pagó: no se perdonó nada', async () => {
    await abrir('Perdonar lo que falta', listoYDebe)
    escribirMotivo('Salió con un detalle')
    averigua = false
    guion = ['no-llega']
    abonar(700)
    otroCambio()
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
    expect(ventana().getByText('$700.00 · Salió con un detalle')).toBeInTheDocument()
    expect(dice()).toHaveAccessibleDescription(/^Se le perdonan \$700\.00\./)
  })
  it('🔴 sin respuesta, pero sí se perdonó: también si ya se le había perdonado algo, con centavos', async () => {
    await abrir('Perdonar lo que falta', conDinero(listoYDebe, { forgiven: 100.1, remaining: 110.23 }))
    escribirMotivo('Salió con un detalle')
    averigua = false
    guion = ['pierde']
    await mandar(YA_AVERIGUO)
    cerrada()
    expect(escrituras).toHaveLength(1)
  })
})

describe('Cancelar con dinero', () => {
  /** Cada abono que se puede regresar: qué es, cuánto y su botón. */
  const abonos = () =>
    ventana()
      .queryAllByRole('listitem')
      .map(r => r.textContent)
  const devolver = (cual: RegExp) => boton(cual)
  const seQueda = () => ventana().queryByText(/^Se queda el negocio/)?.textContent
  const venta = () => ventana().queryByText(/venta/)?.textContent

  it('🔴 dice cuánto se queda y lo manda en `keep`, con el motivo', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    expect(screen.getByRole('alertdialog', { name: '¿Cancelar E-0142?' })).toHaveAccessibleDescription(
      'No se puede deshacer. Tu cliente verá en su liga que se canceló. El motivo sólo lo ve tu equipo.',
    )
    expect(ventana().getByText('Recibiste $500.00. Lo que no le devuelvas se lo queda el negocio.')).toBeInTheDocument()
    expect(abonos()).toEqual(['Tarjeta de Crédito9 ene 2027, 12:30 p.m.$200.00Devolver', 'Efectivo9 ene 2027, 11:12 a.m.$300.00Devolver'])
    expect(seQueda()).toBe('Se queda el negocio: $500.00')
    expect(venta()).toBe('Cuenta como venta de hoy.')
    expect(confirmar()).toHaveTextContent(/^Cancelar y quedarme con \$500\.00$/)
    expect(boton('Volver')).toBeEnabled()
    await mandar()
    expect(junto(motivo())).toBe('Escribe por qué se cancela.')
    expect(motivo()).toHaveFocus()
    expect(escrituras).toEqual([])
    escribirMotivo('  Ya no lo quiso ')
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/cancel', cuerpo: { expectedVersion: 7, reason: 'Ya no lo quiso', keep: 500 } }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se canceló E-0142' })
    expect(screen.getByText('Motivo: Ya no lo quiso')).toBeInTheDocument()
  })

  it('🔴 devolver uno y volver: el motivo sigue, la cifra es la nueva y ése ya no sale', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    fireEvent.click(devolver(/^Devolver: Efectivo, \$300\.00/))
    await pasan(50)
    expect(screen.getByRole('alertdialog', { name: 'Le regreso dinero' })).toBeInTheDocument()
    fireEvent.click(boton('Todo: $300.00'))
    fireEvent.click(ventana().getByRole('radio', { name: 'Transferencia Bancaria' }))
    await mandar(YA_ABRIO)
    expect(screen.getByRole('alertdialog', { name: '¿Cancelar E-0142?' })).toBeInTheDocument()
    expect(motivo()).toHaveValue('Ya no lo quiso')
    expect(abonos()).toHaveLength(1)
    expect(seQueda()).toBe('Se queda el negocio: $200.00')
    expect(nota()).toEqual([]) // lo hizo esta persona: no hay nada que avisarle
    expect(toast).not.toHaveBeenCalled() // ya lo dice la lista, y en el teléfono taparía el título
    await mandar()
    expect(escrituras.map(e => e.ruta)).toEqual(['w1/payments/p1/refund', 'w1/cancel'])
    expect(escrituras[1].cuerpo).toEqual({ expectedVersion: 7, reason: 'Ya no lo quiso', keep: 200 })
    cerrada()
  })

  it('🔴 lo que se regresa para cancelar no vuelve a deberse: no lo dice; desde «Dinero», sí', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    fireEvent.click(devolver(/^Devolver: Efectivo, \$300\.00/))
    await pasan(50)
    fireEvent.click(boton('Todo: $300.00'))
    expect(confirmar()).toHaveTextContent('Le regreso $300.00')
    expect(ventana().queryByText(/Vuelven a deberse/)).toBeNull()
    fireEvent.click(boton('Cancelar'))
    await pasan(YA_ABRIO)
    fireEvent.click(boton('Volver'))
    await pasan(50)
    fireEvent.keyDown(screen.getByRole('button', { name: /^Más acciones: Efectivo/ }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Le regreso dinero' }))
    await pasan(50)
    fireEvent.click(boton('Todo: $300.00'))
    expect(ventana().getByText('Vuelven a deberse $300.00.')).toBeInTheDocument()
  })

  it('🔴 si se arrepiente de devolver, también vuelve con el motivo', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    fireEvent.click(devolver(/\$300\.00/))
    await pasan(50)
    fireEvent.click(boton('Cancelar'))
    await pasan(YA_ABRIO)
    expect(motivo()).toHaveValue('Ya no lo quiso')
    expect(seQueda()).toBe('Se queda el negocio: $500.00')
    fireEvent.click(boton('Volver'))
    await pasan(50)
    cerrada()
    tocar('Cancelar encargo')
    await pasan(YA_ABRIO)
    expect(motivo()).toHaveValue('Ya no lo quiso')
  })

  it('🔴 al volver, el toque de más de «Le regreso» no cancela', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    fireEvent.click(devolver(/\$300\.00/))
    await pasan(50)
    fireEvent.click(boton('Todo: $300.00'))
    fireEvent.click(ventana().getByRole('radio', { name: 'Transferencia Bancaria' }))
    await mandar(100)
    expect(seQueda()).toBe('Se queda el negocio: $200.00')
    await mandar(100)
    expect(ficha.status).toBe('ACCEPTED')
    expect(confirmar()).toBeDisabled()
    await pasan(500)
    expect(confirmar()).toBeEnabled()
  })

  it('desde el renglón de «Dinero», regresar no abre Cancelar, y sí avisa que quedó', async () => {
    await entrar(conDosAbonos)
    fireEvent.keyDown(screen.getByRole('button', { name: /^Más acciones: Efectivo/ }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Le regreso dinero' }))
    await pasan(50)
    fireEvent.click(boton('Todo: $300.00'))
    fireEvent.click(ventana().getByRole('radio', { name: 'Transferencia Bancaria' }))
    await mandar(YA_ABRIO)
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se anotó que le regresaste $300.00 en E-0142' })
  })

  it('🔴 `keep` viejo: arriba, con la cifra nueva y el motivo intacto; hay que tocar otra vez', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    abonar(100)
    await mandar()
    expect(arriba()).toEqual([`${CAMBIÓ} Ahora el negocio se queda con $600.00.`])
    expect(motivo()).toHaveValue('Ya no lo quiso')
    expect(confirmar()).toHaveTextContent('Cancelar y quedarme con $600.00')
    expect(ficha.status).toBe('ACCEPTED')
    await pasan(500) // la cifra es otra: primero se alcanza a leer
    await mandar()
    expect(escrituras.map(e => e.cuerpo.keep)).toEqual([500, 600])
    cerrada()
  })
  it('🔴 ya era otra cifra al abrirla: se nota sin tener que tocar', async () => {
    await entrar(conDosAbonos)
    abonar(100)
    tocar('Cancelar encargo')
    await pasan(YA_ABRIO)
    expect(nota()).toEqual(['Ahora el negocio se queda con $600.00.'])
  })

  it('🔴 devuelto todo: no se queda nada y no cuenta como venta', async () => {
    await entrar(conDosAbonos)
    regresar('p1', 300)
    regresar('p2', 200)
    void qc.invalidateQueries()
    await pasan(50)
    tocar('Cancelar encargo')
    await pasan(YA_ABRIO)
    expect(abonos()).toEqual([])
    expect(ventana().queryByText(/^Recibiste/)).toBeNull()
    expect(seQueda()).toBe('Se queda el negocio: $0.00')
    expect(venta()).toBeUndefined()
    expect(confirmar()).toHaveTextContent(/^Cancelar encargo$/)
    escribirMotivo('Ya no lo quiso')
    await mandar()
    expect(escrituras[0].cuerpo).toMatchObject({ keep: 0 })
    cerrada()
  })
  it.each([
    ['ya pagado completo', pagadoConDevolucion, 'Se queda el negocio: $900.00', 'Esa venta ya se contó: no cambia.'],
    [
      'pagado, y un adicional a medias',
      conAdicional,
      'Se queda el negocio: $1,200.00',
      'Lo que todavía no era venta cuenta como venta de hoy.',
    ],
    [
      'pagado, y un adicional sin abonos',
      conDinero(conAdicional, {
        received: 1000,
        remaining: 500,
        accounts: conAdicional.money.accounts.map(a => (a.additional ? { ...a, remaining: a.total } : a)),
      }),
      'Se queda el negocio: $1,000.00',
      'Esa venta ya se contó: no cambia.',
    ],
  ])('🔴 %s: no dice que todo es venta de hoy', async (_, de, queda, texto) => {
    await abrir('Cancelar encargo', de)
    expect(seQueda()).toBe(queda)
    expect(venta()).toBe(texto)
  })

  it('🔴 lo de antes de usar Avoqado no se devuelve aquí ni cuenta en lo que se queda', async () => {
    await abrir('Cancelar encargo', conDinero(conDosAbonos, { receivedBefore: 200 }))
    expect(ventana().getByText('Antes de usar Avoqado recibiste $200.00: eso lo arreglas aparte.')).toBeInTheDocument()
    expect(seQueda()).toBe('Se queda el negocio: $500.00')
    escribirMotivo('Ya no lo quiso')
    await mandar()
    expect(escrituras[0].cuerpo).toMatchObject({ keep: 500 })
  })
  it('sin nada de antes, no se menciona', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    expect(ventana().queryByText(/Antes de usar Avoqado/)).toBeNull()
  })

  it('una parte ya devuelta, una corrección y una propina: lo que todavía se puede regresar de cada uno', async () => {
    const [p2, p1] = listoYPagado.money.movements
    const movements: MovimientoVista[] = [
      p2,
      { ...p1, id: 'p3', correction: true, amount: 50, refundable: 50 },
      { ...p1, refundable: 120 },
      { ...p1, id: 'p0', refundable: 0, refundWays: [] },
    ]
    await abrir('Cancelar encargo', conDinero(listoYPagado, { movements }, { link: null }))
    expect(abonos()).toEqual([
      'Tarjeta de Crédito9 ene 2027, 12:30 p.m. · con propina$770.00Devolver',
      'Corrección · Efectivo9 ene 2027, 11:12 a.m.$50.00Devolver',
      'Efectivo9 ene 2027, 11:12 a.m.$120.00Devolver',
    ])
    expect(dice()).toHaveAccessibleDescription('No se puede deshacer.') // nunca se mandó: no tiene liga
  })

  it('🔴 hasta releer no se manda ni se devuelve; si no se pudo, lo dice y «Reintentar» lo arregla', async () => {
    await entrar(conDosAbonos)
    hayLecturas = false
    tocar('Cancelar encargo')
    await pasan(10_000)
    escribirMotivo('Ya no lo quiso')
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(confirmar()).toBeDisabled()
    expect(devolver(/\$300\.00/)).toBeDisabled()
    hayLecturas = true
    fireEvent.click(boton('Reintentar'))
    await pasan(50)
    expect(confirmar()).toBeEnabled()
    expect(motivo()).toHaveValue('Ya no lo quiso')
  })

  it('🔴 otra persona ya lo canceló: lo dice, no ofrece devolver ni cancelar, y lo escrito sigue', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    hacer('w1/cancel', { expectedVersion: 7, reason: 'Otro motivo', keep: 500 })
    await mandar()
    expect(arriba()).toEqual([YA_NO])
    expect(abonos()).toEqual([])
    expect(seQueda()).toBeUndefined()
    expect(motivo()).toHaveValue('Ya no lo quiso')
    expect(confirmar()).toBeDisabled()
  })
  it('🔴 sin el permiso va arriba, con el texto del SERVIDOR', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    guion = [{ status: 403, message: 'Para cancelar un encargo con dinero necesitas el permiso de devolver.' }]
    await mandar()
    expect(arriba()).toEqual(['Para cancelar un encargo con dinero necesitas el permiso de devolver.'])
    expect(motivo()).toHaveValue('Ya no lo quiso')
  })

  it('🔴 se pierde la respuesta, pero ya se ve cancelado: quedó', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    averigua = false
    guion = ['pierde']
    await mandar(YA_AVERIGUO)
    cerrada()
    expect(escrituras).toHaveLength(1)
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se canceló E-0142' })
  })
  it('🔴 no llegó y lo canceló otra persona, por otra cosa: no fue la nuestra', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    averigua = false
    guion = ['no-llega']
    hacer('w1/cancel', { expectedVersion: 7, keep: 500, reason: 'Se mudó' })
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
    expect(ventana().getByText('Se queda el negocio: $500.00 · Ya no lo quiso')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
    await mandar()
    expect(escrituras[1]).toEqual(escrituras[0])
    expect(arriba()).toEqual([YA_NO])
    expect(screen.getByText('Motivo: Se mudó')).toBeInTheDocument()
  })
  it('🔴 no llegó y alguien cambió otra cosa: no se da por cancelado', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    averigua = false
    guion = ['no-llega']
    otroCambio()
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
  })
  it('🔴 no llegó y alguien abonó: repetir no se queda con otra cifra', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    averigua = false
    guion = ['no-llega']
    abonar(100)
    await mandar(YA_AVERIGUO)
    expect(ventana().getByText('Se queda el negocio: $500.00 · Ya no lo quiso')).toBeInTheDocument()
    await mandar()
    expect(arriba()).toEqual([`${CAMBIÓ} Ahora el negocio se queda con $600.00.`])
    expect(motivo()).toHaveValue('Ya no lo quiso')
    expect(ficha.status).toBe('ACCEPTED')
  })
  it('🔴 no se sabe: dice qué se mandó, y otra vez manda lo mismo', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    averigua = false
    guion = ['no-llega']
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
    expect(ventana().getByText('Se queda el negocio: $500.00 · Ya no lo quiso')).toBeInTheDocument()
    expect(ventana().queryByRole('textbox')).toBeNull()
    expect(ventana().queryByRole('button', { name: /^Devolver/ })).toBeNull()
    await mandar()
    expect(escrituras[1]).toEqual(escrituras[0])
    cerrada()
  })
  it('🔴 con internet lento: dice que lo está cancelando, no se cierra y dos toques mandan una vez', async () => {
    await abrir('Cancelar encargo', conDosAbonos)
    escribirMotivo('Ya no lo quiso')
    demora = 3_000
    fireEvent.click(confirmar())
    await mandar(1_000)
    expect(confirmar()).toHaveTextContent('Cancelando…')
    fireEvent.keyDown(dice(), { key: 'Escape' })
    expect(devolver(/\$300\.00/)).toBeDisabled()
    await pasan(2_100)
    cerrada()
    expect(escrituras).toHaveLength(1)
  })
})

// Con una terminal esperando, el dinero no se mueve desde el panel.
describe.each<[Que, FichaVista]>([
  ['Entregar', listoYDebe],
  ['Perdonar lo que falta', listoYDebe],
  ['Cancelar encargo', conDosAbonos],
  ['Deshacer entrega', entregadoQueDebe],
])('%s · mientras espera en la terminal', (que, de) => {
  it('🔴 lo dice y ofrece «Quitar»', async () => {
    await entrar(de)
    ficha = { ...ficha, actions: ['TERMINAL_REMOVE'], money: { ...ficha.money!, atTerminal: { since: '2027-01-10T23:11:00.000Z' } } }
    tocar(que)
    await pasan(YA_ABRIO)
    expect(arriba()).toEqual([expect.stringMatching(/^Está esperando en la terminal\..*Quitar$/)])
    expect(confirmar()).toBeDisabled()
    expect(boton('Quitar')).toBeEnabled()
  })
})

describe.each<[Que, FichaVista]>([
  ['Entregar', listoYPagado],
  ['Perdonar lo que falta', listoYDebe],
  ['Deshacer entrega', entregadoQueDebe],
])('%s', (que, de) => {
  it('🔴 hasta releer no se manda; si no se pudo, lo dice', async () => {
    await entrar(de)
    hayLecturas = false
    tocar(que)
    await pasan(10_000)
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(confirmar()).toBeDisabled()
  })
})

it('🔴 quien fía sin que el panel recuerde su permiso no ve otra ventana al quedar', async () => {
  sin.push('work-orders:credit')
  await abrir('Entregar', listoYDebe)
  ponerDia('2027-01-15')
  await mandar()
  expect(document.body).not.toHaveTextContent('Hace falta un permiso')
  cerrada()
})

describe('La cifra cambia con la ventana abierta', () => {
  const vuelve = async () => {
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')))
    await pasan(50)
  }
  const llenar = (que: Que) => (que === 'Entregar' ? ponerDia('2027-01-15') : escribirMotivo('Lo platicamos'))
  const CASOS: [Que, FichaVista, string, string, Record<string, unknown>][] = [
    ['Entregar', listoYDebe, 'Entregar debiendo $700.00', 'Entregar debiendo $500.00', { expectedRemaining: 500 }],
    ['Perdonar lo que falta', listoYDebe, 'Perdonar $700.00', 'Perdonar $500.00', { amount: 500 }],
    ['Cancelar encargo', conDosAbonos, 'Cancelar y quedarme con $500.00', 'Cancelar y quedarme con $700.00', { keep: 700 }],
  ]

  it.each(CASOS)(
    '🔴 %s: el toque que ya iba no acepta la cifra que no leyó; medio segundo después, sí',
    async (que, de, antes, hoy, manda) => {
      await abrir(que, de)
      llenar(que)
      expect(confirmar()).toHaveTextContent(antes)
      expect(confirmar()).toBeEnabled()
      abonar(200)
      await vuelve()
      expect(confirmar()).toHaveTextContent(hoy)
      expect(confirmar()).toBeDisabled()
      await mandar()
      expect(escrituras).toEqual([])
      await pasan(500)
      expect(confirmar()).toBeEnabled()
      await mandar()
      expect(escrituras.map(e => e.cuerpo)).toEqual([expect.objectContaining(manda)])
      cerrada()
    },
  )

  it.each(CASOS)('%s: si al volver la cifra es la misma, el botón no se apaga', async (que, de) => {
    await abrir(que, de)
    otroCambio()
    await vuelve()
    expect(confirmar()).toBeEnabled()
  })

  it.each(CASOS)(
    '🔴 %s: el SERVIDOR lo negó por la cifra; el segundo toque seguido tampoco acepta la nueva',
    async (que, de, _antes, hoy) => {
      await abrir(que, de)
      llenar(que)
      abonar(200)
      await mandar()
      expect(confirmar()).toHaveTextContent(hoy)
      await mandar()
      expect(escrituras).toHaveLength(1)
    },
  )

  it.each(CASOS)('%s: en duda, «Intentar otra vez» no espera aunque otra persona haya abonado', async (que, de) => {
    await abrir(que, de)
    llenar(que)
    averigua = false
    guion = ['no-llega']
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
    abonar(200)
    await vuelve()
    expect(confirmar()).toBeEnabled()
  })

  it('entregar lo ya pagado no lleva cifra: no espera', async () => {
    await entrar(listoYPagado)
    tocar('Entregar')
    await pasan(50)
    expect(confirmar()).toBeEnabled()
  })
})
