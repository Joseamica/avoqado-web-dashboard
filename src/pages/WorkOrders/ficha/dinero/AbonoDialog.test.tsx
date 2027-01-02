// «Anotar abono» y «Recibido antes de usar Avoqado» desde la ficha completa: la página, `api.ts`, el guardado seguro y TanStack son los de verdad. Sólo se
// finge la red, con un SERVIDOR chico que cumple el contrato. Se comprueba lo que la persona ve y lo que sale. Textos reales de es/.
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
import type { AbonoInput, CajasAbiertas, FichaVista, MovimientoVista } from '@/types/workOrder'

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

const { sinCuenta, listoYDebe, entregadoQueDebe, porAprobar, conAdicional, conDosAbonos } = fichaConDinero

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
let lecturas: string[]
let escrituras: { ruta: string; cuerpo: Record<string, unknown> }[]
let anotados: Map<unknown, string>
let folios: Map<string, { status: number; data: object }>

const CAJA = { register: 'PRINCIPAL', name: 'Caja principal', openedAt: '2027-01-10T15:05:00.000Z', openedBy: 'María' }
const BARRA = { ...CAJA, register: 'caja-2', name: 'Barra' }
const CAMBIO = { status: 409, code: 'WORK_ORDER_CHANGED', message: 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.' }
const EN_TERMINAL = {
  status: 409,
  code: 'WORK_ORDER_AT_TERMINAL',
  message: 'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para anotar un abono.',
}
const ESTA_EN_LA_TERMINAL = 'Está esperando en la terminal. Toca «Quitar» para anotar un abono.'
const abono = (id: string, amount: number, at: string, mas: Partial<MovimientoVista> = {}): MovimientoVista => ({
  ...conDosAbonos.money.movements[1],
  id,
  amount,
  at,
  by: 'Ana',
  ...mas,
})
/** Lo que hace el SERVIDOR al recibir un abono, de quien sea. */
function recibir(amount: number, mas: Partial<MovimientoVista> = {}) {
  const m = ficha.money!
  const abierta = m.accounts.find(a => a.state === 'OPEN')
  const remaining = m.remaining - amount
  const cuenta = { orderId: 'o1', folio: ficha.folio, additional: false, total: m.remaining, saleOn: null, ...abierta }
  ficha = {
    ...ficha,
    money: {
      ...m,
      received: m.received + amount,
      remaining,
      accounts: [...m.accounts.filter(a => a !== abierta), { ...cuenta, remaining, state: remaining ? 'OPEN' : 'PAID' }],
      movements: [abono(`nuevo-${m.movements.length}`, amount, new Date().toISOString(), mas), ...m.movements],
    },
    actions: remaining ? ficha.actions : ['DELIVER', 'CANCEL_WITH_MONEY'],
  }
}
function hacer(ruta: string, cuerpo: Record<string, unknown>): { status: number; data: object } {
  const bien = () => ({ status: 200, data: ficha })
  const no = ({ status, ...data }: { status: number }) => ({ status, data })
  if (ruta.endsWith('/received-before')) {
    if (cuerpo.expectedVersion !== ficha.version) return no(CAMBIO)
    const receivedBefore = cuerpo.amount as number
    const { money } = ficha
    ficha = {
      ...ficha,
      version: ficha.version + 1,
      receivedBefore: receivedBefore || undefined,
      money: money && { ...money, receivedBefore, remaining: money.agreed - receivedBefore - money.received },
    }
    return bien()
  }
  const { moneyKey, amount, method, cashRegister, expectedRemaining } = cuerpo as unknown as AbonoInput
  const antes = anotados.get(moneyKey)
  if (antes) return antes === JSON.stringify(cuerpo) ? bien() : no({ status: 409, ...REPETIDA })
  if (ficha.money!.atTerminal) return no(EN_TERMINAL)
  if (expectedRemaining !== ficha.money!.remaining) return no(CAMBIO)
  if (method === 'CASH' && cajas.usesCash && !cajas.open.some(c => c.register === cashRegister))
    return no({ status: 400, ...{ code: 'WORK_ORDER_REGISTER', message: 'Esa caja ya se cerró. Escoge otra.' } })
  anotados.set(moneyKey, JSON.stringify(cuerpo))
  recibir(amount, { method })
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
    lecturas.push(que)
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
  // El panel repite solo un PUT que se cortó, con su mismo número: el SERVIDOR lo reconoce y contesta lo que ya hizo.
  const repetido = folios.get(folio)
  if (repetido) return responder(repetido.status, repetido.data, 'hecho')
  const hecho = typeof paso === 'object' ? { status: paso.status, data: { ...paso, status: undefined } } : hacer(ruta, cuerpo)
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
const escribir = (importe: string) =>
  fireEvent.change(ventana().getByRole('textbox', { name: '¿Cuánto recibiste?' }), { target: { value: importe } })
const importe = () => ventana().getByRole<HTMLInputElement>('textbox', { name: '¿Cuánto recibiste?' })
const forma = (name: string) => fireEvent.click(ventana().getByRole('radio', { name }))
/** Lo que dice en rojo junto al campo del importe. */
const enElImporte = () => document.getElementById(importe().getAttribute('aria-describedby') ?? '')
const arriba = () =>
  ventana()
    .queryAllByRole('alert')
    .map(a => a.textContent)
const mandar = async (name: string | RegExp = 'Anotar abono', ms = 50) => {
  fireEvent.click(boton(name))
  await pasan(ms)
}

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
  lecturas = []
}
const tocarAbono = () => fireEvent.click(screen.getByRole('button', { name: 'Anotar abono' }))
/** La ficha a la vista y la ventana ya lista para mandar. */
async function abrir(de: FichaVista = listoYDebe) {
  await entrar(de)
  tocarAbono()
  await pasan(50)
}
/** Un abono en efectivo del que no se supo: la respuesta se pierde y el guardado seguro tampoco averigua. */
async function dejarEnDuda(paso: 'pierde' | 'no-llega', cuanto = '300') {
  averigua = false
  guion = [paso]
  escribir(cuanto)
  forma('Efectivo')
  await mandar('Anotar abono', YA_AVERIGUO)
}
const DUDA = 'No sabemos si se anotó. Intenta otra vez: no se anota dos veces.'
/** Regresa a la pestaña que ya estaba abierta: la ficha se lee otra vez, sola. */
async function volver(ms = 50) {
  act(() => void window.dispatchEvent(new Event('visibilitychange')))
  await pasan(ms)
}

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
  lecturas = []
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

describe('Anotar abono · lo normal', () => {
  it('importe, forma y caja: sale lo que se escribió, se cierra, dice que quedó y la ficha lo enseña', async () => {
    await abrir()
    escribir('300')
    forma('Efectivo')
    expect(ventana().getByText('El efectivo entra a «Caja principal».')).toBeVisible()
    await mandar()
    expect(escrituras).toEqual([
      {
        ruta: 'w1/payments',
        cuerpo: { moneyKey: expect.any(String), amount: 300, method: 'CASH', cashRegister: 'PRINCIPAL', expectedRemaining: 700 },
      },
    ])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se anotó el abono de $300.00 en E-0142' })
    expect(screen.getByRole('region', { name: 'Dinero' })).toHaveTextContent('Falta$400.00')
  })

  it('dice de qué encargo es, y ninguna forma de pago viene puesta', async () => {
    await abrir()
    expect(ventana().getByText('E-0142 · Ana')).toBeInTheDocument()
    const formas = ventana().getAllByRole('radio')
    expect(formas.map(f => f.closest('label')?.textContent)).toEqual([
      'Efectivo',
      'Transferencia Bancaria',
      'Tarjeta de Crédito',
      'Tarjeta de Débito',
    ])
    for (const f of formas) expect(f).not.toBeChecked()
  })

  it('un toque en «Falta $700.00» llena el importe', async () => {
    await abrir()
    fireEvent.click(boton('Falta $700.00'))
    expect(importe()).toHaveValue('700')
    forma('Transferencia Bancaria')
    await mandar('Anotar y dejar pagado')
    expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), amount: 700, method: 'BANK_TRANSFER', expectedRemaining: 700 })
  })

  it.each([
    ['1,250.50', 1250.5],
    ['1250,50', 1250.5],
    ['$1,200', 1200],
  ])('lee «%s» como se escribe en México', async (texto, amount) => {
    await abrir({ ...sinCuenta, money: { ...sinCuenta.money, agreed: 5000, remaining: 5000 } })
    escribir(texto)
    forma('Transferencia Bancaria')
    await mandar()
    expect(escrituras[0].cuerpo.amount).toBe(amount)
  })

  it('la nota va plegada; escrita, sale con el abono', async () => {
    await abrir()
    expect(ventana().queryByRole('textbox', { name: 'Nota (opcional)' })).toBeNull()
    fireEvent.click(boton('Agregar una nota'))
    fireEvent.change(ventana().getByRole('textbox', { name: 'Nota (opcional)' }), { target: { value: '  Lo trajo su hermana  ' } })
    escribir('100')
    forma('Transferencia Bancaria')
    await mandar()
    expect(escrituras[0].cuerpo.note).toBe('Lo trajo su hermana')
  })
})

describe('Anotar abono · la nota tiene tope', () => {
  const nota = () => ventana().getByRole<HTMLTextAreaElement>('textbox', { name: 'Nota (opcional)' })
  const quedan = () => ventana().queryByText(/^Te quedan? /)?.textContent
  const poner = (cuantas: number) => fireEvent.change(nota(), { target: { value: 'a'.repeat(cuantas) } })

  it('200 caracteres, y cuántos quedan sólo cuando ya casi', async () => {
    await abrir()
    fireEvent.click(boton('Agregar una nota'))
    expect(nota().maxLength).toBe(200)
    poner(179)
    expect(quedan()).toBeUndefined()
    poner(180)
    expect(quedan()).toBe('Te quedan 20 caracteres')
    expect(nota()).toHaveAccessibleDescription('Te quedan 20 caracteres')
    poner(199)
    expect(quedan()).toBe('Te queda 1 carácter')
    poner(200)
    expect(quedan()).toBe('Te quedan 0 caracteres')
  })
})

describe('Anotar abono · queda pagado completo', () => {
  const PAGADO = (total: string) => `Con esto queda pagado completo: ${total}. Cuenta como venta de hoy.`
  it.each<[string, FichaVista, string, string]>([
    ['sin cuenta todavía', sinCuenta, '1000', '$1,000.00'],
    ['con abonos: el total de la cuenta, no lo que falta', listoYDebe, '700', '$1,000.00'],
    ['con algo de antes de usar Avoqado: la cuenta es por menos que lo acordado', entregadoQueDebe, '500', '$800.00'],
    ['un adicional: el de ESA cuenta', conAdicional, '300', '$500.00'],
  ])('%s', async (_, de, loQueFalta, total) => {
    await abrir(de)
    escribir('1')
    expect(ventana().queryByText(/queda pagado completo/)).toBeNull()
    expect(boton('Anotar abono')).toBeEnabled()
    escribir(loQueFalta)
    expect(ventana().getByText(PAGADO(total))).toBeInTheDocument()
    expect(boton('Anotar y dejar pagado')).toBeEnabled()
  })
})

describe('Anotar abono · lo que falta por llenar se dice donde se corrige', () => {
  it('sin nada escrito: dice qué falta, lleva ahí y no sale nada', async () => {
    await abrir()
    expect(arriba()).toEqual([])
    await mandar()
    expect(enElImporte()).toHaveTextContent('Escribe cuánto recibiste.')
    expect(ventana().getByText('Escoge cómo te pagó.')).toBeInTheDocument()
    expect(importe()).toHaveFocus()
    expect(escrituras).toEqual([])
    expect(boton('Anotar abono')).toBeEnabled()
  })
  it('con importe y sin forma de pago, lleva a la forma', async () => {
    await abrir()
    escribir('300')
    await mandar()
    expect(ventana().getByRole('radio', { name: 'Efectivo' })).toHaveFocus()
    expect(escrituras).toEqual([])
  })
  it('más de lo que falta: junto al importe, sin esperar al SERVIDOR, y un toque lo deja en lo que falta', async () => {
    await abrir()
    escribir('700.01')
    expect(enElImporte()).toHaveTextContent('Es más de lo que falta. Anota $700.00 o menos.')
    forma('Transferencia Bancaria')
    await mandar()
    expect(escrituras).toEqual([])
    fireEvent.click(boton('Falta $700.00'))
    expect(importe()).not.toHaveAttribute('aria-invalid')
  })
  it.each(['12.345', '100e', '-5'])('«%s» no es un importe', async texto => {
    await abrir()
    escribir(texto)
    expect(enElImporte()).toHaveTextContent('Escribe un importe con hasta 2 decimales.')
    forma('Transferencia Bancaria')
    await mandar()
    expect(escrituras).toEqual([])
  })
  it('$0 no es un abono', async () => {
    await abrir()
    escribir('0')
    forma('Transferencia Bancaria')
    await mandar()
    expect(enElImporte()).toHaveTextContent('Escribe cuánto recibiste.')
    expect(escrituras).toEqual([])
  })
})

describe('Anotar abono · la caja', () => {
  it('con dos obliga a escoger; la escogida es la que sale', async () => {
    cajas = { open: [CAJA, BARRA], usesCash: true }
    await abrir()
    escribir('300')
    forma('Efectivo')
    await mandar()
    expect(escrituras).toEqual([])
    expect(ventana().getByText('Escoge a qué caja entra.')).toBeInTheDocument()
    expect(ventana().getByRole('group', { name: '¿A qué caja entra el efectivo?' })).toHaveFocus()
    fireEvent.click(ventana().getByRole('radio', { name: /Barra/ }))
    await mandar()
    expect(escrituras[0].cuerpo.cashRegister).toBe('caja-2')
  })
  it('🔴 la forma de pago y la caja que faltan también las dice el lector de pantalla, y dejan de estar mal al escogerlas', async () => {
    cajas = { open: [CAJA, BARRA], usesCash: true }
    await abrir()
    const formas = () => ventana().getByRole('radiogroup', { name: '¿Cómo te pagó?' })
    const laCaja = () => ventana().getByRole('radiogroup', { name: '¿A qué caja entra el efectivo?' })
    escribir('300')
    expect(formas()).toBeValid()
    await mandar()
    expect(formas()).toBeInvalid()
    expect(formas()).toHaveAccessibleDescription('Escoge cómo te pagó.')
    forma('Efectivo')
    expect(formas()).toBeValid()
    expect(formas()).not.toHaveAttribute('aria-describedby')
    expect(laCaja()).toBeInvalid()
    expect(laCaja()).toHaveAccessibleDescription('Escoge a qué caja entra.')
    fireEvent.click(ventana().getByRole('radio', { name: /Barra/ }))
    expect(laCaja()).toBeValid()
  })
  it('ninguna abierta: dice qué hacer y en efectivo no se puede; por transferencia sí', async () => {
    cajas = { open: [], usesCash: true }
    await abrir()
    escribir('300')
    forma('Efectivo')
    expect(ventana().getByText('Abre la caja en el punto de venta para recibir efectivo.')).toBeVisible()
    await mandar()
    expect(escrituras).toEqual([])
    forma('Transferencia Bancaria')
    await mandar()
    expect(escrituras).toHaveLength(1)
  })
  it('nunca ha usado caja: no se pregunta y se anota sin ella', async () => {
    cajas = { open: [], usesCash: false }
    await abrir()
    escribir('300')
    forma('Efectivo')
    expect(ventana().queryByText(/caja/i)).toBeNull()
    await mandar()
    expect(escrituras[0].cuerpo).toEqual({ moneyKey: expect.any(String), amount: 300, method: 'CASH', expectedRemaining: 700 })
  })
  it('por transferencia o tarjeta no sale, ni va', async () => {
    await abrir()
    escribir('300')
    expect(ventana().getByText(/El efectivo entra/)).not.toBeVisible()
    forma('Tarjeta de Débito')
    expect(ventana().getByText(/El efectivo entra/)).not.toBeVisible()
    await mandar()
    expect(escrituras[0].cuerpo).not.toHaveProperty('cashRegister')
  })
})

describe('Anotar abono · con tarjeta', () => {
  const PREGUNTA = '¿La cobraste con tu terminal de Avoqado? Un abono así todavía no se puede ligar.'
  it('avisa y deja «Cobrar con la terminal» a la mano', async () => {
    await abrir()
    expect(ventana().queryByText(new RegExp('tu terminal de Avoqado'))).toBeNull()
    forma('Tarjeta de Crédito')
    expect(ventana().getByText(`${PREGUNTA} Si va a pagar todo, usa «Cobrar con la terminal».`)).toBeInTheDocument()
    fireEvent.click(boton('Cobrar con la terminal'))
    await pasan(50)
    expect(screen.queryByRole('textbox', { name: '¿Cuánto recibiste?' })).toBeNull()
    expect(escrituras).toEqual([])
  })
  it('🔴 con la ficha de antes no se puede tocar: quizá ya está cobrado o esperando en otra terminal', async () => {
    await entrar(listoYDebe)
    hayLecturas = false
    tocarAbono()
    forma('Tarjeta de Crédito')
    await pasan(10_000)
    expect(boton('Cobrar con la terminal')).toBeDisabled()
    hayLecturas = true
    fireEvent.click(boton('Reintentar'))
    await pasan(50)
    expect(boton('Cobrar con la terminal')).toBeEnabled()
  })
  it('si el SERVIDOR no la ofrece, no se manda a un botón que no está', async () => {
    await abrir({ ...listoYDebe, actions: ['COLLECT'] })
    forma('Tarjeta de Débito')
    expect(ventana().getByText(PREGUNTA)).toBeInTheDocument()
    expect(ventana().queryByText(/Cobrar con la terminal/)).toBeNull()
  })
  it('ya entregado y debe: dice dónde encontrarlo en la terminal', async () => {
    await abrir(entregadoQueDebe)
    forma('Tarjeta de Crédito')
    expect(ventana().getByText(`${PREGUNTA} Cóbralo en la terminal, en «Cuentas por cobrar»: sale como E-0142 · Ana.`)).toBeInTheDocument()
    expect(ventana().queryByRole('button', { name: 'Cobrar con la terminal' })).toBeNull()
  })
})

describe('Anotar abono · parte de lo que hay ahora', () => {
  it('🔴 al abrir relee la ficha y manda ese `expectedRemaining`, no el que se veía', async () => {
    await entrar(listoYDebe)
    recibir(200) // alguien más, mientras la ficha estaba abierta
    tocarAbono()
    escribir('100')
    forma('Transferencia Bancaria')
    expect(boton('Anotar abono')).toBeDisabled() // todavía no llega
    await pasan(50)
    expect(lecturas).toContain('w1')
    expect(boton('Falta $500.00')).toBeInTheDocument()
    expect(importe()).toHaveValue('100')
    await mandar()
    expect(escrituras[0].cuerpo).toMatchObject({ amount: 100, expectedRemaining: 500 })
  })

  it('🔴 si no se pudo releer lo dice y no deja mandar; «Reintentar» lo arregla', async () => {
    await entrar(listoYDebe)
    hayLecturas = false
    tocarAbono()
    escribir('100')
    forma('Transferencia Bancaria')
    await pasan(10_000)
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(boton('Anotar abono')).toBeDisabled()
    hayLecturas = true
    fireEvent.click(boton('Reintentar'))
    await pasan(50)
    expect(boton('Anotar abono')).toBeEnabled()
    await mandar()
    expect(escrituras).toHaveLength(1)
  })

  it('sin internet lo dice al momento, y sigue sola cuando vuelve', async () => {
    await entrar(listoYDebe)
    act(() => onlineManager.setOnline(false))
    tocarAbono()
    await pasan(50)
    expect(ventana().getByText(/^No pudimos actualizar este encargo/)).toBeInTheDocument()
    expect(boton('Anotar abono')).toBeDisabled()
    act(() => onlineManager.setOnline(true))
    await pasan(50)
    expect(boton('Anotar abono')).toBeEnabled()
  })

  it('al releer ya estaba pagado: no hay qué anotar, y se dice', async () => {
    await entrar(listoYDebe)
    recibir(700)
    tocarAbono()
    await pasan(50)
    expect(arriba()).toEqual(['Este encargo cambió y esto ya no se puede hacer. Cierra y revisa cómo quedó.'])
    expect(boton('Anotar abono')).toBeDisabled()
    expect(ventana().queryByRole('button', { name: /\$0\.00/ })).toBeNull() // ni «Falta $0.00»
  })
})

describe('Anotar abono · red lenta', () => {
  it('3 segundos: el botón se apaga y dice «Anotando…», otro toque no manda otro y no se cierra', async () => {
    await abrir()
    escribir('700')
    forma('Efectivo')
    demora = 3_000
    fireEvent.click(boton('Anotar y dejar pagado'))
    await pasan(1_000)
    expect(boton('Anotando…')).toBeDisabled()
    fireEvent.click(boton('Anotando…'))
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(boton('Cancelar')).toBeDisabled()
    expect(importe().closest('[inert]')).not.toBeNull() // lo que se escribiera ahora no iría
    await pasan(1_990)
    expect(ventana().queryByText(/Es más de lo que falta/)).toBeNull()
    await pasan(100)
    cerrada()
    expect(escrituras).toHaveLength(1)
    expect(ficha.money!.received).toBe(1000)
  })
})

describe('Anotar abono · cuando dice que no', () => {
  it('🔴 cambió: la ventana sigue, con el «Falta» nuevo y lo escrito; el siguiente intento va con la cifra nueva', async () => {
    await abrir()
    escribir('600')
    forma('Transferencia Bancaria')
    recibir(200)
    await mandar()
    expect(arriba()).toContain('Este encargo cambió mientras lo tenías abierto. Ahora falta $500.00.')
    expect(importe()).toHaveValue('600')
    expect(ventana().getByRole('radio', { name: 'Transferencia Bancaria' })).toBeChecked()
    expect(enElImporte()).toHaveTextContent('Es más de lo que falta. Anota $500.00 o menos.')
    fireEvent.click(boton('Falta $500.00'))
    await mandar('Anotar y dejar pagado')
    expect(escrituras.map(e => e.cuerpo.expectedRemaining)).toEqual([700, 500])
    expect(ficha.money!.remaining).toBe(0)
  })

  it('el importe: junto al campo, con el texto del SERVIDOR y un toque para poner el que sí cabe', async () => {
    await abrir()
    guion = [{ status: 400, code: 'WORK_ORDER_AMOUNT', message: 'Con eso faltaría $0.01. Anota $700.00.', details: { suggested: 700 } }]
    escribir('699.99')
    forma('Transferencia Bancaria')
    await mandar()
    expect(enElImporte()).toHaveTextContent('Con eso faltaría $0.01. Anota $700.00.')
    expect(arriba()).toHaveLength(1) // sólo junto al campo
    expect(importe()).toHaveFocus()
    fireEvent.click(boton('Poner $700.00'))
    expect(importe()).toHaveValue('700')
    expect(importe()).not.toHaveAttribute('aria-invalid') // ya no es el importe del que se quejó
    await mandar('Anotar y dejar pagado')
    expect(ficha.money!.remaining).toBe(0)
  })

  it('🔴 la caja se cerró: junto a la caja, se releen y la que queda abierta la tiene que escoger la persona', async () => {
    cajas = { open: [CAJA, BARRA], usesCash: true }
    await abrir()
    escribir('300')
    forma('Efectivo')
    fireEvent.click(ventana().getByRole('radio', { name: /Barra/ }))
    cajas = { open: [CAJA], usesCash: true }
    await mandar()
    const caja = within(document.getElementById('work-order-register')!)
    expect(caja.getByRole('alert')).toHaveTextContent('Esa caja ya se cerró. Escoge otra.')
    expect(arriba()).toHaveLength(1)
    expect(caja.getByRole('radio', { name: /Caja principal/ })).not.toBeChecked()
    expect(importe()).toHaveValue('300')
    await mandar()
    expect(escrituras).toHaveLength(1)
    fireEvent.click(caja.getByRole('radio', { name: /Caja principal/ }))
    expect(caja.queryByRole('alert')).toBeNull() // de ésta no se ha quejado nadie
    await mandar()
    expect(escrituras.map(e => e.cuerpo.cashRegister)).toEqual(['caja-2', 'PRINCIPAL'])
    cerrada()
  })

  it('🔴 dice que esa caja no, aunque al releer todavía venga abierta: el motivo no se calla', async () => {
    await abrir()
    guion = [{ status: 400, code: 'WORK_ORDER_REGISTER', message: 'Esa caja ya se cerró. Escoge otra.' }]
    escribir('300')
    forma('Efectivo')
    await mandar()
    expect(ventana().getByRole('group', { name: '¿A qué caja entra el efectivo?' })).toHaveAccessibleDescription(
      'Esa caja ya se cerró. Escoge otra.',
    )
  })

  it('espera en la terminal: arriba, con «Quitar»; no se puede anotar hasta quitarlo', async () => {
    await abrir()
    escribir('300')
    forma('Transferencia Bancaria')
    ficha = {
      ...ficha,
      version: 8,
      actions: ['TERMINAL_REMOVE'],
      money: { ...ficha.money!, atTerminal: { since: '2027-01-10T23:12:00.000Z' } },
    }
    await mandar()
    expect(arriba()).toEqual([`${ESTA_EN_LA_TERMINAL}Quitar`])
    expect(boton('Anotar abono')).toBeDisabled()
    fireEvent.click(boton('Quitar'))
    await pasan(50)
    expect(screen.queryByRole('textbox', { name: '¿Cuánto recibiste?' })).toBeNull()
  })

  it('ya esperaba en la terminal al abrirla: lo dice sin haber mandado nada', async () => {
    await entrar(listoYDebe)
    ficha = {
      ...ficha,
      version: 8,
      actions: ['TERMINAL_REMOVE'],
      money: { ...ficha.money!, atTerminal: { since: '2027-01-10T23:12:00.000Z' } },
    }
    tocarAbono()
    await pasan(50)
    expect(arriba()).toEqual([`${ESTA_EN_LA_TERMINAL}Quitar`])
    expect(escrituras).toEqual([])
  })

  it('cualquier otro «no»: arriba, con el texto del SERVIDOR y lo escrito intacto', async () => {
    await abrir()
    guion = [{ status: 403, code: 'FORBIDDEN', message: 'No tienes permiso para anotar abonos.' }]
    escribir('300')
    forma('Transferencia Bancaria')
    await mandar()
    expect(arriba()).toEqual(['No tienes permiso para anotar abonos.'])
    expect(ventana().queryByText('$300.00 · Transferencia Bancaria')).toBeNull() // el resumen es para cuando no se puede cambiar
    expect(importe()).toHaveValue('300')
    expect(boton('Anotar abono')).toBeEnabled()
  })

  it('🔴 si además ya no se puede, se queda el motivo del SERVIDOR y no uno general', async () => {
    await abrir()
    guion = [{ status: 409, code: 'WORK_ORDER_CHANGE_PENDING', message: 'Falta que apruebe el cambio.' }]
    ficha = { ...ficha, actions: [] }
    escribir('300')
    forma('Transferencia Bancaria')
    await mandar()
    expect(arriba()).toEqual(['Falta que apruebe el cambio.'])
    expect(boton('Anotar abono')).toBeDisabled()
  })

  it('esa llave ya era de otro abono: se cierra y dice que el anterior sí se anotó', async () => {
    await abrir()
    guion = [{ status: 409, ...REPETIDA }]
    escribir('300')
    forma('Transferencia Bancaria')
    await mandar()
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'El abono anterior sí se anotó.', description: 'E-0142 · Ana' })
  })
})

describe('Anotar abono · la respuesta se pierde', () => {
  it('🔴 el guardado seguro averigua que sí quedó: un abono, y la persona no hace nada', async () => {
    await abrir()
    guion = ['pierde']
    escribir('300')
    forma('Efectivo')
    await mandar('Anotar abono', YA_AVERIGUO)
    cerrada()
    expect(ficha.money!.received).toBe(600)
    expect(toast).toHaveBeenCalledWith({ title: 'Se anotó el abono de $300.00 en E-0142' })
  })

  it('🔴 nadie sabe: lo dice, congela lo escrito, y otra vez manda exactamente lo mismo; queda uno', async () => {
    await abrir()
    await dejarEnDuda('pierde')
    expect(arriba()).toEqual([DUDA])
    expect(ventana().getByText('$300.00 · Efectivo · Caja principal')).toBeInTheDocument()
    expect(ventana().queryByRole('textbox')).toBeNull()
    expect(ventana().queryByRole('radio')).toBeNull()
    expect(boton('Cerrar')).toBeEnabled() // no «Cancelar»: el abono pudo quedar
    expect(ventana().queryByRole('button', { name: 'Cancelar' })).toBeNull()
    await mandar('Intentar otra vez')
    cerrada()
    expect(escrituras).toHaveLength(2)
    expect(escrituras[1]).toEqual(escrituras[0])
    expect(ficha.money!.received).toBe(600)
  })

  it('🔴 en duda y sin poder releer, de todos modos se puede intentar otra vez', async () => {
    await abrir()
    hayLecturas = false
    await dejarEnDuda('no-llega')
    await pasan(10_000)
    expect(arriba()).toEqual([DUDA])
    await mandar('Intentar otra vez')
    cerrada()
    expect(ficha.money!.received).toBe(600)
  })

  it('en duda, y el segundo intento dice que cambió: el primero no entró; se descongela con lo escrito', async () => {
    cajas = { open: [CAJA, BARRA], usesCash: true }
    await abrir()
    averigua = false
    guion = ['no-llega']
    escribir('300')
    forma('Efectivo')
    fireEvent.click(ventana().getByRole('radio', { name: /Barra/ }))
    await mandar('Anotar abono', YA_AVERIGUO)
    recibir(200)
    await mandar('Intentar otra vez')
    expect(arriba()).toEqual(['Este encargo cambió mientras lo tenías abierto. Ahora falta $500.00.'])
    expect(importe()).toHaveValue('300')
    expect(ventana().getByRole('radio', { name: /Barra/ })).toBeChecked()
    await mandar()
    expect(escrituras[2].cuerpo).toMatchObject({ amount: 300, cashRegister: 'caja-2', expectedRemaining: 500 })
  })

  it('🔴 entró otra persona en este navegador: se dice y no se ofrece repetir', async () => {
    await abrir()
    averigua = false
    guion = ['pierde']
    escribir('300')
    forma('Efectivo')
    fireEvent.click(boton('Anotar abono'))
    await pasan(5)
    sesion = 'sesion-b'
    await pasan(YA_AVERIGUO)
    expect(arriba()).toHaveLength(1)
    expect(arriba()[0]).not.toBe(DUDA)
    expect(ventana().queryByRole('button', { name: 'Intentar otra vez' })).toBeNull()
    expect(boton('Anotar abono')).toBeDisabled()
    expect(ventana().queryByRole('textbox')).toBeNull()
    expect(boton('Cerrar')).toBeEnabled()
  })
})

describe('Anotar abono · se cerró en duda y se vuelve a abrir', () => {
  const reabrir = async () => {
    fireEvent.click(boton('Cerrar'))
    await pasan(50)
    tocarAbono()
    await pasan(50)
  }

  it('🔴 sí había quedado: enseña el abono de hace un momento, con hora y quién', async () => {
    await abrir()
    await dejarEnDuda('pierde')
    await reabrir()
    expect(ventana().getByText('Se anotó un abono de $300.00 a las 5:12 p.m. · Ana.')).toBeInTheDocument()
    expect(ventana().queryByText(/no aparece/)).toBeNull()
    expect(boton('Falta $400.00')).toBeInTheDocument()
  })

  it('no quedó: dice que no aparece', async () => {
    await abrir()
    await dejarEnDuda('no-llega')
    await reabrir()
    expect(ventana().getByText('El abono que intentaste a las 5:12 p.m. no aparece.')).toBeInTheDocument()
  })

  it('🔴 mientras relee, o si no pudo, no afirma ninguna de las dos', async () => {
    await abrir()
    await dejarEnDuda('pierde')
    hayLecturas = false
    await reabrir()
    await pasan(10_000)
    expect(ventana().queryByText(/no aparece|^Se anotó/)).toBeNull()
    expect(ventana().getByText(/^No pudimos actualizar este encargo/)).toBeInTheDocument()
  })

  it('🔴 no confunde uno de antes con el que quedó en duda, aunque el reloj de este aparato esté atrasado', async () => {
    await abrir()
    recibir(100, { by: 'María' }) // a las 5:12, según el SERVIDOR
    tocarOtraVez()
    vi.setSystemTime(new Date('2027-01-10T22:50:00Z')) // este aparato cree que son las 4:50
    await pasan(50)
    await dejarEnDuda('no-llega')
    await reabrir()
    expect(ventana().getByText('El abono que intentaste a las 4:50 p.m. no aparece.')).toBeInTheDocument()
  })

  it('🔴 ni niega el que sí quedó si el reloj de este aparato va adelantado', async () => {
    await abrir()
    averigua = false
    guion = ['pierde']
    escribir('300')
    forma('Efectivo')
    vi.setSystemTime(new Date('2027-01-10T23:40:00Z'))
    fireEvent.click(boton('Anotar abono'))
    vi.setSystemTime(new Date('2027-01-10T23:12:00Z'))
    await pasan(YA_AVERIGUO)
    ficha.money!.movements[0].at = '2027-01-10T23:12:00.000Z'
    await reabrir()
    expect(ventana().getByText('Se anotó un abono de $300.00 a las 5:12 p.m. · Ana.')).toBeInTheDocument()
  })

  it('entró el mío y luego otro de alguien más: salen los dos', async () => {
    await abrir()
    await dejarEnDuda('pierde')
    recibir(50, { by: null })
    await reabrir()
    expect(ventana().getByText('Se anotó un abono de $300.00 a las 5:12 p.m. · Ana.')).toBeInTheDocument()
    expect(ventana().getByText('Se anotó un abono de $50.00 a las 5:12 p.m.')).toBeInTheDocument()
  })

  it.each<[string, number, Partial<MovimientoVista>]>([
    ['por otro importe', 500, { method: 'CASH' }],
    ['del mismo importe, por transferencia', 300, { method: 'BANK_TRANSFER' }],
  ])('🔴 el mío no entró y otra persona anotó uno %s: lo enseña, y dice que el mío no aparece', async (_, cuanto, mas) => {
    await abrir()
    await dejarEnDuda('no-llega')
    recibir(cuanto, { by: 'Luis', ...mas })
    await reabrir()
    expect(ventana().getByText(`Se anotó un abono de $${cuanto}.00 a las 5:12 p.m. · Luis.`)).toBeInTheDocument()
    expect(ventana().getByText('El tuyo de $300.00 a las 5:12 p.m. no aparece.')).toBeInTheDocument()
  })

  it('el recuerdo sigue al cerrar y se borra cuando queda uno', async () => {
    await abrir()
    await dejarEnDuda('no-llega')
    await reabrir()
    fireEvent.click(boton('Cancelar'))
    tocarAbono()
    await pasan(50)
    expect(ventana().getByText(/no aparece/)).toBeInTheDocument()
    escribir('300')
    forma('Efectivo')
    await mandar()
    cerrada()
    tocarAbono()
    await pasan(50)
    expect(ventana().queryByText(/no aparece|^Se anotó/)).toBeNull()
  })

  /** Cierra y vuelve a abrir: la ventana parte de una lectura nueva. */
  function tocarOtraVez() {
    fireEvent.click(boton('Cancelar'))
    tocarAbono()
  }
})

describe('al volver a la pestaña que ya estaba abierta', () => {
  const dinero = () => screen.getByRole('region', { name: 'Dinero' })

  it('🔴 mientras tanto se cobró en la caja: dice «Pagado completo» y ya no ofrece cobrarlo', async () => {
    await entrar(listoYDebe)
    expect(dinero()).toHaveTextContent('Falta$700.00')
    recibir(700)
    await volver()
    expect(dinero()).toHaveTextContent('Pagado completo')
    expect(screen.queryByRole('button', { name: 'Anotar abono' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Entregar' })).toBeEnabled()
  })

  it('🔴 con un abono a medio escribir: no se borra ni se manda nada, y avisa que ahora falta otra cosa', async () => {
    cajas = { open: [CAJA, BARRA], usesCash: true }
    await abrir()
    escribir('300')
    forma('Efectivo')
    fireEvent.click(ventana().getByRole('radio', { name: /Barra/ }))
    lecturas = []
    expect(ventana().queryByText('Ahora falta $400.00.')).toBeNull()
    recibir(300) // quizá es el mismo que va a anotar: sin el aviso, quedaría dos veces
    await volver()
    expect(lecturas).toContain('w1')
    expect(escrituras).toEqual([])
    expect(importe()).toHaveValue('300')
    expect(ventana().getByRole('radio', { name: 'Efectivo' })).toBeChecked()
    expect(ventana().getByRole('radio', { name: /Barra/ })).toBeChecked()
    expect(ventana().getByText('Ahora falta $400.00.')).toBeInTheDocument()
    await mandar()
    expect(escrituras.map(e => e.cuerpo)).toEqual([
      expect.objectContaining({ amount: 300, cashRegister: 'caja-2', expectedRemaining: 400 }),
    ])
    cerrada()
  })

  it('🔴 no cambia la llave: lo que se vuelve a mandar sigue siendo el mismo abono', async () => {
    await abrir()
    guion = [{ status: 403, code: 'FORBIDDEN', message: 'No tienes permiso.' }]
    escribir('300')
    forma('Efectivo')
    await mandar()
    await volver()
    expect(escrituras).toHaveLength(1)
    await mandar()
    expect(escrituras[1]).toEqual(escrituras[0])
  })

  it('🔴 en duda, aunque al releer ya aparezca: sigue preguntando y manda exactamente lo mismo; queda uno', async () => {
    await abrir()
    await dejarEnDuda('pierde')
    lecturas = []
    await volver()
    expect(lecturas).toContain('w1')
    expect(escrituras).toHaveLength(1)
    expect(arriba()).toEqual([DUDA])
    expect(ventana().getByText('$300.00 · Efectivo · Caja principal')).toBeInTheDocument()
    expect(ventana().queryByText(/Ahora falta/)).toBeNull()
    expect(boton('Intentar otra vez')).toBeEnabled()
    await mandar('Intentar otra vez')
    cerrada()
    expect(escrituras[1]).toEqual(escrituras[0])
    expect(ficha.money!.received).toBe(600)
  })

  it('🔴 con el abono en camino, y al releer ya viene: no sale otro ni dice que cambió, que es el suyo', async () => {
    await abrir()
    escribir('300')
    forma('Efectivo')
    demora = 3_000
    await mandar('Anotar abono', 100)
    demora = 10
    await volver()
    expect(ventana().getByText('Falta $400.00')).toBeInTheDocument()
    expect(ventana().queryByText(/Ahora falta/)).toBeNull()
    expect(boton('Anotando…')).toBeDisabled()
    await pasan(3_000)
    cerrada()
    expect(escrituras).toHaveLength(1)
  })

  it('si no se pudo releer, lo escrito sigue y no deja mandar contra lo de antes; «Reintentar» lo arregla', async () => {
    await abrir()
    escribir('300')
    forma('Transferencia Bancaria')
    hayLecturas = false
    await volver(5_000)
    expect(importe()).toHaveValue('300')
    expect(boton('Anotar abono')).toBeDisabled()
    hayLecturas = true
    fireEvent.click(boton('Reintentar'))
    await pasan(50)
    await mandar()
    cerrada()
    expect(escrituras).toHaveLength(1)
  })
})

describe('Recibido antes de usar Avoqado', () => {
  const campo = () => ventana().getByRole<HTMLInputElement>('textbox', { name: '¿Cuánto habías recibido?' })
  const poner = (value: string) => fireEvent.change(campo(), { target: { value } })
  const enElCampo = () => document.getElementById(campo().getAttribute('aria-describedby') ?? '')
  const corregir = async (de: FichaVista = porAprobar) => {
    await entrar(de)
    fireEvent.click(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' }))
    await pasan(50)
  }

  it('viene con lo que hay; sale la cantidad y la versión, y la ficha enseña la nueva', async () => {
    await corregir()
    expect(campo()).toHaveValue('200')
    expect(boton('Guardar')).toBeDisabled() // no hay nada que guardar
    poner('300')
    await mandar('Guardar')
    expect(escrituras).toEqual([{ ruta: 'w1/received-before', cuerpo: { expectedVersion: 7, amount: 300 } }])
    cerrada()
    expect(screen.getByText('Recibido antes de usar Avoqado').closest('div')).toHaveTextContent('$300.00')
    expect(toast).toHaveBeenCalledExactlyOnceWith({ title: 'Se cambió lo recibido antes de usar Avoqado en E-0142' })
  })

  it('sin nada recibido se captura desde «⋯»; al quedar tiene su renglón y ya no está ahí', async () => {
    const menu = () => fireEvent.keyDown(screen.getByRole('button', { name: 'Más acciones' }), { key: 'Enter' })
    const enElMenu = () => screen.queryByRole('menuitem', { name: 'Recibido antes de usar Avoqado' })
    await entrar(sinCuenta)
    expect(screen.queryByText('Recibido antes de usar Avoqado')).toBeNull()
    menu()
    fireEvent.click(enElMenu()!)
    await pasan(50)
    expect(campo()).toHaveValue('') // un «0» habría que borrarlo antes de escribir
    expect(ventana().queryByText(/Ahora dice/)).toBeNull()
    poner('200')
    await mandar('Guardar')
    cerrada()
    expect(escrituras).toEqual([{ ruta: 'w1/received-before', cuerpo: { expectedVersion: 7, amount: 200 } }])
    expect(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' })).toBeInTheDocument()
    menu()
    expect(screen.getByRole('menuitem', { name: 'Cancelar encargo' })).toBeInTheDocument()
    expect(enElMenu()).toBeNull()
  })

  it('🔴 mientras guarda no se cierra ni se le puede escribir', async () => {
    await corregir()
    poner('300')
    demora = 3_000
    await mandar('Guardar', 1_000)
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(boton('Guardando…')).toBeDisabled()
    expect(campo().closest('[inert]')).not.toBeNull()
    await pasan(2_100)
    cerrada()
    expect(escrituras).toHaveLength(1)
  })

  it('🔴 mientras no toque el campo, sigue lo recién leído; lo que ella escribió ya no se mueve', async () => {
    await entrar(porAprobar)
    ficha = { ...ficha, version: 8, receivedBefore: 250 } // alguien más, mientras la ficha estaba abierta
    fireEvent.click(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' }))
    expect(campo()).toHaveValue('200')
    await pasan(50)
    expect(campo()).toHaveValue('250')
    expect(boton('Guardar')).toBeDisabled() // no quiso cambiar nada
    fireEvent.click(boton('Cancelar'))
    ficha = { ...ficha, version: 9, receivedBefore: 400 }
    fireEvent.click(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' }))
    poner('')
    await pasan(50)
    expect(campo()).toHaveValue('')
    expect(ventana().getByText('Ahora dice $400.00.')).toBeInTheDocument()
  })

  it('$0 lo quita, y lo dice antes', async () => {
    await corregir()
    expect(ventana().queryByText(/se quita/)).toBeNull()
    poner('0')
    expect(ventana().getByText('Con $0 se quita de este encargo.')).toBeInTheDocument()
    await mandar('Guardar')
    expect(escrituras[0].cuerpo.amount).toBe(0)
    expect(screen.queryByText('Recibido antes de usar Avoqado')).toBeNull()
  })

  it('vacío no es $0: se pide', async () => {
    await corregir()
    poner('')
    await mandar('Guardar')
    expect(enElCampo()).toHaveTextContent('Escribe cuánto habías recibido. Si no fue nada, pon 0.')
    expect(escrituras).toEqual([])
  })

  it('más que lo acordado: junto al campo, y no sale', async () => {
    await corregir()
    poner('1000.01')
    expect(enElCampo()).toHaveTextContent('Es más que el total del encargo. Anota $1,000.00 o menos.')
    await mandar('Guardar')
    expect(escrituras).toEqual([])
  })

  it('si lo dice el SERVIDOR, también junto al campo y con su texto', async () => {
    await corregir()
    guion = [{ status: 400, code: 'WORK_ORDER_AMOUNT', message: 'Lo acordado son $900.00.', details: { suggested: 900 } }]
    poner('950')
    await mandar('Guardar')
    expect(enElCampo()).toHaveTextContent('Lo acordado son $900.00.')
    expect(arriba()).toHaveLength(1)
    fireEvent.click(boton('Poner $900.00'))
    expect(campo()).toHaveValue('900')
  })

  it('cambió mientras tanto: sigue abierta con lo escrito, dice cuánto hay ahora y va con la versión nueva', async () => {
    await corregir()
    poner('300')
    ficha = { ...ficha, version: 8, receivedBefore: 250 }
    await mandar('Guardar')
    expect(arriba()).toEqual(['Este encargo cambió mientras lo tenías abierto.'])
    expect(campo()).toHaveValue('300')
    expect(ventana().getByText('Ahora dice $250.00.')).toBeInTheDocument()
    await mandar('Guardar')
    expect(escrituras.map(e => e.cuerpo.expectedVersion)).toEqual([7, 8])
    cerrada()
  })

  it('cambió a $0 mientras tanto: también dice cuánto hay ahora', async () => {
    await corregir()
    poner('300')
    ficha = { ...ficha, version: 8, receivedBefore: undefined }
    await mandar('Guardar')
    expect(ventana().getByText('Ahora dice $0.00.')).toBeInTheDocument()
  })

  it('🔴 la respuesta se pierde y nadie sabe, pero la ficha ya lo trae: quedó, sin repetir', async () => {
    await corregir()
    averigua = false
    guion = ['pierde', 'no-llega'] // el segundo es el que el panel repite solo, un segundo después
    poner('300')
    await mandar('Guardar', YA_AVERIGUO)
    cerrada()
    expect(ficha).toMatchObject({ version: 8, receivedBefore: 300 })
    expect(escrituras).toHaveLength(2)
  })

  it('no llegó: dice que no se sabe, congela, y otra vez manda lo mismo', async () => {
    await corregir()
    averigua = false
    guion = ['no-llega', 'no-llega']
    poner('300')
    await mandar('Guardar', YA_AVERIGUO)
    expect(arriba()).toEqual(['No sabemos si quedó. Intenta otra vez: no se hace dos veces.'])
    expect(campo()).toBeDisabled()
    await mandar('Intentar otra vez')
    cerrada()
    expect(escrituras.map(e => e.cuerpo)).toEqual(Array(3).fill({ expectedVersion: 7, amount: 300 }))
  })

  it('🔴 un «no» que no es del importe también se dice, arriba', async () => {
    await corregir()
    guion = [{ status: 403, code: 'FORBIDDEN', message: 'No tienes permiso para cambiarlo.' }]
    poner('300')
    await mandar('Guardar')
    expect(arriba()).toEqual(['No tienes permiso para cambiarlo.'])
    expect(campo()).toHaveValue('300')
  })

  it('al releer ya no se puede cambiar: lo dice y no deja mandar', async () => {
    await entrar(porAprobar)
    ficha = { ...ficha, version: 8, actions: ['CANCEL'] }
    fireEvent.click(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' }))
    await pasan(50)
    poner('300')
    expect(arriba()).toEqual(['Este encargo cambió y esto ya no se puede hacer. Cierra y revisa cómo quedó.'])
    expect(boton('Guardar')).toBeDisabled()
  })
})

// Con los avisos generales del panel puestos, como en la página: en un teléfono tapan lo que dice la ventana. Va al final porque ya no se quitan.
describe('el aviso general y la ventana no dicen dos cosas', () => {
  beforeAll(() => avisarDeGuardados())
  beforeEach(() => aLaVista.clear())
  afterEach(() => [...aLaVista].forEach(a => a.onOpenChange?.(false))) // si no, el siguiente diría «2 cambios»
  const rojos = () => [...aLaVista].filter(a => a.variant === 'destructive').map(a => a.title)
  const NO_SABEMOS = expect.stringMatching(/^No sabemos si tu cambio se guardó/)
  const cerrar = async () => {
    fireEvent.click(boton('Cerrar'))
    await pasan(50)
  }
  const abrirAbono = async () => {
    tocarAbono()
    await pasan(50)
  }
  const tocarAntes = () => fireEvent.click(screen.getByRole('button', { name: 'Corregir lo recibido antes de usar Avoqado' }))
  /** Lo recibido antes, con la respuesta perdida también en la repetición que hace el panel. */
  const corregirEnDuda = async (...pasos: Paso[]) => {
    tocarAntes()
    await pasan(50)
    averigua = false
    guion = pasos
    fireEvent.change(ventana().getByRole('textbox', { name: '¿Cuánto habías recibido?' }), { target: { value: '300' } })
    await mandar('Guardar', YA_AVERIGUO)
  }

  it.each([
    ['pierde', /^Se anotó un abono de \$300\.00/],
    ['no-llega', /no aparece\.$/],
  ] as const)('🔴 (%s) cerrada sigue en rojo; al volver a abrir, cuando la ventana ya lo dice, se quita', async (paso, dice) => {
    await abrir()
    await dejarEnDuda(paso)
    expect(rojos()).toEqual([NO_SABEMOS])
    await cerrar()
    expect(rojos()).toEqual([NO_SABEMOS])
    hayLecturas = false
    await abrirAbono()
    await pasan(10_000)
    expect(ventana().queryByText(dice)).toBeNull()
    expect(rojos()).toEqual([NO_SABEMOS]) // todavía nadie se lo ha dicho
    hayLecturas = true
    fireEvent.click(boton('Reintentar'))
    await pasan(50)
    expect(ventana().getByText(dice)).toBeInTheDocument()
    expect(rojos()).toEqual([])
  })

  it('🔴 el segundo intento dice que cambió: eso ya contesta la duda', async () => {
    await abrir()
    await dejarEnDuda('no-llega')
    recibir(200)
    await mandar('Intentar otra vez')
    expect(arriba()).toEqual([expect.stringMatching(/^Este encargo cambió/)])
    expect(rojos()).toEqual([])
  })

  it('el segundo intento contesta 403: del primero sigue sin saberse, y el aviso se queda', async () => {
    await abrir()
    await dejarEnDuda('no-llega')
    guion = [{ status: 403, code: 'FORBIDDEN', message: 'No tienes permiso para anotar abonos.' }]
    await mandar('Intentar otra vez')
    expect(arriba()).toEqual([DUDA])
    expect(rojos()).toEqual([NO_SABEMOS])
  })

  it('🔴 otro guardado en duda del mismo encargo se queda', async () => {
    const money = { ...listoYDebe.money, receivedBefore: 200, remaining: 500 }
    await entrar({ ...listoYDebe, receivedBefore: 200, money, actions: [...listoYDebe.actions!, 'RECEIVED_BEFORE'] })
    await corregirEnDuda('no-llega', 'no-llega')
    await cerrar()
    await abrirAbono()
    await dejarEnDuda('no-llega')
    expect(rojos()).toEqual([expect.stringMatching(/^No sabemos si 2 cambios se guardaron/)])
    await cerrar()
    await abrirAbono()
    expect(ventana().getByText(/no aparece\.$/)).toBeInTheDocument()
    expect(rojos()).toEqual([NO_SABEMOS])
  })

  it('🔴 por versión: la ventana reconoce lo suyo al releer, se cierra y no queda nada en rojo', async () => {
    await entrar(porAprobar)
    await corregirEnDuda('pierde', 'no-llega')
    cerrada()
    expect(ficha.receivedBefore).toBe(300)
    expect(rojos()).toEqual([])
  })

  it('🔴 por versión, y lo reconoce hasta el segundo intento: tampoco', async () => {
    await entrar(porAprobar)
    tocarAntes()
    await pasan(50)
    averigua = false
    guion = ['pierde', 'no-llega']
    fireEvent.change(ventana().getByRole('textbox', { name: '¿Cuánto habías recibido?' }), { target: { value: '300' } })
    fireEvent.click(boton('Guardar'))
    hayLecturas = false
    await pasan(15_000)
    expect(rojos()).toEqual([NO_SABEMOS])
    hayLecturas = true
    await mandar('Intentar otra vez')
    cerrada()
    expect(rojos()).toEqual([])
  })

  it('🔴 por versión, y otra persona lo cambió: la ventana dice que cambió', async () => {
    await entrar(porAprobar)
    await corregirEnDuda('no-llega', 'no-llega')
    expect(rojos()).toEqual([NO_SABEMOS])
    ficha = { ...ficha, version: 8, receivedBefore: 250 }
    await mandar('Intentar otra vez')
    expect(arriba()).toEqual(['Este encargo cambió mientras lo tenías abierto.'])
    expect(rojos()).toEqual([])
  })
})
