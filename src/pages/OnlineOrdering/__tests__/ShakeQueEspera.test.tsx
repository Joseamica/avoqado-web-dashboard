import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import esOnline from '@/locales/es/onlineOrdering.json'
import enOnline from '@/locales/en/onlineOrdering.json'

// hz:a5bfc2b4:D1 · «Por entregar» con pedidos pagados que esperan su hora (`?salidas=1`).
// `t` con los textos reales en español: lo que se prueba es lo que lee la persona.
const texto = (key: string, o?: Record<string, unknown>) => {
  const leer = (k: string) => k.split('.').reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], esOnline)
  const raw = leer(key) ?? leer(`${key}_${o?.count === 1 ? 'one' : 'other'}`)
  if (typeof raw !== 'string') return key
  return Object.entries(o ?? {}).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), raw)
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: texto, i18n: { language: 'es' } }) }))
// La zona del negocio (Tokio, UTC+9) no es la de la computadora: las horas salen del formateador real del panel.
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'Asia/Tokyo' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
const getSettings = vi.fn()
const getToPay = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/onlineOrdering.service')>()),
  getSettings: (...a: unknown[]) => getSettings(...a),
  getToPay: (...a: unknown[]) => getToPay(...a),
}))

import type { FolioOrder, ToPayResponse } from '@/types/onlineOrdering'
import { FolioSections } from '../components/FolioSections'

// Pinta la bandeja entera varias veces: con la máquina cargada, los 5 s de fábrica daban rojos falsos.
vi.setConfig({ testTimeout: 30_000 })

// «Ahora» del servidor: 22 dic, 00:10 en Tokio (21 dic, 15:10 UTC; en México es el 21 a las 9:10).
const SERVER = '2026-12-21T15:10:00.000Z'
const PAGADO = '2026-12-21T15:05:00.000Z' // hoy, 12:05 a.m.

const pagado = (orderId: string, over: Partial<FolioOrder> = {}): FolioOrder => ({
  orderId,
  onlineOrderId: `oo-${orderId}`,
  orderNumber: orderId.toUpperCase(),
  status: 'ACCEPTED',
  paymentMode: 'PAY_AT_PICKUP',
  customerName: 'Ana',
  customerPhone: null,
  note: null,
  createdAt: '2026-12-21T15:00:00.000Z',
  acceptDeadlineAt: null,
  estimatedReadyAt: null,
  total: 84,
  remaining: 0,
  paymentStatus: 'PAID',
  paidAt: PAGADO,
  needsPrint: false,
  items: [{ name: 'Licuado', quantity: 1, note: null, modifiers: [] }],
  requiresAcceptance: false,
  ...over,
})
/** Uno que espera: sale a las 8:45 a.m. de hoy para la clase que termina a las 9:00 a.m. (hora de Tokio). */
const espera = (orderId: string, over: Partial<FolioOrder> = {}) =>
  pagado(orderId, {
    esDeSalida: true,
    salida: { hora: '2026-12-22T00:00:00.000Z', clase: 'Yoga', sale: '2026-12-21T23:45:00.000Z' },
    ...over,
  })
const aLas = (sale: string, hora = '2026-12-22T00:00:00.000Z') => ({ salida: { hora, clase: 'Yoga', sale } })

const respuesta = (
  toDeliver: FolioOrder[],
  counts: Partial<ToPayResponse['counts']> = {},
  siguiente: string | null = null,
): ToPayResponse => ({
  serverTime: SERVER,
  enabled: true,
  requiresAcceptance: false,
  showTile: false,
  pollSeconds: 30,
  counts: { toPay: 0, toDeliver: toDeliver.length, ...counts },
  toPay: [],
  toDeliver,
  nextCursors: { toPay: null, toDeliver: siguiente },
  store: null,
})

const TITULO = 'Salen solos a su hora'
const VACIO = 'Cuando se cobre un folio en caja, aparece aquí para que lo marques listo y entregado.'
const pintar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <FolioSections venueId="venue-1" canAnswer canCancel canRefund busy={false} hidden={new Map()} onAct={vi.fn()} />
    </QueryClientProvider>,
  )
  return qc
}
const vista = async (r: ToPayResponse) => {
  getToPay.mockResolvedValue(r)
  const qc = pintar()
  await screen.findByRole('heading', { name: /^Por entregar/ })
  return qc
}
const grupo = () => document.querySelector<HTMLElement>('[data-tour="online-inbox-salen-solos"]')
/** Los folios de cada grupo, en el orden en que se ven. */
const folios = () => {
  const ids = (nodos: Iterable<Element>) => [...nodos].map(n => n.getAttribute('data-testid')!.replace('folio-', ''))
  const todos = [...document.querySelectorAll('[data-tour="online-inbox-toDeliver"] [data-testid^="folio-"]')]
  return { arriba: ids(todos.filter(n => !grupo()?.contains(n))), esperan: ids(todos.filter(n => !!grupo()?.contains(n))) }
}
const botones = (id: string) =>
  within(screen.getByTestId(`folio-${id}`))
    .queryAllByRole('button')
    .map(b => b.textContent)

beforeEach(() => {
  getSettings.mockReset()
  getToPay.mockReset()
  getSettings.mockResolvedValue({ requiresAcceptance: false })
})

describe('Bandeja · los dos grupos de «Por entregar»', () => {
  it('mezclados en dos páginas: arriba lo que ya toca, en su orden; abajo los que esperan, por su hora; cada número es el suyo', async () => {
    const p1 = respuesta(
      [espera('e9', aLas('2026-12-22T00:15:00.000Z')), pagado('n1'), espera('e7', aLas('2026-12-21T22:00:00.000Z'))],
      { toDeliver: 6, enEspera: 3 },
      'CUR1',
    )
    const p2 = respuesta([pagado('n2'), espera('e8', aLas('2026-12-21T23:00:00.000Z')), pagado('n3')], { toDeliver: 6, enEspera: 3 })
    getToPay.mockImplementation(async (_v: string, p?: { cursor?: string }) => (p?.cursor ? p2 : p1))
    pintar()

    expect(await screen.findByRole('heading', { name: 'Por entregar (3)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: `${TITULO} (3)` })).toBeInTheDocument()
    expect(folios()).toEqual({ arriba: ['n1'], esperan: ['e7', 'e9'] })
    expect(screen.getByText('Mostrando 1 de 3')).toBeInTheDocument()
    expect(within(grupo()!).getByText('Mostrando 2 de 3')).toBeInTheDocument()

    // Una sola lista en el SERVIDOR: un solo «Cargar más», que reparte lo que llega entre los dos grupos.
    await userEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    expect(getToPay).toHaveBeenLastCalledWith('venue-1', { section: 'toDeliver', cursor: 'CUR1' })
    await waitFor(() => expect(folios()).toEqual({ arriba: ['n1', 'n2', 'n3'], esperan: ['e7', 'e8', 'e9'] }))
    expect(screen.queryByText(/^Mostrando/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull()
  })

  it('los que esperan y no caben en la página se dicen: nunca se cortan en silencio', async () => {
    await vista(respuesta([pagado('n1')], { toDeliver: 3, enEspera: 2 }, 'CUR1'))
    expect(screen.getByRole('heading', { name: 'Por entregar (1)' })).toBeInTheDocument()
    expect(within(grupo()!).getByRole('heading', { name: `${TITULO} (2)` })).toBeInTheDocument()
    expect(within(grupo()!).getByText('Mostrando 0 de 2')).toBeInTheDocument()
  })

  it('si la primera página trae sólo de los que esperan, no dice que no hay nada por entregar: viene en la que sigue', async () => {
    const counts = { toDeliver: 2, enEspera: 1 }
    const p1 = respuesta([espera('e1')], counts, 'CUR1')
    const p2 = respuesta([pagado('n1')], counts)
    getToPay.mockImplementation(async (_v: string, p?: { cursor?: string }) => (p?.cursor ? p2 : p1))
    pintar()
    expect(await screen.findByRole('heading', { name: 'Por entregar (1)' })).toBeInTheDocument()
    expect(screen.getByText('Mostrando 0 de 1')).toBeInTheDocument()
    expect(screen.queryByText(VACIO)).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Cargar más' }))
    await waitFor(() => expect(folios()).toEqual({ arriba: ['n1'], esperan: ['e1'] }))
  })

  it('sin `enEspera` se cuentan los que se ven', async () => {
    await vista(respuesta([espera('e1'), pagado('n1')]))
    expect(screen.getByRole('heading', { name: 'Por entregar (1)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: `${TITULO} (1)` })).toBeInTheDocument()
    expect(folios()).toEqual({ arriba: ['n1'], esperan: ['e1'] })
  })

  it.each([
    ['un servidor viejo (sin `salida` ni `enEspera`)', {}, {}],
    ['ninguno espera', {}, { enEspera: 0 }],
    ['el de salida que ya se soltó (sin `salida`)', { esDeSalida: true as const }, { enEspera: 0 }],
  ])('%s: como hoy', async (_, over, counts) => {
    await vista(respuesta([pagado('n1', over), pagado('n2', { ...over, status: 'READY' })], counts))
    expect(screen.getByRole('heading', { name: 'Por entregar (2)' })).toBeInTheDocument()
    expect(folios()).toEqual({ arriba: ['n1', 'n2'], esperan: [] })
    expect(screen.queryByText(TITULO, { exact: false })).toBeNull()
    expect(screen.getByTestId('folio-n1')).toHaveTextContent('Pagado a las 12:05 a.m. · 1 producto')
    expect(botones('n1')).toEqual(['Listo', 'Entregado'])
    expect(botones('n2')).toEqual(['Entregado'])
  })

  it('espera el que trae `salida`, aunque no diga a qué hora sale: va con los suyos, sin prometer hora y sin botones', async () => {
    const sinHora = pagado('e1', { esDeSalida: true, salida: { hora: '2026-12-22T00:00:00.000Z', clase: 'Yoga' } })
    await vista(respuesta([sinHora, pagado('n1')], { enEspera: 1 }))
    expect(folios()).toEqual({ arriba: ['n1'], esperan: ['e1'] })
    expect(screen.getByRole('heading', { name: 'Por entregar (1)' })).toBeInTheDocument()
    expect(within(grupo()!).getByRole('heading', { name: `${TITULO} (1)` })).toBeInTheDocument()
    const card = screen.getByTestId('folio-e1')
    expect(card).toHaveTextContent('Pagado a las 12:05 a.m. · 1 producto')
    expect(card).toHaveTextContent('Para la salida de hoy, 9:00 a.m. · Yoga')
    expect(card).not.toHaveTextContent('sale sola')
    expect(botones('e1')).toEqual([])
    expect(botones('n1')).toEqual(['Listo', 'Entregado'])
  })

  it('a su hora sube con los demás y ya se puede marcar', async () => {
    const qc = await vista(respuesta([espera('e1')], { enEspera: 1 }))
    expect(screen.getByRole('heading', { name: 'Por entregar (0)' })).toBeInTheDocument()
    expect(screen.getByText(VACIO)).toBeInTheDocument()
    expect(botones('e1')).toEqual([])

    getToPay.mockResolvedValue(respuesta([pagado('e1', { esDeSalida: true })], { enEspera: 0 }))
    await qc.invalidateQueries()
    await waitFor(() => expect(folios()).toEqual({ arriba: ['e1'], esperan: [] }))
    expect(screen.getByRole('heading', { name: 'Por entregar (1)' })).toBeInTheDocument()
    expect(botones('e1')).toEqual(['Listo', 'Entregado'])
  })
})

describe('Bandeja · la tarjeta de uno que espera', () => {
  it.each([
    ['hoy', aLas('2026-12-21T23:45:00.000Z'), 'Pagado · sale sola a las 8:45 a.m.', 'Para la salida de hoy, 9:00 a.m. · Yoga'],
    [
      'mañana',
      aLas('2026-12-22T23:45:00.000Z', '2026-12-23T00:00:00.000Z'),
      'Pagado · sale sola el 23 dic, 8:45 a.m.',
      'Para la salida de mañana, 9:00 a.m. · Yoga',
    ],
    [
      'hoy, para una clase que termina pasada la medianoche',
      aLas('2026-12-22T14:50:00.000Z', '2026-12-22T15:05:00.000Z'),
      'Pagado · sale sola a las 11:50 p.m.',
      'Para la salida de mañana, 12:05 a.m. · Yoga',
    ],
  ])('sale %s: dice cuándo y para qué clase, en la zona del negocio', async (_, over, cuando, salida) => {
    await vista(respuesta([espera('e1', over)], { enEspera: 1 }))
    const card = within(grupo()!).getByTestId('folio-e1')
    expect(card).toHaveTextContent(`${cuando} · 1 producto`)
    expect(within(card).getByText(salida)).toBeInTheDocument()
    expect(card).toHaveTextContent('E1Ana$84.00')
    expect(card).toHaveTextContent('1× Licuado')
    expect(card).not.toHaveTextContent('Pagado a las')
  })

  it('su nota se lee completa, con los avisos delante', async () => {
    const note = 'Clase cancelada: confirma antes de preparar · Tiene devolución: revisa qué se prepara · Sin azúcar'
    await vista(respuesta([espera('e1', { note })], { enEspera: 1 }))
    expect(within(screen.getByTestId('folio-e1')).getByText(note)).toBeInTheDocument()
    // Con una devolución en parte sigue saliendo a su hora.
    expect(screen.getByTestId('folio-e1')).toHaveTextContent('Pagado · sale sola a las 8:45 a.m.')
    expect(botones('e1')).toEqual([])
  })

  it('pagado con tarjeta: ni «Listo», ni «Entregado», ni «Cancelar y reembolsar» mientras espera', async () => {
    const tarjeta: Partial<FolioOrder> = {
      paymentMode: 'CARD_ONLINE',
      card: { status: 'CAPTURED', amount: 84, capturedAmount: 84, authorizedAt: PAGADO, capturedAt: PAGADO },
    }
    await vista(respuesta([espera('e1', tarjeta), pagado('n1', tarjeta)], { enEspera: 1 }))
    expect(botones('n1')).toEqual(['Listo', 'Entregado', 'Cancelar y reembolsar'])
    expect(botones('e1')).toEqual([])
  })

  it('devuelto mientras espera: dice «Reembolsado» en su lugar, sin prometer que sale y sin mover los números', async () => {
    // El SERVIDOR lo cierra en ≤ 30 s; mientras, llega con `refundedAt`, sin `sale`, y sigue contado en `enEspera`.
    const devuelto = espera('e1', { refundedAt: SERVER, salida: { hora: '2026-12-22T00:00:00.000Z', clase: 'Yoga' } })
    await vista(respuesta([devuelto, espera('e2')], { enEspera: 2 }))
    expect(screen.getByRole('heading', { name: 'Por entregar (0)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: `${TITULO} (2)` })).toBeInTheDocument()
    expect(folios()).toEqual({ arriba: [], esperan: ['e2', 'e1'] })
    expect(screen.queryByText(/^Mostrando/)).toBeNull()
    const card = screen.getByTestId('folio-e1')
    expect(card).toHaveTextContent('Reembolsado')
    expect(card).toHaveTextContent('Pagado a las 12:05 a.m. · 1 producto')
    expect(card).not.toHaveTextContent('sale sola')
    expect(botones('e1')).toEqual([])
  })

  it('con la devolución en camino gana «Reembolsando…», aunque traiga su hora', async () => {
    await vista(respuesta([espera('e1', { refundRequestedAt: SERVER })], { enEspera: 1 }))
    const card = within(grupo()!).getByTestId('folio-e1')
    expect(card).toHaveTextContent('Reembolsando…')
    expect(card).not.toHaveTextContent('sale sola')
    expect(botones('e1')).toEqual([])
  })

  it('en «Por pagar» todo sigue igual: sin pagar no se promete que sale', async () => {
    const porPagar = espera('p1', { status: 'PENDING_ACCEPTANCE', remaining: 84, paymentStatus: 'PENDING', paidAt: null })
    await vista({ ...respuesta([]), counts: { toPay: 1, toDeliver: 0, enEspera: 0 }, toPay: [porPagar] })
    const card = screen.getByTestId('folio-p1')
    expect(card).toHaveTextContent('Pidió 12:00 a.m. · 1 producto')
    expect(within(card).getByText('Para la salida de hoy, 9:00 a.m. · Yoga')).toBeInTheDocument()
    expect(card).not.toHaveTextContent('sale sola')
    expect(screen.queryByText(TITULO, { exact: false })).toBeNull()
  })

  it('los textos nuevos existen en es y en', () => {
    expect(esOnline.folio.sections).toHaveProperty('salenSolos', TITULO)
    expect(Object.keys(enOnline.folio.sections).sort()).toEqual(Object.keys(esOnline.folio.sections).sort())
    // Con los mismos huecos: si el inglés perdiera `{{time}}`, la tarjeta dejaría de decir la hora sin que nada avise.
    const huecos = (s: string) => s.match(/\{\{\w+\}\}/g)?.sort()
    expect(huecos(esOnline.folio.saleSolaAt)).toEqual(['{{time}}'])
    expect(huecos(esOnline.folio.saleSolaOn)).toEqual(['{{date}}', '{{time}}'])
    for (const k of ['saleSolaAt', 'saleSolaOn'] as const) expect(huecos(enOnline.folio[k])).toEqual(huecos(esOnline.folio[k]))
  })
})
