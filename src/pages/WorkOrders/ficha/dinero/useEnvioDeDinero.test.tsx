// El envío de una ventana de dinero, con `api.ts`, el guardado seguro, el servicio y TanStack de verdad: sólo se finge la red, con un SERVIDOR chico que
// cumple el contrato. Lo que se cuenta es cuántas veces se anotó, qué salió y qué le queda a la persona en la ventana.
import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import workOrders from '@/locales/es/workOrders.json'
import type { FichaVista } from '@/types/workOrder'

const red = vi.hoisted(() => ({ atiende: null as unknown as (config: InternalAxiosRequestConfig) => Promise<unknown> }))
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  return { ...real, default: Object.assign(real.default, { getAdapter: () => (c: InternalAxiosRequestConfig) => red.atiende(c) }) }
})
const toast = vi.hoisted(() => vi.fn((_: { title: string; onOpenChange?: (abierto: boolean) => void }) => ({ dismiss: () => undefined })))
vi.mock('@/hooks/use-toast', () => ({ toast, useToast: () => ({ toast }) }))
const sin = vi.hoisted(() => [] as string[])
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !sin.includes(p), isLoading: false }) }))

import { useWorkOrderDetail, workOrderKeys } from '@/hooks/use-work-orders'
import { addWorkOrderPayment, cancelWorkOrder, deliverWorkOrder, forgiveWorkOrder, sendToTerminal } from '@/services/workOrder.service'
import { avisarDeGuardados } from '@/lib/avisosDeGuardado'
import { fichaConDinero } from '../../__fixtures__/fichaConDinero'
import { useEnvioDeDinero } from './useEnvioDeDinero'

// ---------- El SERVIDOR chico ----------
/** Qué pasa con cada escritura, en orden; sin guion, sale bien. `pierde`: la hace y su respuesta no llega. Un objeto: eso contesta, sin hacer nada. */
type Paso = 'bien' | 'pierde' | 'no-llega' | { status: number; code?: string; required?: string; message?: string; details?: object }
let ficha: FichaVista
let guion: Paso[]
/** ¿El guardado seguro logra saber en qué quedó? */
let averigua: boolean
let hayLecturas: boolean
let sesion: string
let lecturas: number
let escrituras: { ruta: string; cuerpo: Record<string, unknown> }[]
let anotados: Map<unknown, string>
let folios: Map<string, { status: number; data: object }>

const CAMBIO = { status: 409, code: 'WORK_ORDER_CHANGED', message: 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.' }
const dinero = (mas: Partial<NonNullable<FichaVista['money']>>) => ({ ...ficha.money!, ...mas })
const sube = (mas: Partial<FichaVista>) => (ficha = { ...ficha, version: ficha.version + 1, ...mas })

/** Lo que hace una escritura que llegó. */
function hacer(ruta: string, cuerpo: Record<string, unknown>): { status: number; data: object } {
  const bien = () => ({ status: 200, data: ficha })
  const no = ({ status, ...data }: { status: number }) => ({ status, data })
  if (ruta.endsWith('/payments')) {
    const antes = anotados.get(cuerpo.moneyKey)
    if (antes) return antes === JSON.stringify(cuerpo) ? bien() : no({ status: 409, ...REPETIDA })
    if (cuerpo.expectedRemaining !== ficha.money!.remaining) return no(CAMBIO)
    anotados.set(cuerpo.moneyKey, JSON.stringify(cuerpo))
    const amount = cuerpo.amount as number
    ficha = { ...ficha, money: dinero({ received: ficha.money!.received + amount, remaining: ficha.money!.remaining - amount }) }
    return bien()
  }
  if (cuerpo.expectedVersion !== ficha.version) return no(CAMBIO)
  if (ruta.endsWith('/deliver')) sube({ status: 'DELIVERED', money: dinero({ dueOn: cuerpo.dueOn as string }) })
  if (ruta.endsWith('/terminal')) sube({ money: dinero({ atTerminal: { since: '2027-01-10T17:12:00.000Z' } }) })
  if (ruta.endsWith('/forgive')) sube({ money: dinero({ forgiven: cuerpo.amount as number, remaining: 0 }) })
  if (ruta.endsWith('/cancel')) sube({ status: 'CANCELLED', money: dinero({ remaining: 0 }) })
  return bien()
}
const REPETIDA = { code: 'IDEMPOTENCY_KEY_REUSED', message: 'Esta llave ya se usó con otros datos.' }

function atiende(config: InternalAxiosRequestConfig) {
  const ruta = new URL(config.url!, 'http://x').pathname
  const folio = AxiosHeaders.from(config.headers).get('Idempotency-Key') as string
  const corte = () => new Promise((_, mal) => setTimeout(() => mal(new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)), 10))
  const responder = (status: number, data: object, estado?: string) =>
    new Promise((ok, mal) => {
      const headers = { 'content-type': 'application/json', 'x-envio-unico': sesion, ...(estado && { 'x-envio-estado': estado }) }
      const response = { status, statusText: '', headers, config, data: JSON.stringify(data), request: {} }
      const vale = config.validateStatus ? config.validateStatus(status) : true
      setTimeout(
        () => (vale ? ok(response) : mal(new AxiosError(`status ${status}`, 'ERR_BAD_REQUEST', config, {}, response as never))),
        10,
      )
    })
  if (config.method === 'get') {
    lecturas++
    return hayLecturas ? responder(200, ficha) : corte()
  }
  if (ruta.endsWith('/envios/cerrar')) {
    if (!averigua) return responder(409, { message: 'x' }, 'sin-saber')
    const hecho = folios.get(folio)
    return hecho ? responder(hecho.status, hecho.data, 'hecho') : responder(409, { message: 'x' }, 'cerrado')
  }
  const paso = guion.shift() ?? 'bien'
  const cuerpo = JSON.parse(config.data as string)
  escrituras.push({ ruta, cuerpo })
  if (paso === 'no-llega') return corte()
  const hecho = typeof paso === 'object' ? { status: paso.status, data: { ...paso, status: undefined } } : hacer(ruta, cuerpo)
  folios.set(folio, hecho)
  return paso === 'pierde' ? corte() : responder(hecho.status, hecho.data, 'nuevo')
}

// ---------- La ventana ----------
let qc: QueryClient
const alQuedar = vi.fn<(f: FichaVista) => void>()
const pasan = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
/** Lo que tarda el guardado seguro en averiguar, y de sobra. */
const YA_AVERIGUO = 3_000

async function abrir() {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const vista = renderHook(
    ({ abierta }) => ({
      dinero: useEnvioDeDinero({ venueId: 'v1', id: ficha.id, abierta, alQuedar }),
      pantalla: useWorkOrderDetail('v1', ficha.id).data,
    }),
    { wrapper, initialProps: { abierta: true } },
  )
  await pasan(50)
  expect(vista.result.current.pantalla?.version).toBe(ficha.version)
  lecturas = 0
  const ventana = () => vista.result.current.dinero
  /** `falta`: lo que la ventana enseña ahora. */
  const abonar = (amount = 300, falta = vista.result.current.pantalla!.money!.remaining) =>
    act(
      () =>
        void ventana().enviar(moneyKey =>
          addWorkOrderPayment('v1', ficha.id, { moneyKey, amount, method: 'CASH', expectedRemaining: falta }),
        ),
    )
  return { ...vista, ventana, abonar, dice: () => ventana().error?.texto }
}
type Ventana = Awaited<ReturnType<typeof abrir>>

const DUDA_DEL_ABONO = 'No sabemos si se anotó. Intenta otra vez: no se anota dos veces.'
const DUDA_DE_LO_DEMAS = 'No sabemos si quedó. Intenta otra vez: no se hace dos veces.'

beforeEach(async () => {
  await i18next.use(initReactI18next).init({ lng: 'es', resources: { es: { common, workOrders } }, defaultNS: 'common' })
  vi.useFakeTimers()
  ficha = structuredClone(fichaConDinero.sinCuenta)
  guion = []
  sin.length = 0
  averigua = true
  hayLecturas = true
  sesion = 'sesion-a'
  escrituras = []
  anotados = new Map()
  folios = new Map()
  qc = new QueryClient()
  red.atiende = atiende
})
afterEach(() => {
  qc.clear()
  vi.useRealTimers()
})

describe('abonar, regresar y corregir: con llave', () => {
  it('dos toques en el mismo instante: una petición', async () => {
    const { ventana, abonar } = await abrir()
    await act(async () => {
      void ventana().enviar(k => addWorkOrderPayment('v1', ficha.id, { moneyKey: k, amount: 300, method: 'CASH', expectedRemaining: 1000 }))
      void ventana().enviar(k => addWorkOrderPayment('v1', ficha.id, { moneyKey: k, amount: 300, method: 'CASH', expectedRemaining: 1000 }))
    })
    expect(ventana().enviando).toBe(true)
    await abonar() // y otro con la petición en camino
    await pasan(100)
    expect(escrituras).toHaveLength(1)
    expect(alQuedar.mock.calls).toEqual([[ficha]])
    expect(ventana()).toMatchObject({ enviando: false, congelado: false, error: null })
  })

  it('tras quedar bien no acepta otro toque en 500 ms; después, lo siguiente es otra operación con otra llave', async () => {
    const { abonar } = await abrir()
    await abonar()
    await pasan(20)
    expect(alQuedar).toHaveBeenCalledTimes(1)
    await pasan(400)
    await abonar()
    await pasan(200)
    expect(escrituras).toHaveLength(1)
    await abonar()
    await pasan(100)
    expect(escrituras).toHaveLength(2)
    expect(escrituras[1].cuerpo.moneyKey).not.toBe(escrituras[0].cuerpo.moneyKey)
    expect(alQuedar).toHaveBeenCalledTimes(2)
  })

  it('un «no» claro se puede corregir y mandar al momento', async () => {
    guion = [{ status: 400, code: 'WORK_ORDER_AMOUNT', message: 'Falta $1,000. Anota eso o menos.', details: { suggested: 1000 } }]
    const { ventana, abonar } = await abrir()
    await abonar(1200)
    await pasan(20)
    expect(ventana()).toMatchObject({
      enviando: false,
      congelado: false,
      error: { tipo: 'importe', texto: 'Falta $1,000. Anota eso o menos.', sugerido: 1000 },
    })
    await abonar(1000)
    expect(ventana().error).toBeNull() // mientras manda no se queda el aviso de antes
    await pasan(20)
    expect(alQuedar).toHaveBeenCalledTimes(1)
    expect(ficha.money).toMatchObject({ received: 1000, remaining: 0 })
  })

  it('🔴 se corta y el guardado seguro averigua que sí: queda una vez, sin que la persona haga nada', async () => {
    guion = ['pierde']
    const { ventana, abonar } = await abrir()
    await abonar()
    await pasan(500)
    expect(ventana()).toMatchObject({ enviando: true, error: null })
    await pasan(YA_AVERIGUO)
    expect(alQuedar).toHaveBeenCalledTimes(1)
    expect(escrituras).toHaveLength(1)
    expect(ventana()).toMatchObject({ enviando: false, congelado: false, error: null })
  })

  it('averigua que no llegó: es un «no» claro, no congela y se puede cambiar el importe', async () => {
    guion = ['no-llega']
    const { ventana, abonar, dice } = await abrir()
    await abonar()
    await pasan(YA_AVERIGUO)
    expect(ventana()).toMatchObject({ congelado: false, error: { tipo: 'otro' } })
    expect(dice()).toBe('No se guardó porque se cortó la conexión. Vuelve a intentarlo.')
    await abonar(200)
    await pasan(100)
    expect(alQuedar).toHaveBeenCalledTimes(1)
    expect(ficha.money!.received).toBe(200)
  })

  it.each<[string, Paso]>([
    ['sí había entrado', 'pierde'],
    ['no había entrado', 'no-llega'],
  ])('🔴 tampoco él sabe, y %s: se congela, y otra vez manda la MISMA llave con el MISMO cuerpo; se anota una vez', async (_, paso) => {
    guion = [paso]
    averigua = false
    const { ventana, abonar, result } = await abrir()
    await abonar()
    await pasan(YA_AVERIGUO)
    expect(ventana()).toMatchObject({ enviando: false, congelado: true, error: { tipo: 'duda', texto: DUDA_DEL_ABONO } })
    expect(alQuedar).not.toHaveBeenCalled()
    // La ficha de atrás ya se releyó: si la ventana volviera a armar el cuerpo, iría con otro `expectedRemaining`.
    expect(result.current.pantalla!.money!.remaining).toBe(paso === 'pierde' ? 700 : 1000)
    await abonar(999)
    expect(ventana()).toMatchObject({ enviando: true, congelado: true })
    await pasan(100)
    expect(escrituras).toHaveLength(2)
    expect(escrituras[1]).toEqual(escrituras[0])
    expect(anotados.size).toBe(1)
    expect(ficha.money).toMatchObject({ received: 300, remaining: 700 })
    expect(alQuedar.mock.calls).toEqual([[ficha]])
    expect(ventana()).toMatchObject({ congelado: false, error: null })
  })

  it('un 5xx del SERVIDOR también es duda', async () => {
    guion = [{ status: 500, message: 'Error interno' }]
    const { ventana, abonar } = await abrir()
    await abonar()
    await pasan(100)
    expect(ventana()).toMatchObject({ congelado: true, error: { tipo: 'duda', texto: DUDA_DEL_ABONO } })
  })

  it.each<[string, Paso]>([
    ['no llegó', 'no-llega'],
    ['le quitaron el permiso', { status: 403, message: 'No tienes permiso para hacer esto.' }],
  ])('🔴 en duda, y el segundo intento contesta «%s»: del primero no dice nada y sigue congelado con la misma llave', async (_, paso) => {
    guion = ['pierde', paso]
    averigua = false
    const { ventana, abonar } = await abrir()
    await abonar()
    await pasan(YA_AVERIGUO)
    averigua = true
    await abonar()
    await pasan(YA_AVERIGUO)
    expect(ventana()).toMatchObject({ enviando: false, congelado: true, error: { tipo: 'duda', texto: DUDA_DEL_ABONO } })
    await abonar()
    await pasan(100)
    expect(escrituras.map(e => e.cuerpo)).toEqual(Array(3).fill(escrituras[0].cuerpo))
    expect(anotados.size).toBe(1)
    expect(alQuedar).toHaveBeenCalledTimes(1)
  })

  it('en duda, y el segundo intento contesta que ya falta otra cosa: el primero no entró; se descongela y dice que cambió', async () => {
    guion = ['no-llega']
    averigua = false
    const { ventana, abonar } = await abrir()
    await abonar()
    await pasan(YA_AVERIGUO)
    ficha = { ...ficha, money: dinero({ received: 100, remaining: 900 }) } // alguien más abonó
    await abonar()
    await pasan(100)
    expect(ventana()).toMatchObject({ congelado: false, error: { tipo: 'cambio', texto: CAMBIO.message } })
    expect(anotados.size).toBe(0)
    await abonar(300) // ya con el «Falta» nuevo
    await pasan(100)
    expect(ficha.money).toMatchObject({ received: 400, remaining: 600 })
  })

  it('🔴 entró otra persona en este navegador: se dice, sigue congelado y no se ofrece ni se manda otra vez', async () => {
    guion = ['pierde']
    const { ventana, abonar } = await abrir()
    await abonar()
    sesion = 'sesion-b'
    await pasan(YA_AVERIGUO)
    expect(ventana()).toMatchObject({ enviando: false, congelado: true, error: { tipo: 'otro' } })
    expect(ventana().error!.texto).toMatch(/Cambió la cuenta en este navegador/)
    await abonar()
    await pasan(100)
    expect(escrituras).toHaveLength(1)
  })

  it('esa llave ya se usó con otros datos: lo de antes sí entró, y la ficha se vuelve a leer', async () => {
    guion = [{ status: 409, ...REPETIDA }]
    const { ventana, abonar, result } = await abrir()
    await abonar()
    ficha = { ...ficha, money: dinero({ received: 250, remaining: 750 }) }
    await pasan(100)
    expect(ventana()).toMatchObject({ congelado: false, error: { tipo: 'otraOperacion', texto: REPETIDA.message } })
    expect(result.current.pantalla!.money!.received).toBe(250)
  })

  it('cerrar en duda y volver a abrir empieza limpio, con otra llave', async () => {
    guion = ['no-llega']
    averigua = false
    const { ventana, abonar, rerender } = await abrir()
    await abonar()
    await pasan(YA_AVERIGUO)
    rerender({ abierta: false })
    rerender({ abierta: true })
    expect(ventana()).toMatchObject({ congelado: false, error: null })
    await abonar(100)
    await pasan(100)
    expect(escrituras[1].cuerpo).toMatchObject({ amount: 100 })
    expect(escrituras[1].cuerpo.moneyKey).not.toBe(escrituras[0].cuerpo.moneyKey)
  })
})

it.each([
  [409, 'IDEMPOTENCY_KEY_REUSED', 'otraOperacion'],
  [409, 'WORK_ORDER_CHANGED', 'cambio'],
  [400, 'WORK_ORDER_AMOUNT', 'importe'],
  [400, 'WORK_ORDER_REGISTER', 'caja'],
  [400, 'WORK_ORDER_DUE_ON', 'fecha'],
  [403, 'REFUND_NEEDS_REFUND_TO_CASH', 'forma'],
  [400, 'NO_ADMITIDO_EN_ESTA_ENTRADA', 'forma'],
  [409, 'WORK_ORDER_PRICE_BELOW_PAID', 'otro'],
  [403, undefined, 'otro'],
])('%i %s → «%s», con el texto del SERVIDOR', async (status, code, tipo) => {
  guion = [{ status, code, message: `Texto de ${code}` }]
  const { ventana, abonar } = await abrir()
  await abonar()
  await pasan(100)
  expect(ventana()).toMatchObject({ enviando: false, congelado: false })
  expect(ventana().error).toEqual({ tipo, texto: `Texto de ${code}`, sugerido: undefined })
  expect(alQuedar).not.toHaveBeenCalled()
})

const EN_LA_TERMINAL = {
  status: 409,
  code: 'WORK_ORDER_AT_TERMINAL',
  message: 'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para anotar un abono.',
}
it.each<[string, Paso, object]>([
  [
    'espera en la terminal: su «En Encargos» sobra, porque ya está ahí',
    EN_LA_TERMINAL,
    { tipo: 'terminal', texto: 'Está esperando en la terminal. Toca «Quitar» para hacer este cambio.' },
  ],
  [
    'le falta el permiso: dice cuál, en español',
    { status: 403, required: 'work-orders:credit', message: "Permission 'work-orders:credit' required" },
    { tipo: 'otro', texto: 'Para esto hace falta el permiso de entregar debiendo. Pídeselo a tu gerente.' },
  ],
  [
    'un permiso que aquí no se conoce: el aviso de siempre del panel',
    { status: 403, required: 'otro:permiso', message: "Permission 'otro:permiso' required" },
    { tipo: 'otro', texto: 'No tienes permiso para hacer esto. Pídeselo a quien administra el negocio.' },
  ],
])('🔴 %s', async (_, no, error) => {
  guion = [no]
  const { ventana, abonar } = await abrir()
  await abonar()
  await pasan(100)
  expect(ventana().error).toMatchObject(error)
})

it('🔴 espera en la terminal y no puede quitarlo de ahí: dice qué permiso falta, no «toca «Quitar»»', async () => {
  sin.push('work-orders:collect')
  guion = [EN_LA_TERMINAL]
  const { ventana, abonar } = await abrir()
  await abonar()
  await pasan(100)
  expect(ventana().error?.texto).toBe(
    'Ya está esperando en la terminal. Para quitarlo hace falta el permiso de cobrar. Pídeselo a tu gerente.',
  )
})

describe('entregar, deshacer, perdonar, cancelar y la terminal: con versión', () => {
  const entregar = ({ ventana }: Ventana, dueOn = '2027-01-12') => {
    const desde = ventanaLeyo
    return act(
      () =>
        void ventana().enviar(() => deliverWorkOrder('v1', ficha.id, { expectedVersion: desde, expectedRemaining: 1000, dueOn }), {
          desde,
          quedo: f => f.status === 'DELIVERED' && f.money?.dueOn === dueOn,
        }),
    )
  }
  const perdonar = ({ ventana }: Ventana) => {
    const desde = ventanaLeyo
    return act(
      () =>
        void ventana().enviar(
          () => forgiveWorkOrder('v1', ficha.id, { expectedVersion: desde, amount: 1000, reason: 'Cliente de siempre' }),
          {
            desde,
            quedo: f => f.money?.forgiven === 1000,
          },
        ),
    )
  }
  const cancelar = ({ ventana }: Ventana) => {
    const desde = ventanaLeyo
    return act(
      () =>
        void ventana().enviar(() => cancelWorkOrder('v1', ficha.id, { expectedVersion: desde, reason: 'Ya no lo quiso', keep: 0 }), {
          desde,
          quedo: f => f.status === 'CANCELLED',
          cancela: true,
        }),
    )
  }
  /** La versión que la persona tenía enfrente al abrir la ventana. */
  let ventanaLeyo: number
  beforeEach(() => void (ventanaLeyo = ficha.version))
  const TODAS = [
    ['entregar', entregar],
    ['perdonar', perdonar],
    ['cancelar', cancelar],
  ] as const

  it.each(TODAS)('🔴 %s: se pierde la respuesta y tampoco él sabe; se relee la ficha, ya se ve hecho y queda', async (_, tocar) => {
    guion = ['pierde']
    averigua = false
    const v = await abrir()
    await tocar(v)
    await pasan(YA_AVERIGUO)
    expect(alQuedar.mock.calls).toEqual([[ficha]])
    expect(v.ventana()).toMatchObject({ enviando: false, congelado: false, error: null })
    expect(escrituras).toHaveLength(1)
  })

  it.each(TODAS)(
    '🔴 %s: tampoco se pudo releer; al tocar otra vez el SERVIDOR dice que cambió, y fue lo nuestro: queda',
    async (_, tocar) => {
      guion = ['pierde']
      averigua = false
      const v = await abrir()
      hayLecturas = false
      await tocar(v)
      await pasan(15_000)
      expect(v.ventana()).toMatchObject({ enviando: false, congelado: true, error: { tipo: 'duda', texto: DUDA_DE_LO_DEMAS } })
      hayLecturas = true
      await tocar(v)
      await pasan(100)
      expect(escrituras).toHaveLength(2)
      expect(alQuedar.mock.calls).toEqual([[ficha]])
      expect(ficha.version).toBe(ventanaLeyo + 1)
      expect(v.ventana()).toMatchObject({ congelado: false, error: null })
    },
  )

  it('se relee y no se ve hecho: no se sabe; otra vez va con la misma versión y queda', async () => {
    guion = ['no-llega']
    averigua = false
    const v = await abrir()
    await entregar(v)
    await pasan(YA_AVERIGUO)
    expect(v.ventana()).toMatchObject({ congelado: true, error: { tipo: 'duda', texto: DUDA_DE_LO_DEMAS } })
    await entregar(v, '2027-03-01') // congelada: manda lo de antes
    await pasan(100)
    expect(escrituras[1]).toEqual(escrituras[0])
    expect(alQuedar).toHaveBeenCalledTimes(1)
  })

  it('en duda, y mientras tanto otra persona la cambió: no fue lo nuestro; se descongela y dice que cambió', async () => {
    guion = ['no-llega']
    averigua = false
    const v = await abrir()
    await entregar(v)
    await pasan(YA_AVERIGUO)
    sube({ promisedOn: '2027-02-20' })
    await entregar(v)
    await pasan(100)
    expect(v.ventana()).toMatchObject({ congelado: false, error: { tipo: 'cambio', texto: CAMBIO.message } })
    expect(alQuedar).not.toHaveBeenCalled()
    expect(v.result.current.pantalla?.promisedOn).toBe('2027-02-20')
  })

  it('en duda, dice que cambió y no se pudo releer: todavía no se sabe', async () => {
    guion = ['pierde']
    averigua = false
    const v = await abrir()
    hayLecturas = false
    await entregar(v)
    await pasan(15_000)
    await entregar(v)
    await pasan(15_000)
    expect(v.ventana()).toMatchObject({ congelado: true, error: { tipo: 'duda' } })
  })

  it('🔴 sin duda de por medio, «cambió» es que otra persona lo hizo, aunque ya se vea hecho', async () => {
    const v = await abrir()
    sube({ status: 'DELIVERED', money: dinero({ dueOn: '2027-01-12' }) })
    await entregar(v)
    await pasan(100)
    expect(v.ventana().error?.tipo).toBe('cambio')
    expect(alQuedar).not.toHaveBeenCalled()
  })

  it('🔴 al perdonar con la respuesta perdida, un abono de otra persona también deja «falta $0»: no se da por perdonado', async () => {
    guion = ['no-llega']
    averigua = false
    const v = await abrir()
    await perdonar(v)
    ficha = { ...ficha, money: dinero({ received: 1000, remaining: 0 }) } // un abono no sube la versión
    sube({ promisedOn: '2027-02-20' })
    await pasan(YA_AVERIGUO)
    expect(alQuedar).not.toHaveBeenCalled()
    expect(v.ventana().error?.tipo).toBe('duda')
  })

  const aLaTerminal = ({ ventana }: Ventana) => {
    const desde = ventanaLeyo
    return act(
      () =>
        void ventana().enviar(() => sendToTerminal('v1', ficha.id, { expectedVersion: desde, expectedRemaining: 700 }), {
          desde,
          quedo: f => !!f.money?.atTerminal,
        }),
    )
  }
  it('🔴 en duda, y el segundo intento contesta «ya está en la terminal»: fue el primero, y queda', async () => {
    guion = ['pierde', { status: 409, code: 'WORK_ORDER_AT_TERMINAL', message: 'Está esperando en la terminal.' }]
    averigua = false
    const v = await abrir()
    hayLecturas = false
    await aLaTerminal(v)
    await pasan(15_000)
    expect(v.ventana().error?.tipo).toBe('duda')
    hayLecturas = true
    await aLaTerminal(v)
    await pasan(100)
    expect(alQuedar.mock.calls).toEqual([[ficha]])
    expect(v.ventana()).toMatchObject({ congelado: false, error: null })
  })

  it('en duda, y en el segundo intento ya entró otra persona: no se averigua a su nombre, aunque la ficha se vea hecha', async () => {
    guion = ['pierde', 'pierde']
    averigua = false
    const v = await abrir()
    hayLecturas = false
    await aLaTerminal(v)
    await pasan(15_000)
    hayLecturas = true
    await aLaTerminal(v)
    sesion = 'sesion-b'
    await pasan(YA_AVERIGUO)
    expect(v.ventana()).toMatchObject({ congelado: true, error: { tipo: 'otro' } })
    expect(alQuedar).not.toHaveBeenCalled()
  })
})

it('una duda dice a qué hora fue el PRIMER intento, aunque se repita', async () => {
  guion = [
    { status: 500, message: 'Error interno' },
    { status: 500, message: 'Error interno' },
  ]
  const { ventana, abonar } = await abrir()
  const toco = new Date()
  await abonar()
  await pasan(60_000)
  expect(ventana().error).toMatchObject({ tipo: 'duda', desde: toco })
  await abonar()
  await pasan(100)
  expect(ventana().error).toMatchObject({ tipo: 'duda', desde: toco })
})

describe('la persona se fue de la ficha a medio envío', () => {
  // Con los avisos generales del panel puestos, como en la página: lo que se cuenta es TODO lo que ve.
  beforeAll(() => avisarDeGuardados())
  const avisos = () => toast.mock.calls.map(([aviso]) => aviso)
  const titulos = () => avisos().map(a => a.title)
  const losCierra = () => {
    avisos().forEach(a => a.onOpenChange?.(false))
    toast.mockClear()
  }
  afterEach(losCierra) // si no, el siguiente diría «2 cambios»
  const irse = async (paso: Paso) => {
    guion = [paso]
    const { abonar, unmount } = await abrir()
    await abonar()
    unmount()
    return pasan(YA_AVERIGUO)
  }
  const NO_SABEMOS = {
    title: 'No sabemos si quedó lo último que hiciste en E-0142',
    description: 'Ábrelo y revisa cómo quedó antes de repetirlo.',
    variant: 'destructive',
    duration: 10_000,
  }

  it('🔴 un «no» se le dice donde esté, con el folio: si no, creería que quedó', async () => {
    await irse(EN_LA_TERMINAL)
    expect(avisos()).toEqual([
      {
        title: 'No se guardó lo último que hiciste en E-0142',
        description: EN_LA_TERMINAL.message, // ya no está en la ficha: ahí sí hace falta decirle dónde
        variant: 'destructive',
        duration: 10_000,
      },
    ])
  })

  it('🔴 un 500 rápido no lo dice nadie más: no sabemos, y que lo revise. «Intenta otra vez» ya no: al irse se perdió la llave', async () => {
    await irse({ status: 500, message: 'Error interno' })
    expect(avisos()).toEqual([NO_SABEMOS])
  })

  it('🔴 en duda, intenta otra vez, se va y contesta 403: del primero sigue sin saberse', async () => {
    guion = ['pierde', { status: 403, message: 'No tienes permiso.' }]
    averigua = false
    const { abonar, dice, unmount } = await abrir()
    await abonar()
    await pasan(YA_AVERIGUO)
    expect(dice()).toBe(DUDA_DEL_ABONO)
    losCierra()
    await abonar()
    unmount()
    await pasan(YA_AVERIGUO)
    expect(avisos()).toEqual([NO_SABEMOS])
  })

  it('🔴 sin internet desde antes, el guardado seguro no entra: lo dice éste', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await irse('no-llega')
    expect(avisos()).toEqual([NO_SABEMOS])
  })

  it('se cortó y el guardado seguro no supo: sólo su aviso', async () => {
    averigua = false
    await irse('pierde')
    expect(titulos()).toEqual([expect.stringContaining('No sabemos si tu cambio se guardó')])
  })

  it('🔴 se cortó y averiguó que no llegó: sólo su aviso', async () => {
    await irse('no-llega')
    expect(titulos()).toEqual([expect.stringContaining('Tu cambio no llegó')])
  })

  it('entró otra persona: sólo se le dice que cambió la cuenta, nada del encargo', async () => {
    guion = ['pierde']
    const { abonar, unmount } = await abrir()
    await abonar()
    unmount()
    sesion = 'sesion-b'
    await pasan(YA_AVERIGUO)
    expect(titulos()).toEqual([expect.stringContaining('Cambió la cuenta en este navegador')])
  })

  it('si quedó, `alQuedar` corre igual', async () => {
    await irse('bien')
    expect(alQuedar.mock.calls).toEqual([[ficha]])
    expect(toast).not.toHaveBeenCalled()
  })

  it('con la ficha a la vista lo dice la ventana, sin otro aviso', async () => {
    guion = [EN_LA_TERMINAL]
    const { abonar, dice } = await abrir()
    await abonar()
    await pasan(100)
    expect(dice()).toBe('Está esperando en la terminal. Toca «Quitar» para hacer este cambio.')
    expect(toast).not.toHaveBeenCalled()
  })
})

describe('lo que se vuelve a leer', () => {
  const DE_DINERO = [
    ['orders-infinite', 'v1'],
    ['orders-summary', 'v1'],
    ['payments-infinite', 'v1'],
    ['payments-summary', 'v1'],
    ['pay-later-summary', 'v1'],
    ['pay-later-aging', 'v1'],
    ['cash-drawer', 'status', 'v1'],
    ['cash-drawer', 'sessions', 'v1', 1],
    ['shifts', 'v1', 0, 20],
  ]
  const DE_ENCARGOS = [workOrderKeys.list('v1', { view: 'active' }), workOrderKeys.board('v1'), workOrderKeys.history('v1', 'w1')]
  const AJENAS = [
    ['cash-drawer', 'status', 'v2'],
    ['pay-later-aging', 'v2'],
    ['payments-summary', 'v2'],
  ]
  /** Vieja, o borrada para empezar por su primera página: la siguiente pantalla que la use la pide. */
  const sePiden = (llaves: readonly (readonly unknown[])[]) =>
    llaves.filter(l => {
      const estado = qc.getQueryState(l)
      return !estado || estado.isInvalidated || estado.data === undefined
    })
  const leidas = async () => {
    const v = await abrir()
    for (const llave of [...DE_DINERO, ...DE_ENCARGOS, ...AJENAS]) qc.setQueryData(llave, { pages: [], pageParams: [] })
    expect(sePiden([...DE_DINERO, ...DE_ENCARGOS])).toEqual([])
    return v
  }

  it('al quedar: Pagos, ventas, caja, turnos y «Cuentas por cobrar» de esta sucursal, además de Encargos; la ficha no, porque ya vino', async () => {
    const { abonar } = await leidas()
    await abonar()
    await pasan(100)
    expect(sePiden([...DE_DINERO, ...DE_ENCARGOS])).toEqual([...DE_DINERO, ...DE_ENCARGOS])
    expect(sePiden(AJENAS)).toEqual([])
    expect(lecturas).toBe(0)
  })

  it.each<[string, Paso]>([
    ['en duda', { status: 500, message: 'Error interno' }],
    ['si lo de antes sí entró', { status: 409, ...REPETIDA }],
  ])('también %s: el dinero pudo moverse', async (_, paso) => {
    guion = [paso]
    const { abonar } = await leidas()
    await abonar()
    await pasan(100)
    expect(sePiden(DE_DINERO)).toEqual(DE_DINERO)
  })
})
