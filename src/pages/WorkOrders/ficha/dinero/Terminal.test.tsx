// Cobrar con la terminal, desde la ficha completa: la página, `api.ts`, el guardado seguro y TanStack son los de verdad. Sólo se finge la red, con un
// SERVIDOR chico que cumple el contrato. Se comprueba lo que la persona ve, lo que sale y cuántas veces se lee. Textos reales de es/.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import common from '@/locales/es/common.json'
import payment from '@/locales/es/payment.json'
import enIngles from '@/locales/en/workOrders.json'
import workOrders from '@/locales/es/workOrders.json'
import { BreadcrumbProvider } from '@/context/BreadcrumbContext'
import type { DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'

const red = vi.hoisted(() => ({ atiende: null as unknown as (config: InternalAxiosRequestConfig) => Promise<unknown> }))
vi.mock('axios', async original => {
  const real = await original<typeof import('axios')>()
  return { ...real, default: Object.assign(real.default, { getAdapter: () => (c: InternalAxiosRequestConfig) => red.atiende(c) }) }
})
type Aviso = { title: string; description?: string; variant?: string; onOpenChange?: (abierto: boolean) => void }
const { toast, aLaVista, sin } = vi.hoisted(() => {
  const aLaVista = new Set<Aviso>()
  return { aLaVista, toast: vi.fn((a: Aviso) => (aLaVista.add(a), { dismiss: () => void aLaVista.delete(a) })), sin: [] as string[] }
})
vi.mock('@/hooks/use-toast', () => ({ toast, useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !sin.includes(p), isLoading: false }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/demo' }) }))
vi.mock('../../cotizador/CotizadorModal', () => ({ CotizadorModal: () => null }))

import { getConnectionStatus } from '@/api'
import { workOrderKeys } from '@/hooks/use-work-orders'
import { avisarDeGuardados } from '@/lib/avisosDeGuardado'
import { fichaConDinero } from '../../__fixtures__/fichaConDinero'
import WorkOrderDetailPage from '../../WorkOrderDetailPage'

const { conDosAbonos, enLaTerminal, entregadoQueDebe, listoYDebe, listoYPagado, sinCuenta } = fichaConDinero

// ---------- El SERVIDOR chico ----------
/** Qué pasa con cada escritura, en orden; sin guion, sale bien. `pierde`: la hace y su respuesta no llega. Un objeto: eso contesta, sin hacer nada. */
type Paso = 'bien' | 'pierde' | 'no-llega' | { status: number; code?: string; message: string }
let ficha: FichaVista
let guion: Paso[]
let demora: number
/** ¿El guardado seguro logra saber en qué quedó? */
let averigua: boolean
let hayLecturas: boolean
let haySesion: boolean
/** Cuántas veces se leyó la ficha. */
let lecturas: number
/** De ésas, las que no van de fondo: si fallan, se dice. */
let normales: number
let historiales: number
/** ¿Se cortó la última lectura? */
let cortada: () => boolean | undefined
let escrituras: { ruta: string; cuerpo: Record<string, unknown> }[]
let folios: Map<string, { status: number; data: object }>

const CAMBIO = { status: 409, code: 'WORK_ORDER_CHANGED', message: 'Este encargo cambió mientras lo editabas. Vuelve a abrirlo.' }
/** El texto es del SERVIDOR y siempre en español: la ventana dice el suyo. */
const NINGUNA = { status: 409, code: 'WORK_ORDER_NO_TERMINAL', message: 'Del SERVIDOR: ninguna terminal sirve.' }
const conDinero = (de: FichaVista, money: Partial<DineroVista>, mas: Partial<FichaVista> = {}): FichaVista => ({
  ...de,
  ...mas,
  money: { ...de.money!, ...money },
})
const DESDE = { since: '2027-01-10T23:12:00.000Z' }
/** Mientras espera, nada de lo demás se puede: tampoco corregir ni regresar un abono. */
const mandado = () => {
  const movements = ficha.money!.movements.map(m => ({ ...m, correctable: false, refundWays: [], stillOwedAvailable: false }))
  ficha = conDinero(ficha, { atTerminal: DESDE, movements }, { version: ficha.version + 1, actions: ['TERMINAL_REMOVE'] })
}
/** No sube la versión. */
const quitado = () => (ficha = conDinero(ficha, { atTerminal: null }, { actions: ['COLLECT', 'TERMINAL', 'CANCEL_WITH_MONEY'] }))
/** Otra persona anota un abono a mano. Tampoco la sube. */
const abonan = (amount: number) => {
  const { received, remaining, movements } = ficha.money!
  const aMano = listoYPagado.money.movements[1]
  ficha = conDinero(
    ficha,
    { received: received + amount, remaining: remaining - amount, movements: [{ ...aMano, id: 'a-mano', amount }, ...movements] },
    { actions: remaining > amount ? ficha.actions : ['DELIVER', 'CANCEL_WITH_MONEY'] },
  )
}
/** Paga ahí. La versión no sube, como con cualquier cobro. */
const pagan = (mas: Partial<FichaVista> = {}) => {
  const { received, remaining, movements, accounts } = ficha.money!
  const [deLaTerminal] = listoYPagado.money.movements
  ficha = conDinero(
    ficha,
    {
      atTerminal: null,
      received: received + remaining,
      remaining: 0,
      accounts: accounts.map(a => ({ ...a, remaining: 0, state: 'PAID' })),
      movements: [{ ...deLaTerminal, id: 'de-la-terminal', amount: remaining } satisfies MovimientoVista, ...movements],
    },
    { actions: ['DELIVER', 'CANCEL_WITH_MONEY'], ...mas },
  )
}
/** Las ligas de las fotos cambian en cada lectura. */
const conSusLigas = () => ({
  ...ficha,
  photos: ficha.photos.map(f => ({ ...f, previewUrl: f.previewUrl && `${f.previewUrl}?v=${lecturas}` })),
})

function hacer(ruta: string, { expectedVersion, expectedRemaining, ...deMas }: Record<string, unknown>): { status: number; data: object } {
  const no = ({ status, ...data }: { status: number }) => ({ status, data })
  const { atTerminal, remaining, terminal } = ficha.money!
  const quitar = ruta.endsWith('/remove')
  if (Object.keys(deMas).length || (quitar && (expectedVersion ?? expectedRemaining) !== undefined))
    return no({ status: 400, message: 'Trae campos de más.' } as { status: number })
  // Quitar no pide versión y se repite: si ya no estaba, o ya se pagó, contesta la ficha de ahora.
  if (quitar) atTerminal && quitado()
  else if (expectedVersion !== ficha.version || expectedRemaining !== remaining) return no(CAMBIO)
  else if (!terminal.any) return no(NINGUNA)
  else mandado()
  return { status: 200, data: conSusLigas() }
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
    if (que === 'w1') {
      lecturas++
      if (!config.deFondo) normales++
      cortada = () => config.signal?.aborted
    }
    if (!hayLecturas) return corte()
    if (!haySesion) return responder(401, { message: 'Inicia sesión.' })
    if (que === 'settings') return responder(200, { available: true, enabled: true, stages: [], itemNoun: 'pieza', markupPercent: 30 })
    if (que.endsWith('/history')) return (historiales++, responder(200, { events: [], total: 0 }))
    return responder(200, que === 'cash-registers' ? { open: [], usesCash: false } : conSusLigas())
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
/** De a pocos: React pinta al acabar cada `act`, y lo que se pinta pide lo siguiente. */
async function pasan(ms: number) {
  const paso = Math.max(10, ms / 20)
  for (let van = 0; van < ms; van += paso) await act(() => vi.advanceTimersByTimeAsync(Math.min(paso, ms - van)))
}
const YA_AVERIGUO = 3_000
const ventana = () => within(screen.getByRole('alertdialog'))
const cerrada = () => expect(screen.queryByRole('alertdialog')).toBeNull()
const boton = (name: string | RegExp) => ventana().getByRole('button', { name })
const confirmar = () => document.querySelector<HTMLButtonElement>('[data-tour$="-confirm"]')!
const arriba = () =>
  ventana()
    .queryAllByRole('alert')
    .map(a => a.textContent)
const mandar = async (ms = 50) => {
  fireEvent.click(confirmar())
  await pasan(ms)
}
const ESPERANDO = 'Esperando en la terminal desde las 5:12 p.m.'
const banda = () => screen.queryByText(ESPERANDO)?.closest('section')
const enLaBanda = () => within(banda() as HTMLElement)
const avisos = () => toast.mock.calls.map(([a]) => a.title)
const encabezado = () => within(screen.getByRole('banner'))
/** Todo lo que se puede tocar para mover dinero, fuera de las ventanas. */
function botonesDeDinero() {
  const sueltos = encabezado().queryAllByRole('button')
  const mas = encabezado().queryByRole('button', { name: 'Más acciones' })
  if (mas) fireEvent.keyDown(mas, { key: 'Enter' })
  const todos = [...sueltos, ...screen.queryAllByRole('menuitem')].map(b => b.textContent)
  if (mas) fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  const deDinero = /abono|terminal|Entregar|Deshacer|Perdonar|Recibido|Cancelar/
  return todos.filter(b => deDinero.test(b ?? ''))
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
  expect(lecturas).toBe(1)
}
function tocar(que: string) {
  const suelto = encabezado().queryByRole('button', { name: que })
  if (suelto) return fireEvent.click(suelto)
  fireEvent.keyDown(encabezado().getByRole('button', { name: 'Más acciones' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: que }))
}
async function abrir(de: FichaVista = listoYDebe) {
  await entrar(de)
  tocar('Cobrar con la terminal')
  await pasan(50)
}
/** Por otro lado, no la de cada 5 s. */
async function releer() {
  void qc.invalidateQueries({ queryKey: workOrderKeys.detail('v1', 'w1') })
  await pasan(50)
}
async function abrirQuitar(de: FichaVista = enLaTerminal) {
  await entrar(conDinero(de, { atTerminal: DESDE }))
  fireEvent.click(enLaBanda().getByRole('button', { name: 'Quitar' }))
  await pasan(50)
}
const DUDA = 'No sabemos si quedó. Intenta otra vez: no se hace dos veces.'
const YA_PAGO = 'Ya se pagó en la terminal.'
const YA_NO = 'Este encargo cambió y esto ya no se puede hacer. Cierra y revisa cómo quedó.'
const QUITADO = 'Se quitó E-0142 de la terminal'
const PAGADO = 'Quedó pagado: $700.00'
const DE_ANTES = 'No pudimos actualizar este encargo: lo que ves puede ser de antes.'
/** No es un problema: ni en rojo, ni con un «Cancelar» que suene a que algo se cancela. */
function diceQueYaSePago() {
  expect(arriba()).toEqual([YA_PAGO])
  expect(ventana().getByRole('alert').className).not.toMatch(/destructive/)
  expect(boton('Cerrar')).toBeEnabled()
  expect(ventana().queryByRole('button', { name: 'Cancelar' })).toBeNull()
  expect(confirmar()).toBeDisabled()
  expect(confirmar()).not.toHaveTextContent('Intentar otra vez')
}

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
  haySesion = true
  lecturas = 0
  normales = 0
  historiales = 0
  escrituras = []
  folios = new Map()
  toast.mockClear()
  qc = new QueryClient()
  red.atiende = atiende
})
afterEach(() => {
  qc.clear()
  focusManager.setFocused(undefined)
  vi.useRealTimers()
})

describe('Cobrar con la terminal', () => {
  it('🔴 dice por cuánto sale y que se cobra completo; al quedar espera ahí, y no hay otro botón de dinero', async () => {
    await abrir(conDinero(listoYDebe, { agreed: 3300, remaining: 3000 }))
    expect(screen.getByRole('alertdialog', { name: '¿Cobrar E-0142 con la terminal?' })).toHaveAccessibleDescription(
      'Ana · Sale en la terminal por $3,000.00. Se cobra completo.',
    )
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/terminal', cuerpo: { expectedVersion: 7, expectedRemaining: 3000 } }])
    cerrada()
    expect(avisos()).toEqual(['Se mandó E-0142 a la terminal'])
    expect(banda()).toHaveTextContent('En la terminal sale en «Cuentas por cobrar», como E-0142 · Ana.')
    expect(botonesDeDinero()).toEqual([])
    expect(within(screen.getByRole('region', { name: 'Dinero' })).queryByRole('button')).toBeNull()
  })

  it('dos toques seguidos la mandan una vez', async () => {
    demora = 3_000
    await abrir()
    await pasan(3_000)
    fireEvent.click(confirmar())
    fireEvent.click(confirmar())
    await pasan(3_500)
    expect(escrituras).toHaveLength(1)
  })

  it('🔴 hasta releer no se manda; si no se pudo, lo dice', async () => {
    await entrar(listoYDebe)
    hayLecturas = false
    tocar('Cobrar con la terminal')
    await pasan(10_000)
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(confirmar()).toBeDisabled()
  })

  it('🔴 «Falta» cambió desde que lo vio: pregunta por la cifra nueva, y se nota', async () => {
    await entrar(listoYDebe)
    ficha = conDinero(ficha, { received: 500, remaining: 500 })
    tocar('Cobrar con la terminal')
    await pasan(50)
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(/por \$500\.00/)
    expect(ventana().getByText('Ahora falta $500.00.')).toBeInTheDocument()
  })

  it('🔴 recibieron un abono mientras lo pensaba: no se manda, dice que cambió y enseña la cifra nueva', async () => {
    await abrir()
    abonan(200)
    await mandar()
    expect(banda()).toBeUndefined()
    expect(arriba()).toEqual(['Este encargo cambió mientras lo tenías abierto. Ahora falta $500.00.'])
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(/por \$500\.00/)
    await mandar()
    expect(escrituras.map(e => e.cuerpo.expectedRemaining)).toEqual([700, 500])
    expect(banda()).toBeTruthy()
  })

  describe('ninguna terminal sirve', () => {
    const ACTUALIZA = 'Actualiza la app de tu terminal para cobrar encargos.'
    const NO_HAY = 'No hay una terminal que pueda cobrar encargos. Anota el pago con «Anotar abono».'
    const ninguna = (needsUpdate: number, de: FichaVista = listoYDebe) =>
      conDinero(de, { terminal: { any: false, needsUpdate } }, { actions: de.actions!.filter(a => a !== 'TERMINAL') })
    it.each([
      [1, `${ACTUALIZA} 1 terminal necesita actualizarse.`],
      [2, `${ACTUALIZA} 2 terminales necesitan actualizarse.`],
    ])('🔴 el botón se queda y dice qué hacer (%s por actualizar)', async (cuantas, dice) => {
      await abrir(ninguna(cuantas))
      expect(arriba()).toEqual([dice])
      expect(screen.getByRole('alertdialog')).not.toHaveAccessibleDescription(/Se cobra completo/)
      expect(confirmar()).toBeDisabled()
    })

    it('🔴 sin ninguna por actualizar el botón no sale, y «Anotar abono» sigue', async () => {
      await entrar(ninguna(0))
      expect(botonesDeDinero()).toContain('Anotar abono')
      expect(botonesDeDinero()).not.toContain('Cobrar con la terminal')
    })

    it.each([
      [0, NO_HAY],
      [1, `${ACTUALIZA} 1 terminal necesita actualizarse.`],
    ])(
      '🔴 deja de servir al mandarla (%s por actualizar): lo dice una vez, con sus palabras, y no se puede repetir',
      async (cuantas, dice) => {
        await abrir()
        ficha = ninguna(cuantas)
        await mandar()
        expect(arriba()).toEqual([dice])
        expect(confirmar()).toBeDisabled()
        expect(escrituras).toHaveLength(1)
      },
    )

    it('🔴 y en inglés, en inglés', async () => {
      await abrir()
      i18next.addResourceBundle('en', 'workOrders', enIngles)
      await act(() => i18next.changeLanguage('en'))
      ficha = ninguna(0)
      await mandar()
      expect(arriba()).toEqual(['No terminal can charge custom orders. Record it with “Record a payment”.'])
    })

    it('al releer ya sirve otra vez: dice qué pasó y se puede mandar', async () => {
      await abrir()
      guion = [NINGUNA]
      await mandar()
      expect(arriba()).toEqual([NO_HAY])
      await mandar()
      expect(banda()).toBeTruthy()
    })

    it('y mientras tanto lo cancelaron: dice que ya no se puede, no que actualice', async () => {
      await entrar(ninguna(1))
      ficha = conDinero(ficha, { remaining: 0 }, { status: 'CANCELLED', actions: [] })
      tocar('Cobrar con la terminal')
      await pasan(50)
      expect(arriba()).toEqual([YA_NO])
      expect(ventana().getByRole('alert').className).toMatch(/destructive/)
    })

    it('actualizaron una mientras tanto: ya se puede', async () => {
      await entrar(ninguna(1))
      ficha = structuredClone(listoYDebe)
      tocar('Cobrar con la terminal')
      await pasan(50)
      expect(arriba()).toEqual([])
      expect(confirmar()).toBeEnabled()
    })
  })

  it('🔴 otra persona ya la mandó: lo dice y ofrece quitarla, sin mandarla otra vez', async () => {
    await abrir()
    mandado()
    await mandar()
    expect(arriba()).toEqual(['Ya está esperando en la terminal.Quitar'])
    expect(confirmar()).toBeDisabled()
    fireEvent.click(boton('Quitar'))
    await pasan(50)
    expect(screen.getByRole('alertdialog', { name: '¿Quitar E-0142 de la terminal?' })).toBeInTheDocument()
    expect(escrituras).toHaveLength(1)
  })

  describe('si se pierde la respuesta', () => {
    it('sí había quedado: se cierra y espera, sin decir que falló', async () => {
      await abrir()
      averigua = false
      guion = ['pierde']
      await mandar(YA_AVERIGUO)
      cerrada()
      expect(banda()).toBeTruthy()
      expect(escrituras).toHaveLength(1)
    })

    it('🔴 no sabemos: se queda con «Intentar otra vez», que manda lo mismo', async () => {
      await abrir()
      averigua = false
      guion = ['no-llega']
      await mandar(YA_AVERIGUO)
      expect(arriba()).toEqual([DUDA])
      expect(confirmar()).toHaveTextContent('Intentar otra vez')
      await mandar()
      cerrada()
      expect(escrituras.map(e => e.cuerpo)).toEqual(Array(2).fill({ expectedVersion: 7, expectedRemaining: 700 }))
      expect(banda()).toBeTruthy()
    })

    it('🔴 no sabemos, y en eso recibieron un abono: sigue diciendo lo que se mandó, y repetirlo no cobra la cifra nueva', async () => {
      await abrir()
      averigua = false
      guion = ['no-llega']
      abonan(200)
      await mandar(YA_AVERIGUO)
      expect(arriba()).toEqual([DUDA])
      expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(/por \$700\.00/)
      await mandar()
      expect(escrituras.map(e => e.cuerpo)).toEqual(Array(2).fill({ expectedVersion: 7, expectedRemaining: 700 }))
      expect(arriba()).toEqual(['Este encargo cambió mientras lo tenías abierto. Ahora falta $500.00.'])
      expect(banda()).toBeUndefined()
    })

    it('🔴 y al releer ya lo pagaron: lo dice, y ya no se puede mandar otra vez', async () => {
      await abrir()
      averigua = false
      guion = ['pierde']
      fireEvent.click(confirmar())
      await pasan(100)
      pagan()
      await pasan(YA_AVERIGUO)
      diceQueYaSePago()
      expect(escrituras).toHaveLength(1)
    })
  })

  it.each<[string, Paso]>([
    ['con sus palabras', { status: 409, message: 'Ya se pagó en la terminal: no hay nada que mandar.' }],
    ['con «cambió»', CAMBIO],
  ])('🔴 el SERVIDOR contesta que ya se pagó, %s: se dice una vez y en tono neutro', async (_, no) => {
    await abrir()
    pagan()
    guion = [no]
    await mandar()
    diceQueYaSePago()
  })

  it('🔴 lo que faltaba se anotó a mano: no dice que se pagó en la terminal, aunque antes sí hubo un cobro ahí', async () => {
    const [deLaTerminal, aMano] = listoYPagado.money.movements
    const adicional = conDinero(listoYPagado, { agreed: 1300, remaining: 300 }, { actions: listoYDebe.actions })
    await abrir(adicional)
    const devolucion: MovimientoVista = { ...deLaTerminal, id: 'r1', kind: 'REFUND', amount: 50, of: deLaTerminal.id }
    ficha = conDinero(
      ficha,
      { received: 1300, remaining: 0, movements: [{ ...aMano, id: 'p3' }, devolucion, deLaTerminal, aMano] },
      { version: 8, actions: ['DELIVER'] },
    )
    await mandar()
    expect(arriba()).toEqual([YA_NO])
    expect(confirmar()).toBeDisabled()
  })

  it('🔴 lo pagaron entre que lo vio y lo tocó: lo dice, sin ofrecer otro cobro', async () => {
    await entrar(listoYDebe)
    pagan()
    tocar('Cobrar con la terminal')
    await pasan(50)
    diceQueYaSePago()
  })
})

describe('mientras espera en la terminal', () => {
  const entra = (mas: Partial<FichaVista> = {}) => entrar({ ...conDinero(enLaTerminal, { atTerminal: DESDE }), ...mas })

  it('de otro día, dice cuál', async () => {
    await entrar(conDinero(enLaTerminal, { atTerminal: { since: '2027-01-09T23:12:00.000Z' } }))
    expect(screen.getByText('Esperando en la terminal desde el 9 ene 2027, 5:12 p.m.')).toBeInTheDocument()
  })

  it.each([
    ['19:05', 'la 1:05 p.m.'],
    ['18:05', 'las 12:05 p.m.'],
    ['17:05', 'las 11:05 a.m.'],
  ])('a las %s UTC: desde %s', async (utc, desde) => {
    await entrar(conDinero(enLaTerminal, { atTerminal: { since: `2027-01-10T${utc}:00.000Z` } }))
    expect(screen.getByText(`Esperando en la terminal desde ${desde}`)).toBeInTheDocument()
  })

  it('🔴 se relee cada 5 s, y nada antes', async () => {
    await entra()
    await pasan(4_800)
    expect(lecturas).toBe(1)
    await pasan(300)
    expect(lecturas).toBe(2)
    await pasan(5_050)
    expect(lecturas).toBe(3)
  })

  it('🔴 con la pestaña escondida no se lee; al volver, sí', async () => {
    await entra()
    act(() => focusManager.setFocused(false))
    await pasan(30_000)
    expect(lecturas).toBe(1)
    act(() => focusManager.setFocused(true))
    await pasan(100)
    expect(lecturas).toBe(2) // en cuanto vuelve, sin esperar los 5 s
    await pasan(5_100)
    expect(lecturas).toBe(3)
  })

  it('🔴 pagaron con la pestaña escondida: al volver la banda se va y lo dice una vez', async () => {
    await entra({ items: listoYDebe.items })
    act(() => focusManager.setFocused(false))
    pagan()
    await pasan(30_000)
    expect(banda()).toBeDefined()
    act(() => focusManager.setFocused(true))
    await pasan(100)
    expect(banda()).toBeUndefined()
    await pasan(10_000)
    expect(avisos()).toEqual(['Quedó pagado: $700.00'])
  })

  it('sin esperar no se relee sola', async () => {
    await entrar(listoYDebe)
    await pasan(30_000)
    expect(lecturas).toBe(1)
  })

  it('🔴 lo pagan: la banda se va, lo dice una vez, y ya no se lee', async () => {
    await entra({ items: listoYDebe.items })
    qc.setQueryData(workOrderKeys.board('v1'), { columns: [], pageSize: 20 })
    pagan()
    await pasan(5_100)
    expect(banda()).toBeUndefined()
    expect(screen.getByText('Pagado completo')).toBeInTheDocument()
    expect(encabezado().getByRole('button', { name: 'Entregar' })).toBeEnabled()
    expect(avisos()).toEqual(['Quedó pagado: $700.00'])
    expect(qc.getQueryState(workOrderKeys.board('v1'))?.isInvalidated).toBe(true)
    const van = lecturas
    await pasan(30_000)
    expect(lecturas).toBe(van)
    ficha = { ...ficha, version: 9 }
    await releer()
    expect(avisos()).toHaveLength(1)
  })

  it('lo pagan sin que esperara ahí: eso lo dice quien lo anota', async () => {
    await entrar(listoYDebe)
    pagan()
    await releer()
    expect(screen.getByText('Pagado completo')).toBeInTheDocument()
    expect(toast).not.toHaveBeenCalled()
  })

  it('🔴 con la ficha sin releer, «Quitar» va apagado', async () => {
    await entra()
    hayLecturas = false
    await releer()
    expect(enLaBanda().getByRole('button', { name: 'Quitar' })).toBeDisabled()
  })

  it('🔴 otra persona la quita: la banda se va sin decir que se pagó, y regresa «Anotar abono»', async () => {
    await entra()
    quitado()
    await pasan(5_100)
    expect(banda()).toBeUndefined()
    expect(encabezado().getByRole('button', { name: 'Anotar abono' })).toBeEnabled()
    expect(toast).not.toHaveBeenCalled()
  })

  it.each<[string, () => void]>([
    ['la quitaron y anotaron un abono', () => (ficha = conDinero(ficha, { atTerminal: null, received: 500, remaining: 500 }))],
    [
      'la quitaron, anotaron un abono y se canceló',
      () => (ficha = conDinero(ficha, { atTerminal: null, received: 500, remaining: 0 }, { status: 'CANCELLED', actions: [] })),
    ],
    ['lo pagaron y luego se canceló', () => pagan({ status: 'CANCELLED', actions: [] })],
    [
      'se perdonó lo que faltaba',
      () => (ficha = conDinero(ficha, { atTerminal: null, remaining: 0, forgiven: 700 }, { actions: ['DELIVER'] })),
    ],
  ])('%s mientras tanto: no dice que quedó pagado', async (_, pasa) => {
    await entra()
    pasa()
    await pasan(5_100)
    expect(banda()).toBeUndefined()
    expect(toast).not.toHaveBeenCalled()
  })

  it('🔴 si fallan una o dos lecturas no se enseña error ni se apaga nada: la siguiente lo intenta, y la cuenta empieza otra vez', async () => {
    await entra()
    for (let vez = 0; vez < 2; vez++) {
      hayLecturas = false
      await pasan(10_200)
      expect(banda()).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
      expect(getConnectionStatus().isServerReachable).toBe(true) // ni la franja de «Servidor no disponible»
      expect(enLaBanda().getByRole('button', { name: 'Quitar' })).toBeEnabled()
      hayLecturas = true
      await pasan(5_100)
    }
    expect(normales).toBe(1)
    pagan()
    await pasan(5_100)
    expect(avisos()).toEqual([PAGADO])
  })

  it('🔴 a la tercera seguida sí lo dice, una vez: no se queda esperando algo que quizá ya se pagó', async () => {
    await entra()
    hayLecturas = false
    await pasan(20_000) // la normal insiste unos segundos antes de rendirse
    expect(screen.getByText(DE_ANTES)).toBeInTheDocument()
    expect(enLaBanda().getByRole('button', { name: 'Quitar' })).toBeDisabled()
    const van = normales
    await pasan(30_000)
    expect(normales).toBe(van)
    hayLecturas = true
    pagan()
    await pasan(5_100)
    expect(screen.queryByText(DE_ANTES)).toBeNull()
    expect(avisos()).toEqual([PAGADO])
  })

  it('🔴 la sesión venció: a la primera lo dice la lectura normal, que manda a entrar otra vez', async () => {
    await entra()
    vi.stubGlobal('location', { pathname: '/venues/demo/work-orders/w1', search: '', hash: '', href: '', origin: 'http://localhost' })
    haySesion = false
    await pasan(5_100)
    expect(normales).toBe(2)
    expect(window.location.href).toBe(`/login?returnTo=${encodeURIComponent('/venues/demo/work-orders/w1')}`)
    vi.unstubAllGlobals()
  })

  it('con el SERVIDOR lento no se juntan lecturas', async () => {
    await entra()
    demora = 8_000
    await pasan(12_500)
    expect(lecturas).toBe(2)
    await pasan(5_600) // 5 s después de que contestó, no antes
    expect(lecturas).toBe(3)
  })

  it('al salir de la ficha se deja de leer, y se corta la que iba en camino', async () => {
    await entra()
    demora = 8_000
    await pasan(5_100)
    expect(lecturas).toBe(2)
    expect(cortada()).toBe(false)
    cleanup()
    expect(cortada()).toBe(true)
    await pasan(20_000)
    expect(lecturas).toBe(2)
  })

  it('🔴 una lectura que salió antes de quitarla no la regresa a la pantalla', async () => {
    demora = 2_000
    await entrar(conDinero(enLaTerminal, { atTerminal: DESDE }))
    fireEvent.click(enLaBanda().getByRole('button', { name: 'Quitar' }))
    await pasan(2_100)
    expect(lecturas).toBe(2)
    await pasan(4_000)
    expect(lecturas).toBe(3) // la de cada 5 s va en camino, con lo de antes
    const vieja = structuredClone(ficha)
    demora = 100
    await mandar(300)
    expect(vieja.money!.atTerminal).not.toBeNull()
    expect(banda()).toBeUndefined()
    await pasan(3_000)
    expect(banda()).toBeUndefined()
  })

  it('🔴 la foto que ya se ve no cambia de liga; si se vence, toma la que ya llegó sin volver a pedirla', async () => {
    const foto = (id: string) => ({
      id,
      itemId: 'i-mesa',
      clientKey: `llave-${id}`,
      previewUrl: `https://fotos.example.test/${id}`,
      locked: false,
    })
    await entra({ photos: [foto('f1'), foto('f2')] })
    const img = (n: number) => screen.getByRole('img', { name: `Foto ${n} de Mesa` })
    fireEvent.load(img(1))
    await pasan(10_200)
    expect(lecturas).toBe(3)
    expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=1')
    fireEvent.error(img(1))
    await pasan(50)
    expect(img(1)).toHaveAttribute('src', 'https://fotos.example.test/f1?v=3')
    expect(img(2)).toHaveAttribute('src', 'https://fotos.example.test/f2?v=1')
    expect(lecturas).toBe(3)
    // Si tampoco ésa abre, el lugar neutro se queda quieto: no parpadea con cada lectura.
    fireEvent.error(img(1))
    await pasan(10_200)
    expect(screen.queryByRole('img', { name: 'Foto 1 de Mesa' })).toBeNull()
  })
})

// La tarjeta pudo ir pasando cuando se quitó: ese cobro entra segundos después, y nadie le avisa al panel.
describe('el minuto después de dejar de esperar', () => {
  const quitarlo = async () => {
    await abrirQuitar()
    await mandar()
    expect(avisos()).toEqual([QUITADO])
    lecturas = 0
  }

  it('🔴 la tarjeta iba pasando y entra a los 10 s: lo dice, ya no ofrece cobrar y deja de leer', async () => {
    await quitarlo()
    expect(encabezado().getByRole('button', { name: 'Anotar abono' })).toBeEnabled()
    await pasan(10_000)
    pagan()
    await pasan(5_100)
    expect(avisos()).toEqual([QUITADO, PAGADO])
    expect(screen.getByText('Pagado completo')).toBeInTheDocument()
    expect(encabezado().queryByRole('button', { name: 'Anotar abono' })).toBeNull()
    const van = lecturas
    await pasan(70_000)
    expect(lecturas).toBe(van)
    expect(avisos()).toHaveLength(2)
  })

  it('🔴 entra con «Anotar abono» abierto: la ventana ya no deja anotarlo', async () => {
    await quitarlo()
    tocar('Anotar abono')
    await pasan(50)
    fireEvent.change(ventana().getByRole('textbox'), { target: { value: '700' } })
    pagan()
    await pasan(5_100)
    expect(arriba()).toEqual([YA_NO])
    expect(confirmar()).toBeDisabled()
    expect(avisos()).toEqual([QUITADO, PAGADO])
  })

  it('🔴 no entra: una cada 5 s, y al minuto ya no se lee', async () => {
    await quitarlo()
    await pasan(30_100)
    expect(lecturas).toBe(6)
    await pasan(40_000)
    expect(lecturas).toBeGreaterThanOrEqual(11)
    expect(lecturas).toBeLessThanOrEqual(12)
    const van = lecturas
    await pasan(60_000)
    expect(lecturas).toBe(van)
  })

  it('🔴 con la pestaña escondida tampoco se lee', async () => {
    await quitarlo()
    act(() => focusManager.setFocused(false))
    await pasan(40_000)
    expect(lecturas).toBe(0)
  })

  it('🔴 la quitó otra persona: igual se entera', async () => {
    await entrar(conDinero(enLaTerminal, { atTerminal: DESDE }))
    quitado()
    await pasan(5_100)
    expect(banda()).toBeUndefined()
    await pasan(20_000)
    pagan()
    await pasan(5_100)
    expect(avisos()).toEqual([PAGADO])
  })

  it('🔴 en ese rato lo anotan a mano: no dice que se pagó en la terminal', async () => {
    await quitarlo()
    abonan(700)
    await pasan(5_100)
    expect(screen.getByText('Pagado completo')).toBeInTheDocument()
    expect(avisos()).toEqual([QUITADO])
  })

  it('con un abono a mano en medio, dice sólo lo que cobró la terminal', async () => {
    await quitarlo()
    abonan(200)
    await pasan(5_100)
    pagan()
    await pasan(5_100)
    expect(avisos()).toEqual([QUITADO, 'Quedó pagado: $500.00'])
  })

  it.each<[string, () => void]>([
    ['anotan un abono', () => abonan(200)],
    ['le cambian algo', () => (ficha = { ...ficha, version: 9 })],
    ['la vuelven a mandar', () => (ficha = conDinero(ficha, { atTerminal: DESDE }))],
  ])('mientras nada cambie, no vuelve a pedir el historial ni las listas; si %s, sí', async (_, pasa) => {
    await quitarlo()
    qc.setQueryData(workOrderKeys.board('v1'), { columns: [], pageSize: 20 })
    const van = historiales
    await pasan(20_200)
    expect(historiales).toBe(van)
    expect(qc.getQueryState(workOrderKeys.board('v1'))?.isInvalidated).toBe(false)
    pasa()
    await pasan(5_100)
    expect(historiales).toBe(van + 1)
    expect(qc.getQueryState(workOrderKeys.board('v1'))?.isInvalidated).toBe(true)
  })

  it('🔴 la vuelven a mandar en ese minuto: cuando se cumple, sigue pendiente de ella', async () => {
    await quitarlo()
    await pasan(30_000)
    mandado()
    await pasan(31_000)
    expect(banda()).toBeTruthy()
    pagan()
    await pasan(5_100)
    expect(avisos()).toEqual([QUITADO, PAGADO])
  })
})

describe('Quitar de la terminal', () => {
  it('🔴 avisa que espere si ya están pasando la tarjeta; al quitarla no promete que no pasó', async () => {
    await abrirQuitar()
    expect(screen.getByRole('alertdialog', { name: '¿Quitar E-0142 de la terminal?' })).toHaveAccessibleDescription(
      'Si ya están pasando la tarjeta, espera.',
    )
    expect(confirmar()).toHaveTextContent(/^Quitar$/)
    await mandar()
    expect(escrituras).toEqual([{ ruta: 'w1/terminal/remove', cuerpo: {} }])
    cerrada()
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      title: 'Se quitó E-0142 de la terminal',
      description: 'Si la tarjeta alcanzó a pasar, el pago se anota solo aquí.',
    })
    expect(encabezado().getByRole('button', { name: 'Anotar abono' })).toBeEnabled()
  })

  it('🔴 lo pagan con la pregunta abierta: lo dice y ya no se puede quitar', async () => {
    await abrirQuitar()
    pagan()
    await pasan(5_100)
    diceQueYaSePago()
    expect(avisos()).toEqual([PAGADO])
  })

  it('🔴 ya se había pagado: contesta la ficha de ahora, y no dice que se quitó', async () => {
    await abrirQuitar()
    pagan()
    await mandar()
    cerrada()
    expect(avisos()).toEqual([PAGADO])
  })

  it.each<[string, () => void]>([
    ['otra persona le cambió algo', () => (ficha = { ...ficha, version: 9, promisedOn: '2027-01-25' })],
    ['otra persona la quitó primero', quitado],
  ])('%s: se quita igual, sin decir que cambió', async (_, pasa) => {
    await abrirQuitar()
    pasa()
    await mandar()
    cerrada()
    expect(avisos()).toEqual([QUITADO])
  })

  it('otra persona ya la quitó: lo dice, sin mandar nada', async () => {
    await abrirQuitar()
    quitado()
    await pasan(5_100)
    expect(arriba()).toEqual(['Ya no está en la terminal.'])
    expect(confirmar()).toBeDisabled()
    expect(escrituras).toEqual([])
  })

  it.each<[string, Paso[]]>([
    ['la respuesta: se repite sola', ['pierde']],
    ['también la segunda: se ve en la ficha', ['pierde', 'pierde']],
  ])('🔴 se pierde %s, y no dice que falló', async (_, pasos) => {
    await abrirQuitar()
    guion = pasos
    await mandar(YA_AVERIGUO)
    cerrada()
    expect(avisos()).toEqual([QUITADO])
    expect(escrituras.map(e => e.cuerpo)).toEqual([{}, {}])
  })

  it('🔴 no llegó ninguna de las dos: sigue ahí, no dice que se quitó, y se puede intentar otra vez', async () => {
    await abrirQuitar()
    guion = ['no-llega', 'no-llega']
    ficha = { ...ficha, version: 8, promisedOn: '2027-01-25' }
    await mandar(YA_AVERIGUO)
    expect(arriba()).toEqual([DUDA])
    expect(confirmar()).toHaveTextContent('Intentar otra vez')
    expect(banda()).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
    await mandar()
    cerrada()
    expect(avisos()).toEqual([QUITADO])
  })

  it('no llegó y ya se había ido de la ficha: se lo dice un aviso', async () => {
    await abrirQuitar()
    guion = ['no-llega', 'no-llega']
    fireEvent.click(confirmar())
    await pasan(50)
    cleanup()
    hayLecturas = false
    await pasan(15_000)
    expect(avisos()).toEqual(['No sabemos si quedó lo último que hiciste en E-0142'])
  })

  it('🔴 hasta releer no se quita; si no se pudo, lo dice', async () => {
    await entrar(conDinero(enLaTerminal, { atTerminal: DESDE }))
    hayLecturas = false
    fireEvent.click(enLaBanda().getByRole('button', { name: 'Quitar' }))
    await pasan(10_000)
    expect(ventana().getByText('No pudimos actualizar este encargo: lo que ves puede ser de antes.')).toBeInTheDocument()
    expect(confirmar()).toBeDisabled()
  })

  it('🔴 lo pagaron, hubo un adicional y otra persona lo volvió a mandar: al quitarlo sí dice que se quitó', async () => {
    await abrirQuitar()
    pagan()
    ficha = conDinero(ficha, { agreed: 1300, remaining: 300, atTerminal: DESDE }, { version: 9, actions: ['TERMINAL_REMOVE'] })
    await pasan(5_100)
    await mandar()
    cerrada()
    expect(avisos()).toEqual([QUITADO])
  })

  it('🔴 no llegó y en eso lo pagaron: dice que se pagó, no que se quitó', async () => {
    await abrirQuitar()
    guion = ['no-llega', 'no-llega']
    pagan()
    await mandar(YA_AVERIGUO)
    cerrada()
    expect(avisos()).toEqual([PAGADO])
  })
})

describe('quien no puede quitarlo de la terminal', () => {
  const FALTA = 'Para quitarlo hace falta el permiso de cobrar. Pídeselo a tu gerente.'
  const sinQuitar = conDinero(enLaTerminal, { atTerminal: DESDE }, { actions: [] })

  it('🔴 la banda dice qué permiso falta, sin un botón que falle', async () => {
    sin.push('work-orders:collect')
    await entrar(sinQuitar)
    expect(banda()).toHaveTextContent(FALTA)
    expect(enLaBanda().queryByRole('button')).toBeNull()
  })

  it.each<[string, FichaVista]>([
    ['Perdonar lo que falta', listoYDebe],
    ['Cancelar encargo', conDosAbonos],
    ['Deshacer entrega', entregadoQueDebe],
  ])('🔴 «%s»: también adentro de la ventana', async (que, de) => {
    sin.push('work-orders:collect')
    await entrar(de)
    ficha = conDinero(ficha, { atTerminal: DESDE }, { actions: [] })
    tocar(que)
    await pasan(600)
    expect(arriba()).toEqual([`Ya está esperando en la terminal. ${FALTA}`])
    expect(ventana().queryByRole('button', { name: 'Quitar' })).toBeNull()
    expect(confirmar()).toBeDisabled()
  })
})

describe('el SERVIDOR lo niega porque espera en la terminal', () => {
  const NO: Paso = {
    status: 409,
    code: 'WORK_ORDER_AT_TERMINAL',
    message: 'Este encargo está esperando en la terminal. En Encargos, toca «Quitar» para cambiar lo recibido antes.',
  }
  const guardar = async () => {
    await entrar(sinCuenta)
    tocar('Recibido antes de usar Avoqado')
    await pasan(50)
    fireEvent.change(ventana().getByRole('textbox'), { target: { value: '200' } })
    guion = [NO]
  }
  it('🔴 lo dice sin su «En Encargos», que aquí sobra, y con «Quitar»', async () => {
    await guardar()
    mandado()
    await mandar()
    expect(arriba()).toEqual(['Está esperando en la terminal. Toca «Quitar» para hacer este cambio.Quitar'])
    expect(confirmar()).toBeDisabled()
  })
  it('🔴 y al releer ya no espera: dice que cambió, no se queda callado', async () => {
    await guardar()
    await mandar()
    expect(arriba()).toEqual(['Este encargo cambió mientras lo tenías abierto.'])
    expect(confirmar()).toBeEnabled()
    expect(ventana().getByRole('textbox')).toHaveValue('200')
  })
})

it('🔴 «Recibido antes de usar Avoqado» también dice que espera en la terminal, y desde ahí se quita', async () => {
  await entrar(sinCuenta)
  mandado()
  tocar('Recibido antes de usar Avoqado')
  await pasan(50)
  expect(arriba()).toEqual(['Está esperando en la terminal. Toca «Quitar» para hacer este cambio.Quitar'])
  fireEvent.click(boton('Quitar'))
  await pasan(50)
  expect(screen.getByRole('alertdialog', { name: '¿Quitar E-0142 de la terminal?' })).toBeInTheDocument()
})

// Con los avisos generales del panel puestos, como en la página. Va al final porque ya no se quitan.
describe('el aviso general de «no sabemos»', () => {
  beforeAll(() => avisarDeGuardados())
  beforeEach(() => aLaVista.clear())
  afterEach(() => [...aLaVista].forEach(a => a.onOpenChange?.(false)))
  const rojos = () => [...aLaVista].filter(a => a.variant === 'destructive').map(a => a.title)

  it('🔴 al mandarla: se queda mientras no se sepa, y se quita cuando la ventana dice que ya se pagó', async () => {
    await abrir()
    averigua = false
    hayLecturas = false
    guion = ['pierde']
    await mandar(15_000)
    expect(arriba()).toEqual([DUDA])
    expect(rojos()).toEqual([expect.stringMatching(/^No sabemos si tu cambio se guardó/)])
    pagan()
    hayLecturas = true
    void qc.refetchQueries({ queryKey: workOrderKeys.detail('v1', 'w1') })
    await pasan(50)
    diceQueYaSePago()
    expect(rojos()).toEqual([])
  })
})
