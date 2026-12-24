import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import esOnline from '@/locales/es/onlineOrdering.json'
import enOnline from '@/locales/en/onlineOrdering.json'

// En jsdom esta pantalla roza los 5 s por prueba con la máquina cargada: el tiempo de fábrica da rojos falsos.
vi.setConfig({ testTimeout: 30_000 })

// `t` con los textos reales en español: lo que se prueba es lo que lee la persona.
const texto = (key: string, o?: Record<string, unknown>) => {
  const leer = (k: string) => k.split('.').reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], esOnline)
  const raw = leer(key) ?? leer(`${key}_${o?.count === 1 ? 'one' : 'other'}`)
  if (typeof raw !== 'string') return key
  return Object.entries(o ?? {}).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), raw)
}
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: texto, i18n: { language: 'es' } }) }))
// La zona del negocio (Tokio, UTC+9) no es la de la computadora: las fechas salen del formateador real del panel.
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'Asia/Tokyo' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue-1', venueSlug: 'negocio', fullBasePath: '/venues/negocio' }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true, role: 'ADMIN' }) }))
vi.mock('@/pages/Reservations/components/OperatingHoursEditor', () => ({ OperatingHoursEditor: () => null }))
vi.mock('qrcode.react', () => ({ QRCodeCanvas: () => null }))
const getSettings = vi.fn()
const updateSettings = vi.fn()
const getToPay = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/onlineOrdering.service')>()),
  getSettings: (...a: unknown[]) => getSettings(...a),
  updateSettings: (...a: unknown[]) => updateSettings(...a),
  getToPay: (...a: unknown[]) => getToPay(...a),
}))

import type { FolioOrder, GuardadoParaCaja, ToPayResponse } from '@/types/onlineOrdering'
import { AlLlegarSection } from '../components/AlLlegarSection'
import { FolioSections } from '../components/FolioSections'
import { OrderCard } from '../components/OrderCard'
import { SettingsTab } from '../components/SettingsTab'

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

const AVISO = 'Tus clientas todavía no lo ven: actualiza la terminal o el POS y ábrelo una vez con alguien que pueda cobrar.'

const ajustes = (over: Record<string, unknown> = {}) => ({
  enabled: false,
  minOrderAmount: 50,
  defaultPrepMinutes: 20,
  acceptsPayAtPickup: true,
  acceptsCardOnline: false,
  card: { enabled: false, merchantStatus: 'NOT_CONNECTED' },
  manualPause: false,
  pausedUntil: null,
  hours: null,
  lastInboxPollAt: null,
  store: { status: 'DISABLED', reason: 'NOT_ENABLED', pausedUntil: null, manualPause: false },
  requirements: { address: true, phone: true, privacyNotice: true },
  requiresAcceptance: false,
  prepareOnArrival: true,
  bebidasPorSalida: 6,
  ...over,
})

describe('Ajustes · aviso bajo «Bebidas por salida»', () => {
  let qc: QueryClient
  beforeEach(() => {
    getSettings.mockReset()
    updateSettings.mockReset()
    getToPay.mockReset()
    getToPay.mockResolvedValue({
      counts: { toPay: 0, toDeliver: 0 },
      toPay: [],
      toDeliver: [],
      nextCursors: { toPay: null, toDeliver: null },
    })
  })
  const abrir = async (over: Record<string, unknown>) => {
    getSettings.mockResolvedValue(ajustes(over))
    qc = client()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SettingsTab />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByLabelText(esOnline.settings.minOrder)).not.toHaveValue(null))
  }
  const releer = () => qc.invalidateQueries()
  const campo = () => screen.queryByLabelText('Bebidas por salida')
  const guardar = () => userEvent.click(screen.getByRole('button', { name: esOnline.settings.save }))

  it('sin caja capaz: se dice bajo el campo, sin tocar su valor ni frenar el guardado', async () => {
    await abrir({ salidas: { cajaCapaz: false } })
    expect(screen.getByText(AVISO)).toHaveAttribute('role', 'status')
    expect(campo()).toHaveValue(6)
    updateSettings.mockResolvedValue(ajustes({ bebidasPorSalida: 10, salidas: { cajaCapaz: false } }))
    fireEvent.change(campo()!, { target: { value: '10' } })
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { bebidasPorSalida: 10 }))
  })

  it.each([
    ['con caja capaz', { salidas: { cajaCapaz: true } }],
    ['un servidor viejo (sin `salidas`)', {}],
  ])('%s: no sale', async (_, over) => {
    await abrir(over)
    expect(campo()).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('sin clases no salen el campo ni el aviso, y guardar otro ajuste no manda las bebidas', async () => {
    await abrir({ salidas: { cajaCapaz: false, hayClases: false } })
    expect(campo()).toBeNull()
    expect(screen.queryByText(AVISO)).toBeNull()
    updateSettings.mockResolvedValue(ajustes({ minOrderAmount: 80, salidas: { cajaCapaz: false, hayClases: false } }))
    fireEvent.change(screen.getByLabelText(esOnline.settings.minOrder), { target: { value: '80' } })
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
  })

  it('si las clases se van con las bebidas a medio editar, «Guardar» no las manda', async () => {
    await abrir({ salidas: { cajaCapaz: true, hayClases: true } })
    fireEvent.change(campo()!, { target: { value: '10' } })
    getSettings.mockResolvedValue(ajustes({ salidas: { cajaCapaz: true, hayClases: false } }))
    await releer()
    await waitFor(() => expect(campo()).toBeNull())
    updateSettings.mockResolvedValue(ajustes({ minOrderAmount: 80, salidas: { cajaCapaz: true, hayClases: false } }))
    fireEvent.change(screen.getByLabelText(esOnline.settings.minOrder), { target: { value: '80' } })
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
  })

  it('con clases: el campo y el aviso, como siempre', async () => {
    await abrir({ salidas: { cajaCapaz: false, hayClases: true } })
    expect(campo()).toHaveValue(6)
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })

  it('sin el campo a la vista no sale', async () => {
    await abrir({ prepareOnArrival: false, salidas: { cajaCapaz: false } })
    expect(campo()).toBeNull()
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('desaparece con la siguiente lectura de los ajustes', async () => {
    await abrir({ salidas: { cajaCapaz: false } })
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    getSettings.mockResolvedValue(ajustes({ salidas: { cajaCapaz: true } }))
    await releer()
    await waitFor(() => expect(screen.queryByText(AVISO)).toBeNull())
  })

  it('con «Prendido, pero hoy no se ofrece…» a la vista no se repite', async () => {
    await abrir({ alLlegarBloqueo: 'NO_AL_LLEGAR_DEVICE', salidas: { cajaCapaz: false } })
    expect(screen.getByText(esOnline.settings.alLlegar.offNow)).toBeInTheDocument()
    expect(campo()).toBeInTheDocument()
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('con «Ninguna caja puede recibir…» a la vista no se repite', async () => {
    await abrir({ prepareOnArrival: false, salidas: { cajaCapaz: false } })
    updateSettings.mockRejectedValue({ response: { status: 409, data: { code: 'NO_AL_LLEGAR_DEVICE' } } })
    await userEvent.click(screen.getByRole('switch', { name: esOnline.settings.alLlegar.label }))
    expect(screen.getByText(AVISO)).toBeInTheDocument()
    await guardar()
    await screen.findByText(esOnline.settings.alLlegar.blocked)
    // El rechazo apaga el interruptor y con él se va el campo: los dos avisos nunca salen juntos.
    expect(campo()).toBeNull()
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('el texto nuevo existe en es y en', () => {
    expect(esOnline.settings.bebidasPorSalida.cajaSinActualizar).toBe(AVISO)
    expect(enOnline.settings.bebidasPorSalida.cajaSinActualizar).toBeTruthy()
  })
})

// «Ahora» del servidor: 22 dic, 00:10 en Tokio (21 dic, 15:10 UTC; en México es el 21 a las 9:10).
const SERVER = '2026-12-21T15:10:00.000Z'
const respuesta = (over: Partial<ToPayResponse>): ToPayResponse => ({
  serverTime: SERVER,
  enabled: true,
  requiresAcceptance: false,
  showTile: false,
  pollSeconds: 30,
  counts: { toPay: 0, toDeliver: 0 },
  toPay: [],
  toDeliver: [],
  nextCursors: { toPay: null, toDeliver: null },
  store: null,
  ...over,
})

describe('Bandeja · nota de «Se prepara al llegar»', () => {
  const SALIDA = 'Los pidieron para cuando termine su clase: se cobran cuando pasan por la caja y salen solos a su hora.'
  const guardado = (id: string, over: Partial<GuardadoParaCaja> = {}): GuardadoParaCaja => ({
    guardadoId: id,
    folio: id,
    customerName: 'Ana',
    total: 84,
    lines: [{ name: 'Licuado', quantity: 1 }],
    valeHasta: '2026-12-21T17:00:00.000Z',
    abrimos: null,
    createdAt: SERVER,
    desenlace: null,
    ...over,
  })
  const conSalida = guardado('s', { salida: { hora: '2026-12-21T16:00:00.000Z', clase: 'Yoga' } })
  const vista = (alLlegar: GuardadoParaCaja[]) =>
    render(
      <QueryClientProvider client={client()}>
        <AlLlegarSection venueId="venue-1" data={respuesta({ alLlegar })} />
      </QueryClientProvider>,
    )

  it.each([
    ['sólo pedidos de siempre (o un servidor viejo)', [guardado('a')], true, false],
    ['sólo pedidos de salida', [conSalida], false, true],
    ['de los dos', [guardado('a'), conSalida], true, true],
  ])('%s', (_, lista, deSiempre, deSalida) => {
    vista(lista)
    expect(!!screen.queryByText(esOnline.alLlegar.help)).toBe(deSiempre)
    expect(!!screen.queryByText(SALIDA)).toBe(deSalida)
  })

  it('el texto nuevo existe en es y en', () => {
    expect(esOnline.alLlegar.helpSalida).toBe(SALIDA)
    expect(enOnline.alLlegar.helpSalida).toBeTruthy()
  })
})

describe('Bandeja · un pedido de salida de otro día dice el día', () => {
  const folio = (over: Partial<FolioOrder>): FolioOrder => ({
    orderId: 'o1',
    onlineOrderId: 'oo1',
    orderNumber: 'AB123',
    status: 'ACCEPTED',
    paymentMode: 'PAY_AT_PICKUP',
    customerName: 'Ana',
    customerPhone: null,
    note: null,
    // 21 dic, 20:15 en Tokio: el día anterior al del servidor (en UTC los dos caen el 21).
    createdAt: '2026-12-21T11:15:00.000Z',
    acceptDeadlineAt: null,
    estimatedReadyAt: null,
    total: 84,
    remaining: 84,
    paymentStatus: 'PENDING',
    needsPrint: false,
    items: [{ name: 'Licuado', quantity: 1, note: null, modifiers: [] }],
    requiresAcceptance: false,
    ...over,
  })
  const vista = async (section: 'toPay' | 'toDeliver', over: Partial<FolioOrder>) => {
    getSettings.mockResolvedValue({ requiresAcceptance: false })
    getToPay.mockResolvedValue(respuesta({ counts: { toPay: 1, toDeliver: 1 }, [section]: [folio(over)] }))
    render(
      <QueryClientProvider client={client()}>
        <FolioSections venueId="venue-1" canAnswer canCancel busy={false} hidden={new Map()} onAct={vi.fn()} />
      </QueryClientProvider>,
    )
    return await screen.findByTestId('folio-o1')
  }
  const pagado = { remaining: 0, paidAt: '2026-12-21T11:15:00.000Z' }

  it.each([
    ['de ayer y de salida', 'toPay', { esDeSalida: true }, 'Pidió el 21 dic, 8:15 p.m.'],
    ['de ayer sin salida (o servidor viejo)', 'toPay', {}, 'Pidió 8:15 p.m.'],
    // 22 dic, 00:05 en Tokio: hoy en el negocio, aunque en UTC (y en México) sea «ayer» u otra hora.
    ['de hoy y de salida', 'toPay', { esDeSalida: true, createdAt: '2026-12-21T15:05:00.000Z' }, 'Pidió 12:05 a.m.'],
    ['pagado ayer y de salida', 'toDeliver', { ...pagado, esDeSalida: true }, 'Pagado el 21 dic, 8:15 p.m.'],
    ['pagado ayer sin salida', 'toDeliver', pagado, 'Pagado a las 8:15 p.m.'],
    ['pagado hoy y de salida', 'toDeliver', { ...pagado, esDeSalida: true, paidAt: '2026-12-21T15:05:00.000Z' }, 'Pagado a las 12:05 a.m.'],
    ['por entregar sin hora de pago, de ayer y de salida', 'toDeliver', { remaining: 0, esDeSalida: true }, 'Pidió el 21 dic, 8:15 p.m.'],
  ] as const)('%s', async (_, section, over, linea) => {
    expect(await vista(section, over)).toHaveTextContent(`${linea} · 1 producto`)
  })

  // hz:be9ff982:D1: la tarjeta de «Pagados en espera» y «Últimas 24 horas», contra la hora del SERVIDOR y en la zona del negocio.
  it.each([
    ['de ayer en el negocio, aunque en UTC sea hoy', '2026-12-21T11:15:00.000Z', '21 dic, 8:15 p.m.'],
    ['de hoy en el negocio', '2026-12-21T15:05:00.000Z', '12:05 a.m.'],
  ])('la tarjeta de un pedido %s', (_, createdAt, texto) => {
    const skewMs = Date.parse(SERVER) - Date.now()
    render(<OrderCard order={folio({ createdAt })} skewMs={skewMs} canAnswer canCancel busy={false} onAction={vi.fn()} />)
    expect(screen.getByText(texto)).toBeInTheDocument()
  })

  it('«Vence a las…»/«Vence en…» no cambia: un pedido normal lo sigue diciendo', async () => {
    const card = await vista('toPay', { acceptDeadlineAt: '2026-12-21T15:30:00.000Z' })
    expect(card).toHaveTextContent('Vence en 20 min')
  })

  it('los textos nuevos existen en es y en', () => {
    expect(Object.keys(enOnline.folio).sort()).toEqual(Object.keys(esOnline.folio).sort())
    expect(esOnline.folio).toHaveProperty('orderedOn')
    expect(esOnline.folio).toHaveProperty('paidOn')
  })
})
