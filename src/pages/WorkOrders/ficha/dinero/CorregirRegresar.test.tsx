// «Lo anoté mal», «Le regreso dinero» y «Todavía lo debe» desde la ficha completa: la página, `api.ts`, el guardado seguro y TanStack son los de verdad.
// Sólo se finge la red, con un SERVIDOR chico que cumple el contrato. Se comprueba lo que la persona ve y lo que sale. Textos reales de es/.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'
import workOrders from '@/locales/es/workOrders.json'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import type { CajasAbiertas, ComoSeRegresa, CorreccionInput, FichaVista, MovimientoVista, RegresoInput } from '@/types/workOrder'

const red = vi.hoisted(() => ({ atiende: null as unknown as (config: InternalAxiosRequestConfig) => Promise<unknown> }))
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  return { ...real, default: Object.assign(real.default, { getAdapter: () => (c: InternalAxiosRequestConfig) => red.atiende(c) }) }
})
type Aviso = { title: string; description?: string; variant?: string; onOpenChange?: (abierto: boolean) => void }
const { toast, aLaVista } = vi.hoisted(() => {
  const aLaVista = new Set<Aviso>()
  return { aLaVista, toast: vi.fn((a: Aviso) => (aLaVista.add(a), { dismiss: () => void aLaVista.delete(a) })) }
})
vi.mock('@/hooks/use-toast', () => ({ toast, useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('../../cotizador/CotizadorModal', () => ({ CotizadorModal: () => null }))

import { avisarDeGuardados } from '@/lib/avisosDeGuardado'
import { fichaConDinero } from '../../__fixtures__/fichaConDinero'
import WorkOrderDetailPage from '../../WorkOrderDetailPage'

const {
  conDosAbonos,
  listoYPagado,
  listoYDebe,
  corregido,
  corregidoDosVeces,
  devueltoQueVuelveADeber,
  pagadoConDevolucion,
  entregadoQueDebe,
  entregadoYPagado,
  canceladoConAlgo,
  conAdicional,
} = fichaConDinero

// ---------- El SERVIDOR chico ----------
/** Qué pasa con cada escritura, en orden; sin guion, sale bien. `pierde`: la hace y su respuesta no llega. Un objeto: eso contesta, sin hacer nada. */
type Paso = 'bien' | 'pierde' | 'no-llega' | { status: number; code?: string; message?: string; details?: object }
let ficha: FichaVista
let cajas: CajasAbiertas
let guion: Paso[]
/** Lo que tarda cada respuesta. */
let demora: number
/** ¿El guardado seguro logra saber en qué quedó? */
let averigua: boolean
let hayLecturas: boolean
let sesion: string
let escrituras: { ruta: string; cuerpo: Record<string, unknown> }[]
let anotados: Map<unknown, string>
let folios: Map<string, { status: number; data: object }>

const CAJA = { register: 'PRINCIPAL', name: 'Caja principal', openedAt: '2027-01-10T15:05:00.000Z', openedBy: 'María' }
const BARRA = { ...CAJA, register: 'caja-2', name: 'Barra' }
const CAMBIO = { status: 409, code: 'WORK_ORDER_CHANGED', message: 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.' }
const SIN_DIA = { status: 400, code: 'WORK_ORDER_DUE_ON', message: 'Ya se entregó: falta qué día paga.' }

const redondo = (n: number) => Math.round(n * 100) / 100
const elDe = (id: string) => ficha.money!.movements.find(m => m.id === id)!
/** Un movimiento más, de quien sea, y lo que mueve en las cifras. `vuelve`: lo que se regresó se debe otra vez. */
function mover(m: Partial<MovimientoVista> & Pick<MovimientoVista, 'kind' | 'amount'>, original: MovimientoVista, dueOn?: unknown) {
  const { money } = ficha
  const entra = m.kind === 'PAYMENT' ? m.amount : -m.amount
  const abierta = money!.accounts.some(a => a.orderId === original.orderId && a.state === 'OPEN')
  const vuelve = m.kind === 'REFUND' && (abierta || !!m.correction)
  // Una corrección de más sale entera de uno solo de sus cobros: el último que se anotó y le alcance.
  const suyo = (o: MovimientoVista) => o.kind === 'PAYMENT' && (o.id === original.id || o.of === original.id) && o.refundable >= m.amount
  const sale = m.kind !== 'REFUND' ? undefined : m.correction ? money!.movements.find(suyo) : original
  const nuevo: MovimientoVista = {
    ...original,
    id: `nuevo-${money!.movements.length}`,
    at: new Date().toISOString(),
    tip: 0,
    by: 'Ana',
    manual: m.kind === 'PAYMENT',
    correction: false,
    of: original.of ?? original.id,
    enteredAmount: m.amount,
    refundable: m.kind === 'PAYMENT' ? m.amount : 0,
    refundWays: [],
    correctable: false,
    reopened: vuelve,
    stillOwedAvailable: m.kind === 'REFUND' && !vuelve,
    ...m,
  }
  ficha = {
    ...ficha,
    money: {
      ...money!,
      received: money!.received + entra,
      returned: money!.returned + (m.kind === 'REFUND' && !vuelve ? m.amount : 0),
      remaining: money!.remaining - (vuelve || m.kind === 'PAYMENT' ? entra : 0),
      ...(dueOn ? { dueOn: dueOn as string } : undefined),
      movements: [
        nuevo,
        ...money!.movements.map(o => ({
          ...o,
          refundable: o.refundable - (o.id === sale?.id ? m.amount + (m.tip ?? 0) : 0),
          enteredAmount: o.enteredAmount + (o.id === original.id && m.correction ? entra : 0),
        })),
      ],
    },
  }
}
/** Regresar `amount` de ese abono: primero sale la venta. */
function regresar(id: string, amount: number, mas: Partial<MovimientoVista> = {}, dueOn?: unknown) {
  const de = elDe(id)
  const propina = Math.max(0, amount - (de.refundable - Math.min(de.tip, de.refundable)))
  mover({ kind: 'REFUND', amount: redondo(amount - propina), tip: redondo(propina), ...mas }, de, dueOn)
}
function corregir(id: string, a: number, mas: Partial<MovimientoVista> = {}, dueOn?: unknown) {
  const de = elDe(id)
  const mas_ = redondo(a - de.enteredAmount)
  mover({ kind: mas_ > 0 ? 'PAYMENT' : 'REFUND', amount: Math.abs(mas_), correction: true, ...mas }, de, dueOn)
}
function hacer(ruta: string, cuerpo: Record<string, unknown>): { status: number; data: object } {
  const bien = () => ({ status: 200, data: ficha })
  const no = ({ status, ...data }: { status: number }) => ({ status, data })
  const [, , id, que] = ruta.split('/')
  const de = elDe(id)
  const entregado = ficha.status === 'DELIVERED'
  if (que === 'still-owed') {
    if (cuerpo.expectedVersion !== ficha.version) return no(CAMBIO)
    if (entregado && !cuerpo.dueOn) return no(SIN_DIA)
    const { money } = ficha
    ficha = {
      ...ficha,
      version: ficha.version + 1,
      money: {
        ...money!,
        returned: money!.returned - de.amount,
        remaining: money!.remaining + de.amount,
        ...(cuerpo.dueOn ? { dueOn: cuerpo.dueOn as string } : undefined),
        movements: money!.movements.map(m => (m === de ? { ...m, stillOwedAvailable: false } : m)),
      },
    }
    return bien()
  }
  const antes = anotados.get(cuerpo.moneyKey)
  if (antes) return antes === JSON.stringify(cuerpo) ? bien() : no({ status: 409, ...REPETIDA })
  if (que === 'correct') {
    const { seenAmount, actualAmount, dueOn } = cuerpo as unknown as CorreccionInput
    if (seenAmount !== de.enteredAmount) return no(CAMBIO)
    if (entregado && actualAmount < seenAmount && !dueOn) return no(SIN_DIA)
    corregir(id, actualAmount, {}, dueOn)
  } else {
    const { seenRefundable, amount, how, cashRegister, dueOn } = cuerpo as unknown as RegresoInput
    if (seenRefundable !== de.refundable) return no(CAMBIO)
    if (how === 'CASH' && cajas.usesCash && !cajas.open.some(c => c.register === cashRegister))
      return no({ status: 400, ...{ code: 'WORK_ORDER_REGISTER', message: 'Esa caja ya se cerró. Escoge otra.' } })
    const suCuenta = ficha.money!.accounts.find(a => a.orderId === de.orderId)
    const { movements } = ficha.money!
    const quedaDePropina = de.tip - movements.filter(m => m.kind === 'REFUND' && m.of === id).reduce((s, m) => s + m.tip, 0)
    if (entregado && suCuenta?.state === 'OPEN' && de.refundable > quedaDePropina && !dueOn) return no(SIN_DIA)
    regresar(id, amount, { method: how === 'SAME' ? de.method : how }, dueOn)
  }
  anotados.set(cuerpo.moneyKey, JSON.stringify(cuerpo))
  return bien()
}
const REPETIDA = { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Esta llave ya se usó con otros datos.' }

function atiende(config: InternalAxiosRequestConfig) {
  const ruta = new URL(config.url!, 'http://x').pathname
  const folio = AxiosHeaders.from(config.headers).get('Idempotency-Key') as string
  const corte = () =>
    new Promise((_, mal) => setTimeout(() => mal(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)), demora))
  const responder = (status: number, data: object, estado?: string) =>
    new Promise((ok, mal) => {
      const headers = { 'content-type': 'application/json', 'x-envio-unico': sesion, ...(estado && { 'x-envio-estado': estado }) }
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
    return responder(200, que === 'cash-registers' ? cajas : ficha)
  }
  if (ruta.endsWith('/envios/cerrar')) {
    if (!averigua) return responder(409, { message: 'x' }, 'sin-saber')
    const hecho = folios.get(folio)
    return hecho ? responder(hecho.status, hecho.data, 'hecho') : responder(409, { message: 'x' }, 'cerrado')
  }
  const paso = guion.shift() ?? 'bien'
  const cuerpo = JSON.parse(config.data as string)
  escrituras.push({ ruta: ruta.split('/work-orders/')[1], cuerpo })
  if (paso === 'no-llega') return corte()
  const hecho =
    typeof paso === 'object' ? { status: paso.status, data: { ...paso, status: undefined } } : hacer(ruta.split('/work-orders/')[1], cuerpo)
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
const ventana = () => within(screen.getByRole('alertdialog'))
const cerrada = () => expect(screen.queryByRole('alertdialog')).toBeNull()
const boton = (name: string | RegExp) => ventana().getByRole('button', { name })
const confirmar = () => document.querySelector<HTMLButtonElement>('[data-tour$="-confirm"]')!
const arriba = () =>
  ventana()
    .queryAllByRole('alert')
    .filter(a => a.dataset.slot === 'alert' || !a.id)
    .map(a => a.textContent)
const mandar = async (ms = 50) => {
  fireEvent.click(confirmar())
  await pasan(ms)
}
const importe = () => ventana().getByRole<HTMLInputElement>('textbox')
const escribir = (value: string) => fireEvent.change(importe(), { target: { value } })
/** Lo que dice en rojo junto a ese campo. */
const junto = (campo: HTMLElement) =>
  (campo.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map(id => document.getElementById(id)?.textContent)
    .join('')
const dia = () => ventana().getByLabelText<HTMLInputElement>('¿Qué día te lo paga?')
const sinDia = () => expect(ventana().queryByLabelText('¿Qué día te lo paga?')).toBeNull()
const ponerDia = (value: string) => fireEvent.change(dia(), { target: { value } })
const como = (name: string) => ventana().getByRole('radio', { name })
const dinero = () => screen.getByRole('region', { name: 'Dinero' })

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
type Que = 'Lo anoté mal' | 'Le regreso dinero' | 'Todavía lo debe'
/** El «⋯» del movimiento que se ve así (forma e importe), y su opción. */
function tocar(que: Que, cual: RegExp) {
  fireEvent.keyDown(within(dinero()).getByRole('button', { name: cual }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: que }))
}
async function abrir(que: Que, de: FichaVista, cual: RegExp) {
  await entrar(de)
  tocar(que, cual)
  await pasan(50)
}
const EFECTIVO_300 = /Efectivo, \$300\.00/
const DUDA = 'No sabemos si se anotó. Intenta otra vez: no se anota dos veces.'
const YA_NO = 'Este encargo cambió y esto ya no se puede hacer. Cierra y revisa cómo quedó.'
const CAMBIÓ = 'Este encargo cambió mientras lo tenías abierto.'
/** Regresa a la pestaña que ya estaba abierta: la ficha se lee otra vez, sola. */
async function volver() {
  act(() => void window.dispatchEvent(new Event('visibilitychange')))
  await pasan(50)
}

/** Un solo abono en efectivo, sin pagarse completo. */
const conUno = (amount: number, mas: Partial<FichaVista> = {}): FichaVista => {
  const { money } = listoYDebe
  const agreed = amount + 2000
  return {
    ...listoYDebe,
    ...mas,
    money: {
      ...money,
      agreed,
      received: amount,
      remaining: 2000,
      accounts: [{ ...money.accounts[0], total: agreed, remaining: 2000 }],
      movements: [{ ...money.movements[0], amount, enteredAmount: amount, refundable: amount }],
      ...mas.money,
    },
  }
}
const entregado = (de: FichaVista, dueOn: string | null = null): FichaVista => ({
  ...de,
  status: 'DELIVERED',
  money: { ...de.money!, dueOn, deliveredAt: '2027-01-10T18:00:00.000Z' },
})

beforeEach(async () => {
  await i18next.use(initReactI18next).init({
    lng: 'es',
    resources: { es: { common, payment, workOrders } },
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  })
  vi.useFakeTimers({ now: new Date('2027-01-10T23:12:00Z') }) // 5:12 p.m. en la sucursal
  cajas = { open: [CAJA], usesCash: true }
  guion = []
  demora = 10
  averigua = true
  hayLecturas = true
  sesion = 'sesion-a'
  escrituras = []
  anotados = new Map()
  folios = new Map()
  toast.mockClear()
  qc = new QueryClient()
  red.atiende = atiende
})
afterEach(() => {
  onlineManager.setOnline(true)
  qc.clear()
  vi.useRealTimers()
})

describe('Lo anoté mal', () => {
  const DE_1000 = /Efectivo, \$1,000\.00/

  it('dice para qué es y de cuál abono; viene lo que se anotó, y así no hay qué guardar', async () => {
    await abrir('Lo anoté mal', conUno(1000), DE_1000)
    expect(screen.getByRole('alertdialog', { name: 'Lo anoté mal' })).toHaveAccessibleDescription(
      'Te equivocaste al anotarlo: se corrige la cifra y no se mueve dinero.',
    )
    expect(ventana().getByText('$1,000.00 · Efectivo · 9 ene 2027, 11:12 a.m.')).toBeInTheDocument()
    expect(ventana().getByRole('textbox', { name: '¿Cuánto entró de verdad?' })).toHaveValue('1000')
    expect(confirmar()).toBeDisabled()
    expect(ventana().queryByText(/Vuelven a deberse|Se anotan/)).toBeNull()
  })

  it('entró menos: vuelve a deberse la diferencia; sale lo que de verdad entró, con lo que se veía', async () => {
    await abrir('Lo anoté mal', conUno(1000), DE_1000)
    escribir('100')
    expect(ventana().getByText('Vuelven a deberse $900.00.')).toBeInTheDocument()
    sinDia()
    await mandar()
    expect(escrituras).toEqual([
      { ruta: 'w1/payments/p1/correct', cuerpo: { moneyKey: expect.any(String), seenAmount: 1000, actualAmount: 100 } },
    ])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se corrigió el abono en E-0142: entraron $100.00' })
    expect(dinero()).toHaveTextContent('Falta$2,900.00')
  })

  it('entró más: se anota lo que faltaba, con la misma forma de pago', async () => {
    await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
    escribir('500')
    expect(ventana().getByText('Se anotan $200.00 más, con la misma forma de pago.')).toBeInTheDocument()
    expect(ventana().queryByText(/Vuelven a deberse/)).toBeNull()
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), seenAmount: 300, actualAmount: 500 })
  })

  it('🔴 ya corregido una vez: viene lo que dice ahora, no lo del renglón', async () => {
    await abrir('Lo anoté mal', corregido, EFECTIVO_300)
    expect(importe()).toHaveValue('500')
    escribir('400')
    expect(ventana().getByText('Vuelven a deberse $100.00.')).toBeInTheDocument()
    await mandar()
    expect(escrituras[0].cuerpo).toMatchObject({ seenAmount: 500, actualAmount: 400 })
  })

  it('en efectivo dice en qué caja se corrige; por transferencia no hubo caja', async () => {
    await abrir('Lo anoté mal', corregido, EFECTIVO_300)
    expect(ventana().getByText('Se corrige en la caja donde se anotó.')).toBeInTheDocument()
    fireEvent.click(boton('Cancelar'))
    tocar('Lo anoté mal', /Transferencia Bancaria, \$400\.00/)
    await pasan(50)
    expect(importe()).toHaveValue('100')
    expect(ventana().queryByText(/caja/)).toBeNull()
  })

  it('no entró nada: $0 vale; vacío no es $0', async () => {
    await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
    escribir('')
    await mandar()
    expect(junto(importe())).toBe('Escribe cuánto entró de verdad. Si no entró nada, pon 0.')
    expect(importe()).toHaveFocus()
    expect(escrituras).toEqual([])
    escribir('0')
    expect(ventana().getByText('Vuelven a deberse $300.00.')).toBeInTheDocument()
    await mandar()
    expect(escrituras[0].cuerpo.actualAmount).toBe(0)
  })

  it.each(['12.345', '100e'])('«%s» no es un importe', async texto => {
    await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
    escribir(texto)
    await mandar()
    expect(junto(importe())).toBe('Escribe un importe con hasta 2 decimales.')
    expect(escrituras).toEqual([])
  })

  it('se pasa de lo que falta: lo dice junto al importe y no sale', async () => {
    await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
    escribir('1000')
    expect(importe()).toBeValid()
    escribir('1000.01')
    expect(junto(importe())).toBe('Con eso se pasa de lo que falta. Anota $1,000.00 o menos.')
    expect(ventana().queryByText(/Se anotan/)).toBeNull()
    await mandar()
    expect(escrituras).toEqual([])
  })

  describe('ya entregado', () => {
    it('🔴 si vuelve a deberse pide qué día paga; si se anotó de menos, no', async () => {
      await abrir('Lo anoté mal', entregado(listoYDebe), EFECTIVO_300)
      sinDia()
      escribir('500')
      sinDia()
      escribir('100')
      expect(dia()).toHaveValue('')
      expect(dia()).toBeValid()
      await mandar()
      expect(junto(dia())).toBe('Escoge qué día te lo paga.')
      expect(dia()).toHaveFocus()
      expect(escrituras).toEqual([])
      ponerDia('2027-01-09')
      await mandar()
      expect(junto(dia())).toBe('Ese día ya pasó. Escoge hoy o uno después.')
      expect(escrituras).toEqual([])
      ponerDia('2027-01-15')
      await mandar()
      expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), seenAmount: 300, actualAmount: 100, dueOn: '2027-01-15' })
    })
    it('🔴 el día que se puso no va si al final se corrige de menos', async () => {
      await abrir('Lo anoté mal', entregado(listoYDebe), EFECTIVO_300)
      escribir('100')
      ponerDia('2027-01-15')
      escribir('500')
      await mandar()
      expect(escrituras[0].cuerpo).not.toHaveProperty('dueOn')
    })
    it('ya tenía día: viene puesto; si ya venció, se pide otro', async () => {
      await abrir('Lo anoté mal', entregadoQueDebe, /Transferencia Bancaria, \$300\.00/)
      escribir('100')
      expect(dia()).toHaveValue('2027-01-12')
      fireEvent.click(boton('Cancelar'))
      ficha = entregado(ficha, '2027-01-09')
      tocar('Lo anoté mal', /Transferencia Bancaria, \$300\.00/)
      await pasan(50)
      escribir('100')
      expect(dia()).toHaveValue('')
      expect(dia()).toBeValid()
    })
    it('lo que dice el SERVIDOR del día va junto a la fecha, hasta que se cambia', async () => {
      await abrir('Lo anoté mal', entregado(listoYDebe), EFECTIVO_300)
      escribir('100')
      ponerDia('2027-01-15')
      guion = [{ status: 400, code: 'WORK_ORDER_DUE_ON', message: 'Ese día es de más de un año.' }]
      await mandar()
      expect(junto(dia())).toBe('Ese día es de más de un año.')
      expect(dia()).toHaveFocus()
      expect(arriba()).toEqual([])
      ponerDia('2027-01-16')
      expect(dia()).toBeValid()
      await mandar()
      cerrada()
    })
    it('🔴 lo entregaron mientras tanto: al decirlo el SERVIDOR sale la fecha con su motivo', async () => {
      await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
      escribir('100')
      ficha = entregado(ficha)
      await mandar()
      expect(junto(dia())).toBe(SIN_DIA.message)
      ponerDia('2027-01-15')
      await mandar()
      expect(escrituras[1].cuerpo).toMatchObject({ actualAmount: 100, dueOn: '2027-01-15' })
    })
  })

  describe('parte de lo que hay ahora', () => {
    it('🔴 alguien lo corrigió mientras la ficha estaba abierta: sin tocarlo sigue lo de ahora', async () => {
      await entrar(listoYDebe)
      corregir('p1', 500)
      tocar('Lo anoté mal', EFECTIVO_300)
      expect(importe()).toHaveValue('300')
      expect(confirmar()).toBeDisabled()
      await pasan(50)
      expect(importe()).toHaveValue('500')
      expect(confirmar()).toBeDisabled() // no quiso cambiar nada
    })
    it('🔴 cambió al mandar: dice cuánto dice ahora, lo escrito sigue y el siguiente intento va contra eso', async () => {
      await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
      escribir('100')
      corregir('p1', 500)
      await mandar()
      expect(arriba()).toEqual([`${CAMBIÓ} Ahora dice $500.00.`])
      expect(importe()).toHaveValue('100')
      expect(ventana().getByText('Vuelven a deberse $400.00.')).toBeInTheDocument()
      await mandar()
      expect(escrituras.map(e => e.cuerpo.seenAmount)).toEqual([300, 500])
      cerrada()
    })
    it('🔴 cambió al mandar y no se pudo releer: no dice una cifra que puede ser de antes', async () => {
      await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
      escribir('100')
      corregir('p1', 500)
      hayLecturas = false
      await mandar(10_000)
      expect(arriba()).toContain(CAMBIÓ)
      expect(ventana().queryByText(/Ahora dice/)).toBeNull()
    })

    it('🔴 cambió a lo mismo que escribí: ya no hay qué corregir', async () => {
      await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
      escribir('500')
      corregir('p1', 500)
      await mandar()
      expect(arriba()).toEqual([`${CAMBIÓ} Ahora dice $500.00.`])
      expect(confirmar()).toBeDisabled()
    })
    it('al releer ya no se puede: lo dice y no deja', async () => {
      await entrar(listoYDebe)
      ficha.money!.movements[0].correctable = false
      tocar('Lo anoté mal', EFECTIVO_300)
      await pasan(50)
      escribir('100')
      expect(arriba()).toEqual([YA_NO])
      expect(confirmar()).toBeDisabled()
    })
  })

  it('el «no» del importe va junto al importe, con su texto y el toque que lo arregla', async () => {
    await abrir('Lo anoté mal', devueltoQueVuelveADeber, /Efectivo, \$500\.00/)
    guion = [{ status: 400, code: 'WORK_ORDER_AMOUNT', message: 'Ya le regresaste $300.00 de este abono.', details: { suggested: 300 } }]
    escribir('100')
    await mandar()
    expect(junto(importe())).toBe('Ya le regresaste $300.00 de este abono.')
    expect(importe()).toHaveFocus()
    expect(ventana().queryByText(/Vuelven a deberse/)).toBeNull()
    expect(arriba()).toEqual([])
    fireEvent.click(boton('Poner $300.00'))
    expect(importe()).toHaveValue('300')
    expect(importe()).toBeValid()
    await mandar()
    expect(escrituras[1].cuerpo).toMatchObject({ seenAmount: 500, actualAmount: 300 })
  })
})

describe('Le regreso dinero', () => {
  it('dice para qué es y de cuál abono; ofrece sólo lo que el SERVIDOR deja, y nada viene puesto', async () => {
    await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
    expect(screen.getByRole('alertdialog', { name: 'Le regreso dinero' })).toHaveAccessibleDescription(
      'Tu cliente recibe este dinero hoy. No es para corregir lo que anotaste mal.',
    )
    expect(ventana().getByText('$300.00 · Efectivo · 9 ene 2027, 11:12 a.m.')).toBeInTheDocument()
    expect(ventana().getByRole('textbox', { name: '¿Cuánto le regresas?' })).toHaveValue('')
    const formas = within(ventana().getByRole('radiogroup', { name: '¿Cómo se lo regresas?' })).getAllByRole('radio')
    expect(formas.map(f => f.closest('label')?.textContent)).toEqual(['Efectivo', 'Transferencia Bancaria'])
    for (const f of formas) expect(f).not.toBeChecked()
  })

  it('🔴 ya corregido una vez: arriba dice lo que quedó de ese abono, no lo del renglón', async () => {
    await abrir('Le regreso dinero', corregido, /Transferencia Bancaria, \$400\.00/)
    expect(ventana().getByText(/^\$100\.00 · Transferencia Bancaria · /)).toBeInTheDocument()
    expect(ventana().queryByText(/\$400\.00/)).toBeNull()
    expect(boton('Todo: $100.00')).toBeEnabled()
  })

  it('🔴 corregido hacia arriba: dice lo de este renglón, que es lo que se regresa aquí; lo demás vive en el suyo', async () => {
    await abrir('Le regreso dinero', corregido, EFECTIVO_300)
    expect(ventana().getByText(/^\$300\.00 · Efectivo · /)).toBeInTheDocument()
    expect(ventana().queryByText(/\$500\.00/)).toBeNull()
    expect(boton('Todo: $300.00')).toBeEnabled()
  })

  it('en efectivo sale de la caja; va lo que se veía que se podía regresar', async () => {
    await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
    expect(ventana().getByText('El efectivo sale de «Caja principal».')).not.toBeVisible()
    escribir('100')
    expect(ventana().getByText('Vuelven a deberse $100.00.')).toBeInTheDocument()
    fireEvent.click(como('Efectivo'))
    expect(ventana().getByText('El efectivo sale de «Caja principal».')).toBeVisible()
    sinDia()
    expect(confirmar()).toHaveTextContent('Le regreso $100.00')
    await mandar()
    expect(escrituras).toEqual([
      {
        ruta: 'w1/payments/p1/refund',
        cuerpo: { moneyKey: expect.any(String), seenRefundable: 300, amount: 100, how: 'CASH', cashRegister: 'PRINCIPAL' },
      },
    ])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se anotó que le regresaste $100.00 en E-0142' })
    expect(dinero()).toHaveTextContent('Falta$800.00')
  })

  it('por transferencia: la hace la persona, y no lleva caja', async () => {
    await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
    const NOTA = 'Tú haces la transferencia; aquí sólo queda anotada.'
    expect(ventana().queryByText(NOTA)).toBeNull()
    fireEvent.click(boton('Todo: $300.00'))
    fireEvent.click(como('Transferencia Bancaria'))
    expect(ventana().getByText(NOTA)).toBeInTheDocument()
    expect(ventana().getByText(/El efectivo sale/)).not.toBeVisible()
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), seenRefundable: 300, amount: 300, how: 'BANK_TRANSFER' })
  })

  it('con tarjeta es la única forma: viene puesta, y dice que la tarjeta se devuelve en la terminal', async () => {
    await abrir('Le regreso dinero', conDosAbonos, /Tarjeta de Crédito, \$200\.00/)
    expect(como('Tarjeta de Crédito')).toBeChecked()
    expect(ventana().getByText('Con la misma tarjeta: tú la devuelves en esa terminal; aquí sólo queda anotada.')).toBeInTheDocument()
    expect(ventana().queryByText(/caja|efectivo|se anota sola/i)).toBeNull()
    escribir('200')
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), seenRefundable: 200, amount: 200, how: 'SAME' })
  })

  it('🔴 si la cobró la terminal de Avoqado, ahí se anota sola: dice que no se anote también aquí', async () => {
    await abrir('Le regreso dinero', listoYPagado, /Tarjeta de Crédito, \$700\.00/)
    expect(
      ventana().getByText(
        'Devuélvela en tu terminal: ahí se anota sola, no la anotes también aquí. Si la terminal no te deja, pídelo a soporte y, cuando la devuelvan, anótala aquí.',
      ),
    ).toBeInTheDocument()
    expect(ventana().queryByText(/Con la misma/)).toBeNull()
  })

  describe('la cobró la terminal de Avoqado: anotarla aquí es la excepción', () => {
    const DE_LA_TERMINAL = /Más acciones: .*\$700\.00/
    const ficha700 = (mas: Partial<MovimientoVista>): FichaVista => {
      const { money } = listoYPagado
      return { ...listoYPagado, money: { ...money, movements: money.movements.map(m => (m.id === 'p2' ? { ...m, ...mas } : m)) } }
    }
    const casilla = () => ventana().queryByRole('checkbox', { name: 'Ya la devolvieron y no quedó anotada aquí.' })
    const apagado = () => confirmar().getAttribute('aria-disabled') === 'true'

    it('🔴 hasta marcar la casilla no se manda: el botón se ve apagado y lleva a ella', async () => {
      await abrir('Le regreso dinero', listoYPagado, DE_LA_TERMINAL)
      escribir('100')
      expect(casilla()).not.toBeChecked()
      expect(apagado()).toBe(true)
      await mandar()
      expect(escrituras).toEqual([])
      expect(casilla()).toHaveFocus()
      fireEvent.click(casilla()!)
      expect(apagado()).toBe(false)
      await mandar()
      expect(escrituras[0].cuerpo).toMatchObject({ amount: 100, how: 'SAME' })
      cerrada()
    })
    it.each<[string, boolean, Partial<MovimientoVista>, string | null]>([
      ['otra forma de la terminal', false, { method: 'DIGITAL_WALLET' }, null],
      ['tarjeta de otra terminal', false, { manual: true }, null],
      ['transferencia', false, { refundWays: ['BANK_TRANSFER', 'SAME'] }, 'Transferencia Bancaria'],
      ['efectivo', false, { refundWays: ['CASH', 'SAME'] }, 'Efectivo'],
      ['sin escoger forma', false, { refundWays: ['CASH', 'SAME'] }, null],
    ])('%s: ¿sale? %s', async (_, sale, mas, forma) => {
      await abrir('Le regreso dinero', ficha700(mas), DE_LA_TERMINAL)
      if (forma) fireEvent.click(como(forma))
      expect(!!casilla()).toBe(sale)
      expect(apagado()).toBe(sale)
    })
    it('🔴 si cambia de forma, se olvida', async () => {
      await abrir('Le regreso dinero', ficha700({ refundWays: ['BANK_TRANSFER', 'SAME'] }), DE_LA_TERMINAL)
      fireEvent.click(como('Tarjeta de Crédito'))
      fireEvent.click(casilla()!)
      expect(casilla()).toBeChecked()
      fireEvent.click(como('Transferencia Bancaria'))
      fireEvent.click(como('Tarjeta de Crédito'))
      expect(casilla()).not.toBeChecked()
      expect(apagado()).toBe(true)
    })
    it('🔴 la terminal la anotó mientras tanto: lo marcado ya no vale', async () => {
      await abrir('Le regreso dinero', listoYPagado, DE_LA_TERMINAL)
      escribir('100')
      fireEvent.click(casilla()!)
      mover({ kind: 'REFUND', amount: 100 }, elDe('p2'))
      await mandar()
      expect(arriba()).toEqual([`${CAMBIÓ} De este abono ahora puedes regresar $670.00.`])
      expect(casilla()).not.toBeChecked()
      await mandar()
      expect(escrituras).toHaveLength(1)
      expect(casilla()).toHaveFocus()
    })
    it('🔴 en duda, «Intentar otra vez» no la pide', async () => {
      await abrir('Le regreso dinero', listoYPagado, DE_LA_TERMINAL)
      escribir('100')
      fireEvent.click(casilla()!)
      averigua = false
      guion = ['pierde']
      await mandar(YA_AVERIGUO)
      expect(apagado()).toBe(false)
      await mandar()
      cerrada()
      expect(escrituras[1]).toEqual(escrituras[0])
    })
  })

  it('por donde entró, sin ser tarjeta: no habla de una tarjeta', async () => {
    const de = conUno(200)
    const movements = de.money!.movements.map(m => ({ ...m, method: 'DIGITAL_WALLET', register: null, refundWays: ['SAME' as const] }))
    await abrir('Le regreso dinero', { ...de, money: { ...de.money!, movements } }, /\$200\.00/)
    expect(ventana().getByText('Con la misma forma de pago: aquí sólo queda anotada.')).toBeInTheDocument()
    expect(ventana().queryByText(/tarjeta/i)).toBeNull()
  })

  it('más de lo que se puede: junto al importe, sin esperar al SERVIDOR', async () => {
    await abrir('Le regreso dinero', devueltoQueVuelveADeber, /Efectivo, \$500\.00/)
    fireEvent.click(como('Transferencia Bancaria'))
    escribir('200.01')
    expect(junto(importe())).toBe('De este abono puedes regresar $200.00 o menos.')
    expect(ventana().queryByText(/Vuelven a deberse/)).toBeNull()
    expect(confirmar()).toHaveTextContent(/^Le regreso dinero$/)
    await mandar()
    expect(escrituras).toEqual([])
    fireEvent.click(boton('Todo: $200.00'))
    expect(importe()).toHaveValue('200')
    expect(importe()).toBeValid()
  })

  it('$0 no es una devolución', async () => {
    await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
    escribir('0')
    fireEvent.click(como('Transferencia Bancaria'))
    await mandar()
    expect(junto(importe())).toBe('Escribe cuánto le regresas.')
    expect(escrituras).toEqual([])
  })

  it('sin llenar: dice qué falta y lleva ahí, en orden', async () => {
    cajas = { open: [CAJA, BARRA], usesCash: true }
    await abrir('Le regreso dinero', entregado(listoYDebe), EFECTIVO_300)
    await mandar()
    expect(junto(importe())).toBe('Escribe cuánto le regresas.')
    expect(importe()).toHaveFocus()
    escribir('0')
    expect(junto(importe())).toBe('Escribe cuánto le regresas.')
    escribir('100')
    await mandar()
    const formas = ventana().getByRole('radiogroup', { name: '¿Cómo se lo regresas?' })
    expect(formas).toBeInvalid()
    expect(formas).toHaveAccessibleDescription('Escoge cómo se lo regresas.')
    expect(como('Efectivo')).toHaveFocus()
    fireEvent.click(como('Efectivo'))
    await mandar()
    const caja = ventana().getByRole('group', { name: '¿De qué caja sale el efectivo?' })
    expect(caja).toHaveFocus()
    expect(caja).toHaveAccessibleDescription('Escoge de qué caja sale.')
    fireEvent.click(ventana().getByRole('radio', { name: /Barra/ }))
    await mandar()
    expect(junto(dia())).toBe('Escoge qué día te lo paga.')
    expect(dia()).toHaveFocus()
    expect(escrituras).toEqual([])
    ponerDia('2027-01-15')
    await mandar()
    expect(escrituras.map(e => e.cuerpo)).toEqual([
      { moneyKey: expect.any(String), seenRefundable: 300, amount: 100, how: 'CASH', cashRegister: 'caja-2', dueOn: '2027-01-15' },
    ])
  })

  it('ninguna caja abierta: dice qué hacer y en efectivo no se puede; nunca ha usado caja: va sin ella', async () => {
    cajas = { open: [], usesCash: true }
    await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
    escribir('100')
    fireEvent.click(como('Efectivo'))
    expect(ventana().getByText('Abre la caja en el punto de venta para regresar efectivo.')).toBeVisible()
    await mandar()
    expect(escrituras).toEqual([])
    fireEvent.click(boton('Cancelar'))
    cajas = { open: [], usesCash: false }
    tocar('Le regreso dinero', EFECTIVO_300)
    await pasan(50)
    escribir('100')
    fireEvent.click(como('Efectivo'))
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), seenRefundable: 300, amount: 100, how: 'CASH' })
  })

  describe('con propina, primero sale la venta', () => {
    const DE_LA_TERMINAL = /Tarjeta de Crédito, \$700\.00/
    const parte = () => ventana().queryByText(/ de la venta y /)?.textContent
    it.each([
      ['500', '$500.00 de la venta y $0.00 de propina.'],
      ['700', '$700.00 de la venta y $0.00 de propina.'],
      ['735.50', '$700.00 de la venta y $35.50 de propina.'],
      ['770', '$700.00 de la venta y $70.00 de propina.'],
    ])('$%s', async (cuanto, dice) => {
      await abrir('Le regreso dinero', listoYPagado, DE_LA_TERMINAL)
      expect(ventana().getByText('$700.00 + $70.00 de propina · Tarjeta de Crédito · 9 ene 2027, 12:30 p.m.')).toBeInTheDocument()
      expect(parte()).toBeUndefined()
      escribir(cuanto)
      expect(parte()).toBe(dice)
    })
    it('🔴 si ya se le regresó una parte, sólo queda lo demás', async () => {
      await entrar(listoYPagado)
      regresar('p2', 600)
      tocar('Le regreso dinero', DE_LA_TERMINAL)
      await pasan(50)
      fireEvent.click(boton('Todo: $170.00'))
      expect(parte()).toBe('$100.00 de la venta y $70.00 de propina.')
      escribir('150')
      expect(parte()).toBe('$100.00 de la venta y $50.00 de propina.')
    })
    it('🔴 la terminal repartió en proporción lo que ya regresó: queda lo que de verdad falta de cada una', async () => {
      await entrar(listoYPagado)
      mover({ kind: 'REFUND', amount: 350, tip: 35 }, elDe('p2'))
      tocar('Le regreso dinero', DE_LA_TERMINAL)
      await pasan(50)
      fireEvent.click(boton('Todo: $385.00'))
      expect(parte()).toBe('$350.00 de la venta y $35.00 de propina.')
    })
    it('🔴 ya sólo queda propina: nada vuelve a deberse ni pide día, aunque su cuenta siga abierta', async () => {
      const [cuenta] = listoYPagado.money.accounts
      const money = { ...listoYPagado.money, accounts: [{ ...cuenta, state: 'OPEN' as const }] }
      await entrar(entregado({ ...listoYPagado, money }))
      regresar('p2', 700)
      tocar('Le regreso dinero', DE_LA_TERMINAL)
      await pasan(50)
      fireEvent.click(boton('Todo: $70.00'))
      expect(ventana().getByText('Son $70.00 de propina.')).toBeInTheDocument()
      expect(ventana().queryByText(/de la venta|deberse/)).toBeNull()
      sinDia()
      fireEvent.click(ventana().getByRole('checkbox'))
      await mandar()
      expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), seenRefundable: 70, amount: 70, how: 'SAME' })
      cerrada()
    })
    it('🔴 si su cuenta sigue abierta, la propina no vuelve a deberse', async () => {
      const [p2, p1] = listoYPagado.money.movements
      const [cuenta] = listoYPagado.money.accounts
      const money = { ...listoYPagado.money, accounts: [{ ...cuenta, state: 'OPEN' as const }], movements: [p2, p1] }
      await abrir('Le regreso dinero', { ...listoYPagado, money }, DE_LA_TERMINAL)
      escribir('770')
      expect(ventana().getByText('Vuelven a deberse $700.00.')).toBeInTheDocument()
    })
    it('sin propina no se dice nada', async () => {
      await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
      escribir('100')
      expect(parte()).toBeUndefined()
    })
  })

  describe('¿vuelve a deberse?', () => {
    const YA_PAGADA = 'Su cuenta ya está pagada: esto no vuelve a deberse.'
    it('🔴 con su cuenta ya pagada, no; y entregado tampoco pide día', async () => {
      await abrir('Le regreso dinero', entregadoYPagado, /Efectivo, \$1,000\.00/)
      expect(ventana().getByText(YA_PAGADA)).toBeInTheDocument()
      escribir('100')
      expect(ventana().queryByText(/Vuelven a deberse/)).toBeNull()
      sinDia()
      fireEvent.click(como('Efectivo'))
      await mandar()
      expect(escrituras[0].cuerpo).not.toHaveProperty('dueOn')
      cerrada()
    })
    it.each([
      [/Efectivo, \$200\.00/, true],
      [/Efectivo, \$1,000\.00/, false],
    ])('🔴 con un adicional, manda la cuenta de ESE abono (%s)', async (cual, vuelve) => {
      await abrir('Le regreso dinero', entregado(conAdicional), cual)
      escribir('100')
      expect(!!ventana().queryByText('Vuelven a deberse $100.00.')).toBe(vuelve)
      expect(!!ventana().queryByText(YA_PAGADA)).toBe(!vuelve)
      expect(!!ventana().queryByLabelText('¿Qué día te lo paga?')).toBe(vuelve)
    })
    it('cancelado: se puede, y ni vuelve a deberse ni hay que explicarlo', async () => {
      await abrir('Le regreso dinero', canceladoConAlgo, EFECTIVO_300)
      escribir('200')
      expect(ventana().queryByText(/deberse/)).toBeNull()
      sinDia()
      fireEvent.click(como('Efectivo'))
      await mandar()
      expect(escrituras[0].cuerpo).toMatchObject({ seenRefundable: 200, amount: 200 })
      cerrada()
    })
    it('entregado y debe: el día que ya tenía viene puesto', async () => {
      await abrir('Le regreso dinero', entregadoQueDebe, /Transferencia Bancaria, \$300\.00/)
      expect(dia()).toHaveValue('2027-01-12')
      escribir('100')
      fireEvent.click(como('Transferencia Bancaria'))
      await mandar()
      expect(escrituras[0].cuerpo).toMatchObject({ dueOn: '2027-01-12' })
    })
  })

  describe('cuando dice que no', () => {
    it('🔴 cambió: dice cuánto se puede ahora, lo escrito sigue y el siguiente intento va contra eso', async () => {
      await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
      escribir('250')
      fireEvent.click(como('Transferencia Bancaria'))
      regresar('p1', 100)
      await mandar()
      expect(arriba()).toEqual([`${CAMBIÓ} De este abono ahora puedes regresar $200.00.`])
      expect(importe()).toHaveValue('250')
      expect(como('Transferencia Bancaria')).toBeChecked()
      expect(junto(importe())).toBe('De este abono puedes regresar $200.00 o menos.')
      escribir('200')
      await mandar()
      expect(escrituras.map(e => e.cuerpo.seenRefundable)).toEqual([300, 200])
      cerrada()
    })
    it.each([
      [403, 'REFUND_NEEDS_REFUND_TO_CASH', 'Necesita el permiso de devolver en efectivo.'],
      [400, 'NO_ADMITIDO_EN_ESTA_ENTRADA', 'Este cobro sólo se devuelve por el mismo medio con que se pagó.'],
    ])('la forma (%s): junto a «¿Cómo?», hasta que se escoge otra', async (status, code, message) => {
      await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
      guion = [{ status, code, message }]
      escribir('100')
      fireEvent.click(como('Efectivo'))
      await mandar()
      const formas = ventana().getByRole('radiogroup', { name: '¿Cómo se lo regresas?' })
      expect(formas).toHaveAccessibleDescription(message)
      expect(como('Efectivo')).toHaveFocus()
      expect(arriba()).toEqual([])
      fireEvent.click(como('Transferencia Bancaria'))
      expect(formas).toBeValid()
      await mandar()
      cerrada()
    })
    it.each<[string, ComoSeRegresa[], ComoSeRegresa[][]]>([
      ['la única, que venía puesta, se cambia por otra', ['CASH'], [['BANK_TRANSFER']]],
      ['de dos sin escoger queda una', ['CASH', 'SAME'], [['BANK_TRANSFER']]],
      ['ya no había ninguna y aparece una', ['CASH', 'SAME'], [[], ['BANK_TRANSFER']]],
    ])('🔴 al releer %s: la escoge la persona', async (_, alAbrir, relecturas) => {
      const { money } = listoYDebe
      await entrar({ ...listoYDebe, money: { ...money, movements: money.movements.map(m => ({ ...m, refundWays: alAbrir })) } })
      ficha.money!.movements[0].refundWays = relecturas[0]
      tocar('Le regreso dinero', EFECTIVO_300)
      if (alAbrir.length === 1) expect(como('Efectivo')).toBeChecked()
      await pasan(50)
      for (const refundWays of relecturas.slice(1)) {
        expect(ventana().queryByRole('radio')).toBeNull()
        ficha.money!.movements[0].refundWays = refundWays
        void qc.invalidateQueries()
        await pasan(50)
      }
      expect(como('Transferencia Bancaria')).not.toBeChecked()
      escribir('100')
      await mandar()
      expect(escrituras).toEqual([])
      expect(como('Transferencia Bancaria')).toHaveFocus()
    })
    it.each<[string, ComoSeRegresa[]]>([
      ['quedan dos', ['BANK_TRANSFER', 'SAME']],
      ['queda una', ['BANK_TRANSFER']],
    ])('🔴 la forma escogida mientras releía ya no se ofrece y %s: la escoge la persona', async (_, refundWays) => {
      await entrar(listoYDebe)
      ficha.money!.movements[0].refundWays = refundWays
      tocar('Le regreso dinero', EFECTIVO_300)
      fireEvent.click(como('Efectivo'))
      await pasan(50)
      expect(como('Transferencia Bancaria')).not.toBeChecked()
      escribir('100')
      await mandar()
      expect(ventana().getByRole('radiogroup', { name: '¿Cómo se lo regresas?' })).toHaveAccessibleDescription(
        'Escoge cómo se lo regresas.',
      )
      expect(escrituras).toEqual([])
    })
    it.each<[string, ComoSeRegresa[]]>([
      ['escogida', ['CASH', 'BANK_TRANSFER']],
      ['que venía puesta', ['CASH']],
    ])('🔴 sin permiso para la forma %s, y al releer queda otra: no se pone sola, y sigue a la vista por qué', async (_, refundWays) => {
      const { money } = listoYDebe
      const movements = money.movements.map(m => ({ ...m, refundWays }))
      await abrir('Le regreso dinero', { ...listoYDebe, money: { ...money, movements } }, EFECTIVO_300)
      escribir('100')
      if (refundWays.length > 1) fireEvent.click(como('Efectivo'))
      expect(como('Efectivo')).toBeChecked()
      const message = 'Necesita el permiso de devolver en efectivo.'
      guion = [{ status: 403, code: 'REFUND_NEEDS_REFUND_TO_CASH', message }]
      ficha.money!.movements[0].refundWays = ['BANK_TRANSFER']
      await mandar()
      const formas = ventana().getByRole('radiogroup', { name: '¿Cómo se lo regresas?' })
      expect(ventana().queryByRole('radio', { name: 'Efectivo' })).toBeNull()
      expect(como('Transferencia Bancaria')).not.toBeChecked()
      expect(formas).toHaveAccessibleDescription(message)
      expect(como('Transferencia Bancaria')).toHaveFocus()
      await mandar()
      expect(escrituras).toHaveLength(1)
      expect(formas).toHaveAccessibleDescription(message)
      fireEvent.click(como('Transferencia Bancaria'))
      expect(formas).toBeValid()
      await mandar()
      expect(escrituras[1].cuerpo).toMatchObject({ amount: 100, how: 'BANK_TRANSFER' })
      cerrada()
    })
    it('🔴 y si ya no queda ninguna forma, el motivo va arriba', async () => {
      await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
      escribir('100')
      fireEvent.click(como('Efectivo'))
      const message = 'Necesita el permiso de devolver en efectivo.'
      guion = [{ status: 403, code: 'REFUND_NEEDS_REFUND_TO_CASH', message }]
      ficha.money!.movements[0].refundWays = []
      await mandar()
      expect(arriba()).toEqual([message])
      expect(confirmar()).toBeDisabled()
    })
    it('🔴 la caja se cerró: junto a la caja, y la que queda la escoge la persona', async () => {
      await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
      escribir('100')
      fireEvent.click(como('Efectivo'))
      cajas = { open: [BARRA], usesCash: true }
      await mandar()
      const caja = ventana().getByRole('group', { name: '¿De qué caja sale el efectivo?' })
      expect(caja).toHaveAccessibleDescription('Esa caja ya se cerró. Escoge otra.')
      expect(within(caja).getByRole('radio', { name: /Barra/ })).not.toBeChecked()
      expect(arriba()).toEqual([])
      fireEvent.click(within(caja).getByRole('radio', { name: /Barra/ }))
      await mandar()
      expect(escrituras.map(e => e.cuerpo.cashRegister)).toEqual(['PRINCIPAL', 'caja-2'])
    })
    it('el importe y el día, junto a su campo', async () => {
      await abrir('Le regreso dinero', entregado(listoYDebe), EFECTIVO_300)
      guion = [
        { status: 400, code: 'WORK_ORDER_AMOUNT', message: 'Con eso faltaría $0.01.', details: { suggested: 99 } },
        { status: 400, code: 'WORK_ORDER_DUE_ON', message: 'Ese día es de más de un año.' },
      ]
      escribir('100')
      fireEvent.click(como('Transferencia Bancaria'))
      ponerDia('2028-06-15')
      await mandar()
      expect(junto(importe())).toBe('Con eso faltaría $0.01.')
      fireEvent.click(boton('Poner $99.00'))
      await mandar()
      expect(junto(dia())).toBe('Ese día es de más de un año.')
      expect(arriba()).toEqual([])
      ponerDia('2027-01-16')
      escribir('')
      await mandar()
      expect(escrituras).toHaveLength(2)
      expect(dia()).toBeValid() // no salió: de ese día no se ha quejado nadie
    })
    it('al releer ya no se puede regresar nada: lo dice y no deja', async () => {
      await entrar(listoYDebe)
      Object.assign(ficha.money!.movements[0], { refundWays: [], refundable: 0 })
      tocar('Le regreso dinero', EFECTIVO_300)
      await pasan(50)
      expect(arriba()).toEqual([YA_NO])
      expect(confirmar()).toBeDisabled()
      expect(ventana().queryByRole('button', { name: /\$0\.00/ })).toBeNull() // ni «Todo: $0.00»
    })
  })
})

// ---------- Lo que es igual en las dos ----------
describe.each([
  {
    que: 'Lo anoté mal' as const,
    llenar: () => escribir('100'),
    deOtro: (cuanto: number) => corregir('p1', cuanto, { by: 'Luis' }),
    resumen: 'De $300.00 a $100.00 · Efectivo',
    quedaron: 100,
    anterior: 'La corrección anterior sí se anotó.',
    siQuedo: 'Este abono se corrigió a las 5:12 p.m. · Ana.',
    deLuis: 'Este abono se corrigió a las 5:12 p.m. · Luis.',
    noAparece: 'La corrección que intentaste a las 5:12 p.m. no aparece.',
    laMiaNo: 'La tuya a las 5:12 p.m. no aparece.',
  },
  {
    que: 'Le regreso dinero' as const,
    llenar: () => {
      escribir('200')
      fireEvent.click(como('Efectivo'))
    },
    deOtro: (cuanto: number) => regresar('p1', cuanto, { by: 'Luis' }),
    resumen: '$200.00 · Efectivo · Caja principal',
    quedaron: 100,
    anterior: 'La devolución anterior sí se anotó.',
    siQuedo: 'Se regresaron $200.00 a las 5:12 p.m. · Ana.',
    deLuis: 'Se regresaron $50.00 a las 5:12 p.m. · Luis.',
    noAparece: 'La devolución que intentaste a las 5:12 p.m. no aparece.',
    laMiaNo: 'La tuya de $200.00 a las 5:12 p.m. no aparece.',
  },
])('$que · red', ({ que, llenar, deOtro, resumen, quedaron, anterior, siQuedo, deLuis, noAparece, laMiaNo }) => {
  const abrirla = async () => {
    await abrir(que, listoYDebe, EFECTIVO_300)
    llenar()
  }
  const dejarEnDuda = async (paso: 'pierde' | 'no-llega') => {
    averigua = false
    guion = [paso]
    await mandar(YA_AVERIGUO)
  }
  const reabrir = async () => {
    fireEvent.click(boton('Cerrar'))
    await pasan(50)
    tocar(que, EFECTIVO_300)
    await pasan(50)
  }

  it('🔴 hasta releer no se manda; si no se pudo, lo dice y «Reintentar» lo arregla', async () => {
    await entrar(listoYDebe)
    hayLecturas = false
    tocar(que, EFECTIVO_300)
    llenar()
    expect(confirmar()).toBeDisabled()
    await pasan(10_000)
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(confirmar()).toBeDisabled()
    hayLecturas = true
    fireEvent.click(ventana().getAllByRole('button', { name: 'Reintentar' })[0])
    await pasan(50)
    expect(confirmar()).toBeEnabled()
  })

  it('3 segundos: se apaga, otro toque no manda otro y no se cierra', async () => {
    await abrirla()
    demora = 3_000
    fireEvent.click(confirmar())
    await pasan(1_000)
    expect(boton('Anotando…')).toBeDisabled()
    fireEvent.click(confirmar())
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(boton('Cancelar')).toBeDisabled()
    expect(importe().closest('[inert]')).not.toBeNull()
    await pasan(2_100)
    cerrada()
    expect(escrituras).toHaveLength(1)
    expect(ficha.money!.received).toBe(quedaron)
  })

  it('🔴 se pierde la respuesta y el guardado seguro averigua que quedó: la persona no hace nada', async () => {
    await abrirla()
    guion = ['pierde']
    await mandar(YA_AVERIGUO)
    cerrada()
    expect(escrituras).toHaveLength(1)
    expect(ficha.money!.received).toBe(quedaron)
  })

  it('🔴 nadie sabe: lo dice, congela lo escrito y otra vez manda exactamente lo mismo; queda una', async () => {
    await abrirla()
    await dejarEnDuda('pierde')
    expect(arriba()).toEqual([DUDA])
    expect(ventana().getByText(resumen)).toBeInTheDocument()
    expect(ventana().queryByRole('textbox')).toBeNull()
    expect(ventana().queryByRole('radio')).toBeNull()
    expect(boton('Cerrar')).toBeEnabled()
    await pasan(50)
    expect(boton('Intentar otra vez')).toBeEnabled()
    await mandar()
    cerrada()
    expect(escrituras).toHaveLength(2)
    expect(escrituras[1]).toEqual(escrituras[0])
    expect(ficha.money!.received).toBe(quedaron)
  })

  it('🔴 entró otra persona en este navegador: se dice y no se ofrece repetir', async () => {
    await abrirla()
    averigua = false
    guion = ['pierde']
    fireEvent.click(confirmar())
    await pasan(5)
    sesion = 'sesion-b'
    await pasan(YA_AVERIGUO)
    expect(arriba()).toHaveLength(1)
    expect(arriba()[0]).not.toBe(DUDA)
    expect(ventana().queryByRole('button', { name: 'Intentar otra vez' })).toBeNull()
    expect(confirmar()).toBeDisabled()
    expect(boton('Cerrar')).toBeEnabled()
  })

  it('un «no» sin lugar propio va arriba, con el texto del SERVIDOR', async () => {
    await abrirla()
    guion = [{ status: 403, code: 'FORBIDDEN', message: 'No tienes permiso para devolver.' }]
    const escrito = importe().value
    await mandar()
    expect(arriba()).toEqual(['No tienes permiso para devolver.'])
    expect(importe()).toHaveValue(escrito)
    expect(confirmar()).toBeEnabled()
  })

  it('esa llave ya era de otra: se cierra y dice que la anterior sí se anotó', async () => {
    await abrirla()
    guion = [{ status: 409, ...REPETIDA }]
    await mandar()
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: anterior, description: 'E-0142 · Ana' })
  })

  describe('se cerró en duda y se vuelve a abrir', () => {
    it('🔴 sí había quedado: lo enseña, con hora y quién', async () => {
      await abrirla()
      await dejarEnDuda('pierde')
      await reabrir()
      expect(ventana().getByText(siQuedo)).toBeInTheDocument()
      expect(ventana().queryByText(/no aparece/)).toBeNull()
    })
    it('no quedó: dice que no aparece; el recuerdo sigue al cerrar y se borra cuando queda', async () => {
      await abrirla()
      await dejarEnDuda('no-llega')
      await reabrir()
      expect(ventana().getByText(noAparece)).toBeInTheDocument()
      fireEvent.click(boton('Cancelar'))
      tocar(que, EFECTIVO_300)
      await pasan(50)
      expect(ventana().getByText(noAparece)).toBeInTheDocument()
      llenar()
      await mandar()
      cerrada()
      tocar(que, EFECTIVO_300)
      await pasan(50)
      expect(ventana().queryByText(/no aparece|a las 5:12/)).toBeNull()
    })
    it('🔴 y si otra vez queda en duda, sólo se habla de la de ahora', async () => {
      await abrirla()
      await dejarEnDuda('no-llega')
      await reabrir()
      llenar()
      averigua = false
      guion = ['no-llega', 'no-llega']
      await mandar(YA_AVERIGUO)
      expect(arriba()).toEqual([DUDA])
      expect(ventana().queryByText(noAparece)).toBeNull()
    })
    it('🔴 mientras relee, o si no pudo, no afirma nada', async () => {
      await abrirla()
      await dejarEnDuda('pierde')
      hayLecturas = false
      await reabrir()
      await pasan(10_000)
      expect(ventana().queryByText(/no aparece|a las 5:12/)).toBeNull()
    })
    it('🔴 la mía no entró y otra persona hizo una: la enseña, y dice que la mía no aparece', async () => {
      await abrirla()
      await dejarEnDuda('no-llega')
      deOtro(que === 'Lo anoté mal' ? 250 : 50)
      await reabrir()
      expect(ventana().getByText(deLuis)).toBeInTheDocument()
      expect(ventana().getByText(laMiaNo)).toBeInTheDocument()
    })
    it('🔴 es de esta ventana: en la otra, o en otro abono, no sale', async () => {
      await abrir(que, corregido, EFECTIVO_300)
      llenar()
      await dejarEnDuda('no-llega')
      fireEvent.click(boton('Cerrar'))
      await pasan(50)
      for (const [otra, cual] of [
        [que === 'Lo anoté mal' ? 'Le regreso dinero' : 'Lo anoté mal', EFECTIVO_300],
        [que, /Transferencia Bancaria, \$400\.00/],
      ] as const) {
        tocar(otra, cual)
        await pasan(50)
        expect(ventana().queryByText(/no aparece/)).toBeNull()
        fireEvent.click(boton('Cancelar'))
      }
    })
  })
})

it('🔴 corregido de $300 a $500 y otra persona a $400: la mía sí aparece, aunque ahora diga otra cosa', async () => {
  await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
  escribir('500')
  averigua = false
  guion = ['pierde']
  await mandar(YA_AVERIGUO)
  corregir('p1', 400, { by: 'Luis' })
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Lo anoté mal', EFECTIVO_300)
  await pasan(50)
  expect(ventana().getByText('Este abono se corrigió a las 5:12 p.m. · Ana.')).toBeInTheDocument()
  expect(ventana().getByText('Este abono se corrigió a las 5:12 p.m. · Luis.')).toBeInTheDocument()
  expect(ventana().queryByText(/no aparece/)).toBeNull()
  expect(importe()).toHaveValue('400')
})

it('🔴 de $300 a $500 y luego a $400: las dos correcciones son del original', async () => {
  await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
  escribir('500')
  await mandar()
  tocar('Lo anoté mal', EFECTIVO_300)
  await pasan(50)
  expect(importe()).toHaveValue('500')
  escribir('400')
  expect(ventana().getByText('Vuelven a deberse $100.00.')).toBeInTheDocument()
  averigua = false
  guion = ['pierde']
  await mandar(YA_AVERIGUO)
  expect(escrituras.map(e => [e.ruta, e.cuerpo.seenAmount, e.cuerpo.actualAmount])).toEqual([
    ['w1/payments/p1/correct', 300, 500],
    ['w1/payments/p1/correct', 500, 400],
  ])
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Lo anoté mal', EFECTIVO_300)
  await pasan(50)
  expect(ventana().getByText('Este abono se corrigió a las 5:12 p.m. · Ana.')).toBeInTheDocument()
  expect(ventana().queryByText(/no aparece/)).toBeNull()
  expect(importe()).toHaveValue('400')
})

const LA_CORRECCION = /Corrección · Efectivo, \$200\.00/
it.each([
  ['del abono original, los $300 enteros', EFECTIVO_300, 300],
  ['de la corrección de $200, sólo los $100 que le quedan', LA_CORRECCION, 100],
])('🔴 $300 que eran $500 y al final $400: se puede regresar, %s', async (_, cual, queda) => {
  const TODO = `$${queda}.00`
  await abrir('Le regreso dinero', corregidoDosVeces, cual)
  fireEvent.click(como('Efectivo'))
  escribir(String(queda + 1))
  await mandar()
  expect(ventana().getByText(`De este abono puedes regresar ${TODO} o menos.`)).toBeInTheDocument()
  expect(escrituras).toEqual([])
  fireEvent.click(boton(`Todo: ${TODO}`))
  await mandar()
  expect(escrituras.map(e => e.cuerpo)).toEqual([expect.objectContaining({ seenRefundable: queda, amount: queda })])
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

it('🔴 regresar lo que se anotó al corregir: la devolución nombra al original, y es la mía', async () => {
  await entrar(corregidoDosVeces)
  fireEvent.keyDown(within(dinero()).getByRole('button', { name: LA_CORRECCION }), { key: 'Enter' })
  expect(screen.queryByRole('menuitem', { name: 'Lo anoté mal' })).toBeNull() // a una corrección no se le corrige
  fireEvent.click(screen.getByRole('menuitem', { name: 'Le regreso dinero' }))
  await pasan(50)
  escribir('75')
  fireEvent.click(como('Efectivo'))
  averigua = false
  guion = ['pierde']
  await mandar(YA_AVERIGUO)
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Le regreso dinero', LA_CORRECCION)
  await pasan(50)
  expect(ventana().getByText('Se regresaron $75.00 a las 5:12 p.m. · Ana.')).toBeInTheDocument()
  expect(ventana().queryByText(/no aparece/)).toBeNull()
})

it('🔴 otro abono corregido mientras tanto no contesta por el mío', async () => {
  await abrir('Lo anoté mal', corregido, EFECTIVO_300)
  escribir('400')
  averigua = false
  guion = ['no-llega']
  await mandar(YA_AVERIGUO)
  corregir('p2', 50, { by: 'Luis' })
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Lo anoté mal', EFECTIVO_300)
  await pasan(50)
  expect(ventana().getByText('La corrección que intentaste a las 5:12 p.m. no aparece.')).toBeInTheDocument()
  expect(ventana().queryByText(/Luis/)).toBeNull()
})

it('🔴 dos abonos iguales y otra persona regresa el OTRO: la mía no aparece', async () => {
  const EL_MIO = /Efectivo, \$300\.00.*9 ene/
  const { money } = listoYDebe
  const otro = { ...money.movements[0], id: 'p0', at: '2027-01-08T17:12:00.000Z' }
  const cuenta = { ...money.accounts[0], remaining: 400 }
  const dos = { ...money, received: 600, remaining: 400, accounts: [cuenta], movements: [...money.movements, otro] }
  await abrir('Le regreso dinero', { ...listoYDebe, money: dos }, EL_MIO)
  escribir('200')
  fireEvent.click(como('Efectivo'))
  averigua = false
  guion = ['no-llega']
  await mandar(YA_AVERIGUO)
  regresar('p0', 200, { by: 'Luis' })
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Le regreso dinero', EL_MIO)
  await pasan(50)
  expect(ventana().getByText('La devolución que intentaste a las 5:12 p.m. no aparece.')).toBeInTheDocument()
  expect(ventana().queryByText(/Luis/)).toBeNull()
})

it('🔴 una devolución de este abono no es su corrección: ni se menciona', async () => {
  await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
  escribir('200')
  averigua = false
  guion = ['no-llega']
  await mandar(YA_AVERIGUO)
  regresar('p1', 100, { by: 'Luis' })
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Lo anoté mal', EFECTIVO_300)
  await pasan(50)
  expect(ventana().getByText('La corrección que intentaste a las 5:12 p.m. no aparece.')).toBeInTheDocument()
  expect(ventana().queryByText(/Luis/)).toBeNull()
})

it.each<[string, () => void, RegExp | null]>([
  ['del mismo importe, por transferencia: no es la mía', () => regresar('p1', 200, { by: 'Luis', method: 'BANK_TRANSFER' }), /Luis/],
  ['una corrección no es una devolución: ni se menciona', () => corregir('p1', 100, { by: 'Luis' }), null],
])('🔴 la devolución no entró y otra persona anotó otra cosa; %s', async (_, loDeLuis, seDice) => {
  await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
  escribir('200')
  fireEvent.click(como('Efectivo'))
  averigua = false
  guion = ['no-llega']
  await mandar(YA_AVERIGUO)
  loDeLuis()
  fireEvent.click(boton('Cerrar'))
  await pasan(50)
  tocar('Le regreso dinero', EFECTIVO_300)
  await pasan(50)
  expect(ventana().getByText(/no aparece\.$/)).toBeInTheDocument()
  expect(!!ventana().queryByText(seDice ?? /Luis/)).toBe(!!seDice)
})

describe('🔴 los decimales no hacen dudar de lo que sí es', () => {
  const seCerroEnDuda = async (que: Que, cual: RegExp) => {
    averigua = false
    guion = ['pierde']
    await mandar(YA_AVERIGUO)
    fireEvent.click(boton('Cerrar'))
    await pasan(50)
    tocar(que, cual)
    await pasan(50)
    expect(ventana().getByText(/a las 5:12 p\.m\. · Ana\.$/)).toBeInTheDocument()
    expect(ventana().queryByText(/no aparece/)).toBeNull()
  }
  it('corregir de $300.10 a $200.20: es la mía', async () => {
    await abrir('Lo anoté mal', conUno(300.1), /Efectivo, \$300\.10/)
    expect(importe()).toHaveValue('300.10')
    escribir('200.2')
    await seCerroEnDuda('Lo anoté mal', /Efectivo, \$300\.10/)
  })
  it('regresar $700.10 + $30.44 de propina: es la mía', async () => {
    const [p2, p1] = listoYPagado.money.movements
    const money = { ...listoYPagado.money, movements: [{ ...p2, amount: 700.1, tip: 30.44, refundable: 730.54 }, p1] }
    await abrir('Le regreso dinero', { ...listoYPagado, money }, /Tarjeta de Crédito, \$/)
    escribir('730.54')
    fireEvent.click(ventana().getByRole('checkbox'))
    await seCerroEnDuda('Le regreso dinero', /^Más acciones: Tarjeta de Crédito, \$/)
    expect(ventana().getByText(/^Se regresaron \$730\.54 /)).toBeInTheDocument()
  })
  it('corregir hasta justo lo que falta sí se puede', async () => {
    const de = conUno(100.1)
    await abrir('Lo anoté mal', { ...de, money: { ...de.money!, remaining: 110.23 } }, /Efectivo, \$/)
    escribir('210.33')
    expect(importe()).toBeValid()
  })
})

// ---------- Lo que es igual en las tres ----------
const REGRESADO = /Regresado · Efectivo, −\$100\.00/
describe.each<[Que, FichaVista, RegExp, () => void]>([
  ['Lo anoté mal', listoYDebe, EFECTIVO_300, () => escribir('100')],
  ['Le regreso dinero', listoYDebe, EFECTIVO_300, () => (escribir('100'), fireEvent.click(como('Transferencia Bancaria')))],
  ['Todavía lo debe', pagadoConDevolucion, REGRESADO, () => {}],
])('«%s» · lo mandaron a la terminal', (que, de, cual, llenar) => {
  const ESPERA = 'Está esperando en la terminal. Toca «Quitar» para hacer este cambio.Quitar'
  const NO = {
    status: 409,
    code: 'WORK_ORDER_AT_TERMINAL',
    message: 'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para regresar dinero.',
  }
  const aLaTerminal = () => {
    const nada = { correctable: false, refundWays: [], stillOwedAvailable: false }
    const movements = ficha.money!.movements.map(m => ({ ...m, ...nada }))
    const atTerminal = { since: '2027-01-10T23:12:00.000Z' }
    ficha = { ...ficha, version: 8, actions: ['TERMINAL_REMOVE'], money: { ...ficha.money!, atTerminal, movements } }
  }

  it('🔴 al mandar: lo dice sin su «En Encargos», que aquí sobra, y «Quitar» cierra ésta y pide la suya', async () => {
    await abrir(que, de, cual)
    llenar()
    aLaTerminal()
    guion = [NO]
    await mandar()
    expect(arriba()).toEqual([ESPERA])
    expect(confirmar()).toBeDisabled()
    fireEvent.click(boton('Quitar'))
    await pasan(50)
    expect(screen.getByRole('alertdialog', { name: '¿Quitar E-0142 de la terminal?' })).toBeInTheDocument()
  })

  it('al abrir, si ya estaba ahí: lo dice sin tener que mandar', async () => {
    await entrar(de)
    aLaTerminal()
    tocar(que, cual)
    await pasan(50)
    expect(arriba()).toEqual([ESPERA])
    expect(confirmar()).toBeDisabled()
  })

  it('🔴 si no se pudo releer, «Quitar» no se toca: quizá ya lo cobraron', async () => {
    await abrir(que, de, cual)
    llenar()
    guion = [NO]
    hayLecturas = false
    await mandar(10_000)
    expect(arriba()).toContain(ESPERA)
    expect(boton('Quitar')).toBeDisabled()
  })

  it('🔴 en duda, no tapa que no sabemos si quedó ni que se puede repetir', async () => {
    await abrir(que, de, cual)
    llenar()
    averigua = false
    guion = ['no-llega']
    aLaTerminal()
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([expect.stringMatching(/^No sabemos si/)])
    expect(boton('Intentar otra vez')).toBeEnabled()
  })

  it('ya lo habían quitado: no estorba y se puede seguir; dice que cambió, para que no parezca que se guardó', async () => {
    await abrir(que, de, cual)
    llenar()
    guion = [NO]
    await mandar()
    expect(arriba()).toEqual([expect.stringMatching(/^Este encargo cambió mientras lo tenías abierto\./)])
    expect(confirmar()).toBeEnabled()
  })
})

describe('al volver a la pestaña que ya estaba abierta, con algo escrito', () => {
  it('🔴 otra persona ya regresó una parte: lo avisa, y no se borra ni se manda nada', async () => {
    await abrir('Le regreso dinero', listoYDebe, EFECTIVO_300)
    escribir('100')
    fireEvent.click(como('Transferencia Bancaria'))
    regresar('p1', 100) // quizá es la misma devolución: sin el aviso, saldría dos veces
    await volver()
    expect(escrituras).toEqual([])
    expect(importe()).toHaveValue('100')
    expect(como('Transferencia Bancaria')).toBeChecked()
    expect(ventana().getByText('De este abono ahora puedes regresar $200.00.')).toBeInTheDocument()
    await mandar()
    expect(escrituras.map(e => e.cuerpo)).toEqual([expect.objectContaining({ amount: 100, seenRefundable: 200 })])
    cerrada()
  })
  it('🔴 otra persona ya lo corrigió: lo avisa, y no se borra ni se manda nada', async () => {
    await abrir('Lo anoté mal', listoYDebe, EFECTIVO_300)
    escribir('100')
    corregir('p1', 250)
    await volver()
    expect(escrituras).toEqual([])
    expect(importe()).toHaveValue('100')
    expect(ventana().getByText('Ahora dice $250.00.')).toBeInTheDocument()
    await mandar()
    expect(escrituras.map(e => e.cuerpo)).toEqual([expect.objectContaining({ actualAmount: 100, seenAmount: 250 })])
    cerrada()
  })
})

describe('Todavía lo debe', () => {
  const otraDeuda = { ...entregadoYPagado, money: { ...pagadoConDevolucion.money, deliveredAt: '2027-01-10T18:00:00.000Z' } }

  it('pregunta con el importe; sale con la versión y vuelve a faltar', async () => {
    await abrir('Todavía lo debe', pagadoConDevolucion, REGRESADO)
    expect(screen.getByRole('alertdialog', { name: '¿Todavía lo debe?' })).toHaveAccessibleDescription(
      'Se le regresaron $100.00. ¿Todavía los debe? Con esto vuelven a deberse; no se mueve dinero.',
    )
    sinDia()
    expect(confirmar()).toHaveTextContent('Todavía lo debe')
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/refunds/r1/still-owed', cuerpo: { expectedVersion: 7 } }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Vuelven a deberse $100.00 en E-0142' })
    expect(dinero()).toHaveTextContent('Falta$100.00')
  })

  it('🔴 si hubo propina: dice lo que se regresó y lo que vuelve a deberse, que no es lo mismo', async () => {
    const { money } = pagadoConDevolucion
    const movements = money.movements.map(m => (m.id === 'r1' ? { ...m, tip: 35.5 } : m))
    await abrir('Todavía lo debe', { ...pagadoConDevolucion, money: { ...money, movements } }, REGRESADO)
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      'Se le regresaron $135.50. ¿Todavía los debe? Con esto vuelven a deberse $100.00, sin la propina; no se mueve dinero.',
    )
    await mandar()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Vuelven a deberse $100.00 en E-0142' })
  })

  it('ya entregado pide qué día paga', async () => {
    await abrir('Todavía lo debe', otraDeuda, REGRESADO)
    await mandar()
    expect(junto(dia())).toBe('Escoge qué día te lo paga.')
    expect(dia()).toHaveFocus()
    expect(escrituras).toEqual([])
    ponerDia('2027-01-15')
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ expectedVersion: 7, dueOn: '2027-01-15' })
    cerrada()
  })

  it('el «no» del día va junto al día', async () => {
    await abrir('Todavía lo debe', otraDeuda, REGRESADO)
    guion = [{ status: 400, code: 'WORK_ORDER_DUE_ON', message: 'Ese día es de más de un año.' }]
    ponerDia('2028-06-15')
    await mandar()
    expect(junto(dia())).toBe('Ese día es de más de un año.')
    expect(arriba()).toEqual([])
  })

  it('cambió: lo dice arriba, relee y el siguiente intento va con la versión nueva', async () => {
    await abrir('Todavía lo debe', pagadoConDevolucion, REGRESADO)
    ficha = { ...ficha, version: 9 }
    await mandar()
    expect(arriba()).toEqual([CAMBIÓ])
    await mandar()
    expect(escrituras.map(e => e.cuerpo.expectedVersion)).toEqual([7, 9])
    cerrada()
  })

  it('🔴 otra persona ya lo dijo: no se puede dos veces', async () => {
    await abrir('Todavía lo debe', pagadoConDevolucion, REGRESADO)
    hacer('w1/refunds/r1/still-owed', { expectedVersion: 7 })
    await mandar()
    expect(arriba()).toEqual([YA_NO])
    expect(confirmar()).toBeDisabled()
    expect(ficha.money!.remaining).toBe(100)
  })

  it('un 400 va arriba, con el texto del SERVIDOR', async () => {
    await abrir('Todavía lo debe', pagadoConDevolucion, REGRESADO)
    guion = [{ status: 400, message: 'Eso ya volvió a deberse.' }]
    await mandar()
    expect(arriba()).toEqual(['Eso ya volvió a deberse.'])
  })

  it('🔴 la respuesta se pierde y nadie sabe, pero la ficha ya lo trae: quedó, sin repetir', async () => {
    await abrir('Todavía lo debe', otraDeuda, REGRESADO)
    ponerDia('2027-01-15')
    averigua = false
    guion = ['pierde']
    await mandar(YA_AVERIGUO)
    cerrada()
    expect(escrituras).toHaveLength(1)
  })

  it('🔴 no llegó y alguien lo mandó a la terminal: que ya no se ofrezca no quiere decir que se hizo', async () => {
    await abrir('Todavía lo debe', pagadoConDevolucion, REGRESADO)
    averigua = false
    guion = ['no-llega']
    ficha = {
      ...ficha,
      version: 8,
      money: { ...ficha.money!, movements: ficha.money!.movements.map(m => ({ ...m, stillOwedAvailable: false })) },
    }
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual(['No sabemos si quedó. Intenta otra vez: no se hace dos veces.'])
  })

  it('🔴 ni si quedó, pero con otro día', async () => {
    await abrir('Todavía lo debe', otraDeuda, REGRESADO)
    ponerDia('2027-01-15')
    averigua = false
    guion = ['no-llega']
    hacer('w1/refunds/r1/still-owed', { expectedVersion: 7, dueOn: '2027-01-20' })
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual(['No sabemos si quedó. Intenta otra vez: no se hace dos veces.'])
    expect(ventana().queryByLabelText('¿Qué día te lo paga?')).toBeNull()
    expect(boton('Cerrar')).toBeEnabled()
  })

  it('mientras guarda no se cierra ni se le puede cambiar el día', async () => {
    await abrir('Todavía lo debe', otraDeuda, REGRESADO)
    ponerDia('2027-01-15')
    demora = 3_000
    await mandar(1_000)
    expect(dia().closest('[inert]')).not.toBeNull()
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(boton('Anotando…')).toBeDisabled()
    await pasan(2_100)
    cerrada()
    expect(escrituras).toHaveLength(1)
  })
})

// Con los avisos generales del panel puestos, como en la página: en un teléfono tapan lo que dice la ventana. Va al final porque ya no se quitan.
describe('el aviso general y la ventana no dicen dos cosas', () => {
  beforeAll(() => avisarDeGuardados())
  beforeEach(() => aLaVista.clear())
  afterEach(() => [...aLaVista].forEach(a => a.onOpenChange?.(false)))
  const rojos = () => [...aLaVista].filter(a => a.variant === 'destructive').map(a => a.title)

  it.each(['Lo anoté mal', 'Le regreso dinero'] as const)(
    '🔴 «%s» cerrada en duda sigue en rojo; al volver a abrir, cuando ya lo dice, se quita',
    async que => {
      await abrir(que, listoYDebe, EFECTIVO_300)
      escribir('100')
      if (que === 'Le regreso dinero') fireEvent.click(como('Efectivo'))
      averigua = false
      guion = ['no-llega']
      await mandar(YA_AVERIGUO)
      fireEvent.click(boton('Cerrar'))
      await pasan(50)
      expect(rojos()).toHaveLength(1)
      tocar(que, EFECTIVO_300)
      expect(rojos()).toHaveLength(1) // todavía nadie se lo ha dicho
      await pasan(50)
      expect(ventana().getByText(/no aparece\.$/)).toBeInTheDocument()
      expect(rojos()).toEqual([])
    },
  )
})
