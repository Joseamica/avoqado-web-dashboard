// «Ya la facturó tu contador», desde la ficha completa: la página, `api.ts`, el guardado seguro y TanStack son los de verdad. Sólo se finge la red, con un
// SERVIDOR chico que cumple el contrato. Se comprueba lo que la persona ve y lo que sale. Textos reales de es/.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
import type { DineroVista, FichaVista } from '@/types/workOrder'

const red = vi.hoisted(() => ({ atiende: null as unknown as (config: InternalAxiosRequestConfig) => Promise<unknown> }))
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  return { ...real, default: Object.assign(real.default, { getAdapter: () => (c: InternalAxiosRequestConfig) => red.atiende(c) }) }
})
const { toast, sin, yaSeSupo, quitados } = vi.hoisted(() => {
  const quitados: string[] = []
  return {
    toast: vi.fn(({ title }: { title: string }) => ({ dismiss: () => void quitados.push(title) })),
    sin: [] as string[],
    yaSeSupo: vi.fn(),
    quitados,
  }
})
vi.mock('@/hooks/use-toast', () => ({ toast, useToast: () => ({ toast }) }))
vi.mock('@/lib/avisosDeGuardado', async original => ({ ...(await original<typeof import('@/lib/avisosDeGuardado')>()), yaSeSupo }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('../../cotizador/CotizadorModal', () => ({ CotizadorModal: () => null }))

import { workOrderKeys } from '@/hooks/use-work-orders'
import { fichaConDinero } from '../../__fixtures__/fichaConDinero'
import WorkOrderDetailPage from '../../WorkOrderDetailPage'

const { canceladoConAlgo, conAdicional, conDosAbonos, entregadoYPagado, listoYPagado, sinCuenta } = fichaConDinero

// ---------- El SERVIDOR chico ----------
type Cuenta = DineroVista['accounts'][number]
const MARCADA = '2027-01-10T18:00:00.000Z'
/** Una ficha como la contesta con facturación: cada cuenta, con lo suyo; sin nada, se puede marcar. */
const con = (de: FichaVista, ...cuentas: Partial<Cuenta>[]): FichaVista => ({
  ...de,
  money: {
    ...de.money!,
    accounts: de.money!.accounts.map((c, i) => ({ ...c, invoicedOutsideAt: null, canMarkInvoiced: true, ...cuentas[i] })),
  },
})
/** Su factura la hizo Avoqado, o no tiene permiso, o no tiene facturación. */
const NO_SE_PUEDE = { canMarkInvoiced: false }
const YA_TIENE = { status: 409, message: 'Esta cuenta ya tiene factura de Avoqado. Cancélala primero.' }

type Paso = 'bien' | 'pierde' | 'no-llega' | { status: number; message: string }
let ficha: FichaVista
let guion: Paso[]
let demora: number
/** ¿El guardado seguro logra saber en qué quedó? */
let averigua: boolean
let hayLecturas: boolean
let escrituras: { metodo?: string; ruta: string; cuerpo: unknown }[]
let folios: Map<string, { status: number; data: object }>

const marcar = (orderId: string, outside: boolean) =>
  (ficha = {
    ...ficha,
    money: {
      ...ficha.money!,
      accounts: ficha.money!.accounts.map(c => (c.orderId === orderId ? { ...c, invoicedOutsideAt: outside ? MARCADA : null } : c)),
    },
  })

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
    return responder(200, que.endsWith('/history') ? { events: [], total: 0 } : ficha)
  }
  if (ruta.endsWith('/envios/cerrar')) {
    if (!averigua) return responder(409, { message: 'x' }, 'sin-saber')
    const hecho = folios.get(folio)
    return hecho ? responder(hecho.status, hecho.data, 'hecho') : responder(409, { message: 'x' }, 'cerrado')
  }
  const paso = guion.shift() ?? 'bien'
  const cuerpo = JSON.parse(config.data as string)
  const suya = ruta.split('/work-orders/')[1]
  escrituras.push({ metodo: config.method, ruta: suya, cuerpo })
  if (paso === 'no-llega') return corte()
  const hecho =
    typeof paso === 'object'
      ? { status: paso.status, data: { message: paso.message } }
      : { status: 200, data: marcar(suya.split('/')[2], cuerpo.outside) }
  folios.set(folio, hecho)
  return paso === 'pierde' ? corte() : responder(hecho.status, hecho.data, 'nuevo')
}

// ---------- La persona ----------
let qc: QueryClient
/** De a pocos: React pinta al acabar cada `act`, y lo que se pinta pide lo siguiente. */
async function pasan(ms: number) {
  const paso = Math.max(10, ms / 20)
  for (let van = 0; van < ms; van += paso) await act(() => vi.advanceTimersByTimeAsync(Math.min(paso, ms - van)))
}
const YA_AVERIGUO = 3_000
const YA_NO_ES_DOBLE_CLIC = 600
const ACCION = 'Factura de tu contador'
const DUDA = 'No sabemos si quedó. Intenta otra vez: no se hace dos veces.'
const ventana = () => within(screen.getByRole('alertdialog', { name: ACCION }))
const interruptores = () => ventana().queryAllByRole('switch')
const de = (folio: string) => ventana().getByRole('switch', { name: new RegExp(`^${folio} ·`) })
const estado = () => interruptores().map(i => [i.getAttribute('aria-checked') === 'true', !i.hasAttribute('disabled')])
const arriba = () =>
  ventana()
    .queryAllByRole('alert')
    .map(a => a.textContent)
const otraVez = () => ventana().queryByRole('button', { name: 'Intentar otra vez' })
const avisos = () => toast.mock.calls.map(([a]) => a)
const encabezado = () => within(screen.getByRole('banner'))
const tocar = async (folio = 'E-0142', ms = 50) => {
  fireEvent.click(de(folio))
  await pasan(ms)
}
const LA_MARCA = (orderId: string, outside: boolean) => ({
  metodo: 'put',
  ruta: `w1/accounts/${orderId}/invoiced-outside`,
  cuerpo: { outside },
})

async function entrar(cual: FichaVista) {
  ficha = structuredClone(cual)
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
/** Lo que dice «⋯», y se queda abierto. */
function menu() {
  const mas = encabezado().queryByRole('button', { name: 'Más acciones' })
  if (mas) fireEvent.keyDown(mas, { key: 'Enter' })
  return screen.queryAllByRole('menuitem').map(o => o.textContent)
}
async function abrir(cual: FichaVista = con(listoYPagado)) {
  await entrar(cual)
  menu()
  fireEvent.click(screen.getByRole('menuitem', { name: ACCION }))
  await pasan(50)
}

beforeEach(async () => {
  await i18next.use(initReactI18next).init({
    lng: 'es',
    resources: { es: { common, payment, workOrders } },
    defaultNS: 'common',
    interpolation: { escapeValue: false },
  })
  vi.useFakeTimers({ now: new Date('2027-01-10T23:12:00Z') })
  sin.length = 0
  guion = []
  demora = 10
  averigua = true
  hayLecturas = true
  escrituras = []
  folios = new Map()
  toast.mockClear()
  yaSeSupo.mockClear()
  quitados.length = 0
  qc = new QueryClient()
  red.atiende = atiende
})
afterEach(() => {
  qc.clear()
  vi.useRealTimers()
})

describe('«Factura de tu contador» en el encabezado', () => {
  it.each<[string, FichaVista]>([
    ['se puede marcar', con(listoYPagado)],
    ['con abonos, sin que todavía sea venta', con(conDosAbonos)],
    ['ya marcada, aunque no la pueda cambiar', con(listoYPagado, { ...NO_SE_PUEDE, invoicedOutsideAt: MARCADA })],
    ['sólo una de sus cuentas', con(conAdicional, NO_SE_PUEDE)],
    ['entregado', con(entregadoYPagado)],
    ['cancelado, y es lo único que se puede', con(canceladoConAlgo)],
  ])('%s: está en «⋯» y nunca es un botón a la vista', async (_, cual) => {
    await entrar(cual)
    expect(encabezado().queryByRole('button', { name: ACCION })).toBeNull()
    expect(menu()).toContain(ACCION)
  })

  it.each<[string, FichaVista]>([
    ['sin facturación, o todas ya tienen la de Avoqado', con(conAdicional, NO_SE_PUEDE, NO_SE_PUEDE)],
    ['un SERVIDOR que todavía no lo manda', listoYPagado],
    ['sin cuenta todavía', sinCuenta],
  ])('%s: no dice nada de facturas', async (_, cual) => {
    await entrar(cual)
    expect(menu()).toContain('Cancelar encargo')
    expect(document.body).not.toHaveTextContent(/contador|factur/i)
  })
})

describe('La ventana', () => {
  it('una cuenta, un interruptor: dice qué hace, de cuál y de cuánto; abrirla no marca nada', async () => {
    await abrir()
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      'Si tu contador ya la facturó, márcala aquí para que Avoqado no la vuelva a facturar. Vale por la cuenta completa.',
    )
    expect(de('E-0142')).toHaveAccessibleName('E-0142 · $1,000.00')
    expect(estado()).toEqual([[false, true]])
    expect(screen.getByRole('alertdialog').textContent).not.toMatch(/CFDI|timbr/i)
    expect(escrituras).toEqual([])
  })

  it('🔴 sólo marca el interruptor: tocar el folio, el importe o «Cerrar» no manda nada', async () => {
    await abrir()
    fireEvent.click(ventana().getByText('E-0142 · $1,000.00'))
    await pasan(50)
    fireEvent.click(ventana().getByRole('button', { name: 'Cerrar' }))
    await pasan(50)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(escrituras).toEqual([])
  })

  it('dos cuentas, dos interruptores: la que ya facturó Avoqado se ve apagada y dice por qué', async () => {
    await abrir(con(conAdicional, NO_SE_PUEDE))
    expect(interruptores().map(i => i.getAttribute('aria-checked'))).toEqual(['false', 'false'])
    expect(de('E-0142')).toBeDisabled()
    expect(de('E-0142')).toHaveAccessibleDescription('Ya tiene factura de Avoqado.')
    expect(de('E-0142-2')).toBeEnabled()
    expect(ventana().getAllByText('Ya tiene factura de Avoqado.')).toHaveLength(1)
    await tocar('E-0142-2')
    expect(escrituras).toEqual([LA_MARCA('o2', true)])
  })

  it.each([
    ['quedó en $0', { total: 0 }],
    ['se anuló', { state: 'VOID' as const }],
  ])('la que %s no tiene nada que facturar: no sale', async (_, mas) => {
    await abrir(con(conAdicional, {}, { ...NO_SE_PUEDE, ...mas }))
    expect(interruptores()).toHaveLength(1)
    expect(ventana().queryByText('Ya tiene factura de Avoqado.')).toBeNull()
  })

  it('🔴 al tocar se guarda, dice que quedó y ahí mismo se puede quitar', async () => {
    await abrir()
    await tocar()
    expect(escrituras).toEqual([LA_MARCA('o1', true)])
    expect(estado()).toEqual([[true, true]])
    expect(de('E-0142')).toHaveAccessibleDescription('Ya la facturó tu contador')
    expect(avisos()).toEqual([{ title: 'Quedó marcada', description: 'E-0142' }])
    await pasan(YA_NO_ES_DOBLE_CLIC)
    expect(quitados).toEqual([])
    await tocar()
    expect(quitados).toEqual(['Quedó marcada']) // ya no es cierto: no se queda junto al nuevo
    expect(escrituras).toEqual([LA_MARCA('o1', true), LA_MARCA('o1', false)])
    expect(estado()).toEqual([[false, true]])
    expect(ventana().queryByText('Ya la facturó tu contador')).toBeNull()
    expect(avisos()[1]).toEqual({ title: 'Ya no está marcada', description: 'E-0142' })
  })

  it('🔴 mientras va: dice «Guardando…», nada se puede tocar ni cerrar, y todavía no dice que quedó', async () => {
    demora = 2_000
    await abrir(con(conAdicional))
    await pasan(4_000)
    await tocar('E-0142', 500)
    expect(estado()).toEqual([
      [true, false],
      [false, false],
    ])
    expect(de('E-0142')).toHaveAccessibleDescription('Guardando…')
    expect(ventana().getByRole('button', { name: 'Cerrar' })).toBeDisabled()
    expect(avisos()).toEqual([])
    await pasan(2_000)
    expect(avisos()).toHaveLength(1)
    expect(estado()).toEqual([
      [true, true],
      [false, true],
    ])
  })

  it.each([0, 200])('🔴 un doble toque manda una sola y la deja marcada (el segundo, %s ms después)', async entre => {
    await abrir()
    fireEvent.click(de('E-0142'))
    if (entre) await pasan(entre)
    fireEvent.click(de('E-0142'))
    await pasan(1_000)
    expect(escrituras).toEqual([LA_MARCA('o1', true)])
    expect(estado()).toEqual([[true, true]])
  })

  it('🔴 hasta releer no se toca; si no se pudo, lo dice', async () => {
    await entrar(con(listoYPagado))
    hayLecturas = false
    menu()
    fireEvent.click(screen.getByRole('menuitem', { name: ACCION }))
    await pasan(10_000)
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(estado()).toEqual([[false, false]])
  })

  it('otra persona la marcó mientras tanto: se ve marcada al abrir', async () => {
    await entrar(con(listoYPagado))
    marcar('o1', true)
    menu()
    fireEvent.click(screen.getByRole('menuitem', { name: ACCION }))
    await pasan(50)
    expect(estado()).toEqual([[true, true]])
  })
})

describe('Si no queda', () => {
  it('🔴 el SERVIDOR la niega: el interruptor regresa, se dice por qué y nunca que quedó', async () => {
    await abrir()
    guion = [YA_TIENE]
    await tocar()
    expect(arriba()).toEqual([YA_TIENE.message])
    expect(estado()).toEqual([[false, true]])
    expect(avisos()).toEqual([])
    await tocar() // se puede intentar otra vez
    expect(arriba()).toEqual([])
    expect(estado()).toEqual([[true, true]])
  })

  it('🔴 al quitarla y fallar, sigue marcada', async () => {
    await abrir(con(listoYPagado, { invoicedOutsideAt: MARCADA }))
    guion = [{ status: 403, message: 'No tienes permiso.' }]
    await tocar()
    expect(estado()).toEqual([[true, true]])
    expect(arriba()).toHaveLength(1)
    expect(avisos()).toEqual([])
  })

  it('Avoqado la facturó mientras lo pensaba: al releer ya no se puede, y se sigue leyendo por qué', async () => {
    await abrir()
    guion = [YA_TIENE]
    ficha = con(listoYPagado, NO_SE_PUEDE)
    await tocar()
    expect(arriba()).toEqual([YA_TIENE.message])
    expect(estado()).toEqual([[false, false]])
  })

  it('ya no se puede al abrir: lo dice, sin inventar por qué', async () => {
    await entrar(con(listoYPagado))
    ficha = con(listoYPagado, NO_SE_PUEDE)
    menu()
    fireEvent.click(screen.getByRole('menuitem', { name: ACCION }))
    await pasan(50)
    expect(arriba()).toEqual(['Este encargo cambió y esto ya no se puede hacer. Cierra y revisa cómo quedó.'])
    expect(ventana().queryByText('Ya tiene factura de Avoqado.')).toBeNull()
    expect(estado()).toEqual([[false, false]])
    demora = 5_000
    void qc.invalidateQueries({ queryKey: workOrderKeys.detail('v1', 'w1') })
    await pasan(1_000)
    expect(arriba()).toEqual([]) // mientras se relee no se afirma nada
  })

  it('se cortó antes de llegar: no quedó, lo dice y deja intentar', async () => {
    await abrir()
    guion = ['no-llega', 'no-llega']
    await tocar('E-0142', YA_AVERIGUO)
    expect(arriba()).toEqual(['No se guardó porque se cortó la conexión. Vuelve a intentarlo.'])
    expect(estado()).toEqual([[false, true]])
    expect(avisos()).toEqual([])
  })

  it('🔴 se pierde la respuesta y sí había quedado: se relee antes de decir nada, y dice que quedó', async () => {
    await abrir()
    guion = ['pierde', 'pierde']
    averigua = false
    await tocar('E-0142', YA_AVERIGUO)
    expect(arriba()).toEqual([])
    expect(estado()).toEqual([[true, true]])
    expect(avisos()).toEqual([{ title: 'Quedó marcada', description: 'E-0142' }])
  })

  it('🔴 se pierde la respuesta y al releer no se ve: no dice que quedó', async () => {
    await abrir()
    guion = ['no-llega', 'no-llega']
    averigua = false
    await tocar('E-0142', YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
    expect(avisos()).toEqual([])
    expect(estado()).toEqual([[false, false]])
  })

  describe('y tampoco se pudo releer', () => {
    const enDuda = async (pasa: Paso = 'pierde') => {
      await abrir(con(conAdicional))
      guion = [pasa, pasa]
      averigua = false
      hayLecturas = false
      await tocar('E-0142', 15_000)
    }

    it('🔴 dice que no se sabe, de cuál, y no deja tocar otra hasta saberlo', async () => {
      await enDuda()
      expect(arriba()).toEqual([DUDA])
      expect(ventana().getByText('E-0142 · Marcar')).toBeInTheDocument()
      expect(estado()).toEqual([
        [false, false],
        [false, false],
      ])
      expect(avisos()).toEqual([])
      expect(ventana().getByRole('button', { name: 'Cerrar' })).toBeEnabled()
    })

    it('🔴 «Intentar otra vez» manda lo mismo, nunca lo contrario', async () => {
      await enDuda()
      hayLecturas = true
      escrituras = []
      fireEvent.click(otraVez()!)
      await pasan(50)
      expect(escrituras).toEqual([LA_MARCA('o1', true)])
      expect(otraVez()).toBeNull()
      expect(arriba()).toEqual([])
      expect(estado()).toEqual([
        [true, true],
        [false, true],
      ])
      expect(avisos()).toEqual([{ title: 'Quedó marcada', description: 'E-0142' }])
    })

    it('🔴 al volver la red todavía no se ve marcada: puede estar por llegar; sigue la duda y no deja tocar otra', async () => {
      await enDuda('no-llega')
      hayLecturas = true
      void qc.invalidateQueries({ queryKey: workOrderKeys.detail('v1', 'w1') })
      await pasan(50)
      expect(arriba()).toEqual([DUDA])
      expect(estado()).toEqual([
        [false, false],
        [false, false],
      ])
      expect(avisos()).toEqual([])
      expect(otraVez()).toBeEnabled()
    })

    it('🔴 al volver la red se ve que sí quedó: se acaba la duda, lo dice una vez, y tocarla la quita', async () => {
      await enDuda()
      expect(yaSeSupo).not.toHaveBeenCalled()
      hayLecturas = true
      void qc.invalidateQueries({ queryKey: workOrderKeys.detail('v1', 'w1') })
      await pasan(50)
      expect(yaSeSupo.mock.calls).toEqual([[expect.stringContaining('/accounts/o1/invoiced-outside')]]) // y se va el aviso rojo de afuera
      expect(arriba()).toEqual([])
      expect(otraVez()).toBeNull()
      expect(avisos()).toEqual([{ title: 'Quedó marcada', description: 'E-0142' }])
      expect(estado()[0]).toEqual([true, true])
      escrituras = []
      await tocar()
      expect(escrituras).toEqual([LA_MARCA('o1', false)])
      expect(estado()[0]).toEqual([false, true])
    })
  })
})

describe('Quien no la puede cambiar', () => {
  const SIN_PERMISO = 'Para cambiarla hace falta el permiso de facturar. Pídeselo a tu gerente.'
  const SIN_FACTURACION = 'Para cambiarla hace falta tener prendida la facturación.'
  it.each([
    ['sin el permiso', ['cfdi:issue'], SIN_PERMISO],
    ['sin facturación', [], SIN_FACTURACION],
  ])('🔴 %s, la ya marcada se lee y no se toca', async (_, falta, dice) => {
    sin.push(...falta)
    await abrir(con(conAdicional, { ...NO_SE_PUEDE, invoicedOutsideAt: MARCADA }, NO_SE_PUEDE))
    expect(estado()).toEqual([
      [true, false],
      [false, false],
    ])
    expect(de('E-0142')).toHaveAccessibleDescription('Ya la facturó tu contador')
    expect(ventana().getByText(dice)).toBeInTheDocument()
    expect(ventana().queryByText('Ya tiene factura de Avoqado.')).toBeNull() // de la otra no se sabe
    fireEvent.click(de('E-0142'))
    await pasan(50)
    expect(escrituras).toEqual([])
  })

  it.each<[string, Partial<Cuenta>]>([
    ['quedó en $0', { state: 'PAID', total: 0 }],
    ['se anuló', { state: 'VOID', total: 0 }],
  ])('🔴 la marcada %s y la otra ya tiene la de Avoqado: no es por permiso ni por facturación, y no lo dice', async (_, marcada) => {
    for (const falta of [[], ['cfdi:issue']]) {
      sin.splice(0, sin.length, ...falta)
      qc.clear()
      cleanup()
      await abrir(con(conAdicional, { ...NO_SE_PUEDE, invoicedOutsideAt: MARCADA, ...marcada }, NO_SE_PUEDE))
      expect(de('E-0142')).toHaveAccessibleDescription('Ya la facturó tu contador')
      expect(screen.getByRole('alertdialog').textContent).not.toMatch(/hace falta/)
    }
  })

  it('a quien sí puede no se le dice nada de permisos', async () => {
    await abrir(con(conAdicional, { invoicedOutsideAt: MARCADA }, NO_SE_PUEDE))
    expect(screen.getByRole('alertdialog').textContent).not.toMatch(/hace falta/)
    expect(de('E-0142-2')).toHaveAccessibleDescription('Ya tiene factura de Avoqado.')
  })
})
