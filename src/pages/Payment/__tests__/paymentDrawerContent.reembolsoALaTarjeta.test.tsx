/**
 * hz:866db0a4:D5 · El detalle de un cobro de liga con Stripe: «Reembolso en camino» (sin dejar hacer otro), el que regresó el banco con
 * «¿Cómo se lo vas a devolver?», y cómo terminó cada uno. Con la ventana de verdad y un SERVIDOR fingido que cumple el contrato (llave, lista que
 * se vio, uno a la vez): así se cuenta cuánto dinero salió.
 */
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import commonEs from '@/locales/es/common.json'
import paymentEs from '@/locales/es/payment.json'
import { olvidarDudas } from '@/pages/OnlineOrdering/lib/devolucionEnDuda'
import type { CardRefund } from '@/types/onlineOrdering'

const toast = vi.hoisted(() => vi.fn())
const s = vi.hoisted(() => ({
  cardRefund: true,
  puede: true,
  enEfectivo: true,
  refunds: [] as any[],
  tarjeta: [] as any[],
  llaves: new Map<string, { sig: string; data: any }>(),
  /** En qué queda el siguiente envío a la tarjeta. */
  siguiente: 'RECORDED',
  perderRespuesta: false,
  posts: [] as Array<{ url: string; body: any }>,
  lecturasDelPago: 0,
  yaLoCerroOtra: false,
  errorAlResolver: null as null | { status: number; code: string; message: string },
  /** Con valor, la lectura de los reembolsos espera a esta promesa. */
  lento: null as null | Promise<void>,
}))
const rechazo = (status: number, code: string, message: string) =>
  Object.assign(new Error(code), { response: { status, data: { code, message } } })
const anotar = (pesos: number, id: string) =>
  s.refunds.unshift({
    id,
    status: 'COMPLETED',
    amount: -pesos,
    saleAmount: -pesos,
    tipAmount: 0,
    method: 'CREDIT_CARD',
    createdAt: '2026-12-25T18:30:00Z',
  })

vi.mock('@/api', () => ({
  default: {
    get: async (url: string, config?: { timeout?: number }) => {
      if (url.endsWith('/refunds')) {
        await Promise.race([
          s.lento,
          ...(s.lento && config?.timeout
            ? [new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })), config.timeout))]
            : []),
        ])
        return { data: { data: [...s.refunds], devolucionesDelFolio: s.refunds.map(r => r.id) } }
      }
      if (url.endsWith('/receipts')) return { data: [] }
      s.lecturasDelPago += 1
      return {
        data: {
          id: 'p1',
          type: 'REGULAR',
          amount: '1200.00',
          tipAmount: '0',
          method: 'CREDIT_CARD',
          source: 'PAYMENT_LINK',
          last4: '1234',
          createdAt: '2026-12-25T18:00:00Z',
          ecommerceMerchant: { provider: { code: 'STRIPE_CONNECT' } },
          ...(s.cardRefund && { cardRefund: { available: true, last4: '1234', refunds: [...s.tarjeta] } }),
        },
      }
    },
    post: async (url: string, body: any) => {
      s.posts.push({ url, body })
      if (url.endsWith('/resolve')) {
        if (s.errorAlResolver) throw rechazo(s.errorAlResolver.status, s.errorAlResolver.code, s.errorAlResolver.message)
        const fila = s.tarjeta.find(f => url.includes(`/card-refunds/${f.id}/`))
        s.tarjeta = s.tarjeta.map(f =>
          f === fila
            ? { ...f, status: 'RESOLVED', reversal: { ...f.reversal, resolvedMethod: body.method, resolvedAt: '2026-12-26T18:00:00Z' } }
            : f,
        )
        return { data: { success: true, data: { status: 'RESOLVED', replay: s.yaLoCerroOtra } } }
      }
      const { idempotencyKey, devolucionesVistas, devolucionesDelFolioVistas, ...lo } = body
      const llave = `${url}:${idempotencyKey}`
      const previa = s.llaves.get(llave)
      if (previa) {
        if (previa.sig !== JSON.stringify(lo)) throw rechazo(409, 'IDEMPOTENCY_KEY_REUSED', 'La llave ya es de otro reembolso')
        return { data: { success: true, data: { ...previa.data, replay: true } } }
      }
      if (s.tarjeta.some(f => ['REQUESTED', 'SENDING', 'PENDING', 'SUCCEEDED'].includes(f.status)))
        throw rechazo(409, 'CARD_REFUND_IN_PROGRESS', 'Ya hay un reembolso de $500.00 en camino a su tarjeta.')
      if (
        [...(devolucionesVistas ?? devolucionesDelFolioVistas)].sort().join() !==
        s.refunds
          .map(r => r.id)
          .sort()
          .join()
      )
        throw rechazo(409, 'PACK_NEW_REFUND', 'Mientras capturabas se registró otra devolución: revísala.')
      const n = s.llaves.size + 1
      const aTarjeta = url.endsWith('/card-refund')
      const estado = aTarjeta ? s.siguiente : 'RECORDED'
      if (aTarjeta) s.tarjeta.unshift(fila(`cr${n}`, estado, (lo.amount / 100).toFixed(2)))
      if (estado === 'RECORDED') anotar(lo.amount / 100, `r${n}`)
      const data = { status: estado, cardRefundStatus: estado, cardRefundId: `cr${n}`, refundId: null, replay: false }
      s.llaves.set(llave, { sig: JSON.stringify(lo), data })
      if (s.perderRespuesta) {
        s.perderRespuesta = false
        throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
      }
      return { data: { success: true, data } }
    },
  },
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Estética' }, fullBasePath: '/venues/estetica' }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (p: string) => (p === 'payments:refund' ? s.puede : p !== 'payments:refund-to-cash' || s.enEfectivo),
    isLoading: false,
  }),
}))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns), i18n }) }
})

import { PaymentDrawerContent } from '../PaymentDrawerContent'

const HACE_POCO = () => new Date().toISOString()
const fila = (id: string, status: string, amount: string, reversal: Partial<NonNullable<CardRefund['reversal']>> | null = null) => ({
  id,
  status,
  amount,
  reason: 'OTHER',
  note: null,
  stripeRefundId: null,
  refundPaymentId: null,
  feeRefunded: null,
  createdAt: HACE_POCO(),
  reversal: reversal && {
    failureReason: null,
    detectedAt: HACE_POCO(),
    resolvedMethod: null,
    resolvedAt: null,
    resolvedNote: null,
    ...reversal,
  },
})

/** La lista de Pagos y sus tarjetas, como las lee `Payments.tsx`: cuántas veces se leyeron. */
const listas = { infinita: 0, resumen: 0 }
function Lista() {
  useQuery({ queryKey: ['payments-infinite', 'v1', {}], queryFn: async () => ++listas.infinita })
  useQuery({ queryKey: ['payments-summary', 'v1', {}], queryFn: async () => ++listas.resumen })
  return null
}

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const vista = render(
    <QueryClientProvider client={client}>
      <Lista />
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), client, ...vista }
}
type User = ReturnType<typeof userEvent.setup>

const itemDeReembolso = async (user: User) => {
  await screen.findByText('$1,200.00 pagado')
  const menus = screen.getAllByRole('button').filter(b => b.getAttribute('aria-haspopup') === 'menu')
  await user.click(menus[0])
  return screen.findByRole('menuitem', { name: 'Emitir reembolso' })
}
async function abrirVentana(user: User) {
  const item = await itemDeReembolso(user)
  await waitFor(() => expect(item).not.toHaveAttribute('aria-disabled'))
  await user.click(item)
  return screen.findByRole('dialog', { name: 'Emitir reembolso' })
}
async function llenar(user: User, monto = '500') {
  const campo = screen.getByRole('textbox')
  await user.clear(campo)
  await user.type(campo, monto)
  await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
}
const tocar = (user: User, name: string) => user.click(screen.getByRole('button', { name }))
/** Reembolsos que de verdad se hicieron: a la tarjeta o anotados. */
const hechos = () => s.llaves.size

describe('PaymentDrawerContent — reembolso a la tarjeta', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'es', resources: { es: { payment: paymentEs, common: commonEs } }, interpolation: { escapeValue: false } })
  })
  afterAll(() => {
    vi.useRealTimers()
  })
  beforeEach(() => {
    olvidarDudas()
    toast.mockReset()
    Object.assign(s, {
      cardRefund: true,
      puede: true,
      enEfectivo: true,
      refunds: [],
      tarjeta: [],
      siguiente: 'RECORDED',
      perderRespuesta: false,
      posts: [],
      lecturasDelPago: 0,
      yaLoCerroOtra: false,
      errorAlResolver: null,
      lento: null,
    })
    s.llaves.clear()
    Object.assign(listas, { infinita: 0, resumen: 0 })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('🔴 tras reembolsar, el detalle y la lista de Pagos cambian sin recargar', async () => {
    const { user } = montar()
    await abrirVentana(user)
    const antes = { ...listas }
    await llenar(user)
    await tocar(user, 'Reembolsar $500.00')
    expect(await screen.findByText('$500.00 reembolsado')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(listas.infinita).toBeGreaterThan(antes.infinita))
    expect(listas.resumen).toBeGreaterThan(antes.resumen)
  })

  it('🔴 uno y luego el resto: el segundo lleva el primero en lo que se vio', async () => {
    const { user } = montar()
    await abrirVentana(user)
    await llenar(user)
    await tocar(user, 'Reembolsar $500.00')
    await screen.findByText('$500.00 reembolsado')
    await abrirVentana(user)
    await llenar(user, '700')
    await tocar(user, 'Reembolsar $700.00')
    await screen.findByText('$700.00 reembolsado')
    expect(s.posts[1].body.devolucionesVistas).toEqual(['r1'])
    expect(hechos()).toBe(2)
  })

  it('🔴 en camino: lo dice, pide no darlo por otro lado y no deja hacer otro', async () => {
    s.siguiente = 'PENDING'
    const { user } = montar()
    await abrirVentana(user)
    await llenar(user)
    await tocar(user, 'Reembolsar $500.00')

    const aviso = await screen.findByText('Reembolso en camino: $500.00')
    expect(aviso.closest('[role="status"]')).toHaveTextContent(
      'Stripe lo está procesando. Si a tu cuenta de Stripe le falta saldo, sale solo cuando entren más ventas. No se lo des por otro lado: le llegaría dos veces. Si no sale, te avisamos y podrás devolverlo de otra forma.',
    )
    expect(await itemDeReembolso(user)).toHaveAttribute('aria-disabled', 'true')
  })

  it('🔴 en camino se actualiza solo: al terminar sale el reembolso y la lista de Pagos se relee; después ya no pregunta', async () => {
    s.tarjeta = [fila('cr1', 'PENDING', '500.00')]
    vi.useFakeTimers({ shouldAdvanceTime: true })
    montar()
    await screen.findByText('Reembolso en camino: $500.00')
    const antes = listas.infinita
    s.tarjeta = [fila('cr1', 'RECORDED', '500.00')]
    anotar(500, 'r1')
    await act(() => vi.advanceTimersByTimeAsync(6_000))
    expect(await screen.findByText('$500.00 reembolsado')).toBeInTheDocument()
    expect(screen.queryByText('Reembolso en camino: $500.00')).not.toBeInTheDocument()
    await waitFor(() => expect(listas.infinita).toBeGreaterThan(antes))
    const lecturas = s.lecturasDelPago
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(s.lecturasDelPago).toBe(lecturas)
  })

  it('🔴 uno en camino de hace rato (puede tardar días) pregunta una vez por minuto, no cada 5 segundos', async () => {
    s.tarjeta = [{ ...fila('cr1', 'PENDING', '500.00'), createdAt: '2026-12-01T18:00:00Z' }]
    vi.useFakeTimers({ shouldAdvanceTime: true })
    montar()
    await screen.findByText('Reembolso en camino: $500.00')
    const lecturas = s.lecturasDelPago
    await act(() => vi.advanceTimersByTimeAsync(50_000))
    expect(s.lecturasDelPago).toBe(lecturas)
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(s.lecturasDelPago).toBe(lecturas + 1)
  })

  describe('nunca dos veces, con el SERVIDOR del contrato', () => {
    it.each(['RECORDED', 'PENDING'])('🔴 respuesta perdida (%s), cerrar, reabrir e intentar lo mismo: sale una sola vez', async estado => {
      s.siguiente = estado
      s.perderRespuesta = true
      const { user, unmount } = montar()
      await abrirVentana(user)
      await llenar(user)
      await tocar(user, 'Reembolsar $500.00')
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reembolso sin confirmar' })))
      unmount()
      if (estado === 'PENDING') {
        // En camino el detalle ni siquiera deja abrir la ventana; en cuanto termina, sí.
        s.tarjeta = [{ ...s.tarjeta[0], status: 'RECORDED' }]
        anotar(500, 'r1')
      }
      const otra = montar()
      await abrirVentana(otra.user)
      await llenar(otra.user)
      await tocar(otra.user, 'Reembolsar $500.00')
      await waitFor(() =>
        expect(toast).toHaveBeenLastCalledWith(
          expect.objectContaining({ description: 'Ese reembolso ya se había mandado; no se mandó otro.' }),
        ),
      )
      expect(hechos()).toBe(1)
    })

    it('🔴 respuesta perdida y cambiar a «Sólo anotarlo»: no se anota encima', async () => {
      s.perderRespuesta = true
      const { user } = montar()
      await abrirVentana(user)
      await llenar(user)
      await tocar(user, 'Reembolsar $500.00')
      await waitFor(() => expect(toast).toHaveBeenCalled())
      await user.click(screen.getByRole('radio', { name: /^Sólo anotarlo/ }))
      await tocar(user, 'Anotar reembolso de $500.00')
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(hechos()).toBe(1)
      expect(await screen.findByText('$500.00 reembolsado')).toBeInTheDocument()
    })
  })

  describe('el banco lo regresó', () => {
    it.each([
      [
        'Efectivo',
        'CASH',
        'Antes de darle el dinero: ¿registras que le devuelves $500.00 en efectivo? Si tu caja está abierta, sale de esa caja. No se puede deshacer.',
        'en efectivo',
        'Registrado: ahora sí, dale $500.00 al cliente',
      ],
      [
        'Transferencia',
        'BANK_TRANSFER',
        'Antes de transferirle: ¿registras que le devuelves $500.00 por transferencia? No se puede deshacer.',
        'por transferencia',
        'Registrado: ahora sí, transfiérele $500.00 al cliente',
      ],
      [
        'Ya lo hice en mi Stripe',
        'STRIPE',
        '¿Ya le reembolsaste $500.00 desde tu cuenta de Stripe? Queda registrado y no se puede deshacer.',
        'desde tu cuenta de Stripe',
        'Quedó registrado que se lo devolviste en tu Stripe',
      ],
    ])('🔴 «%s»: se registra antes de darle el dinero, se cierra y dice cómo terminó', async (boton, method, pregunta, como, listo) => {
      s.tarjeta = [fila('cr1', 'REVERSED', '500.00', {})]
      anotar(500, 'r1')
      const { user } = montar()
      const aviso = (await screen.findByText('El banco regresó el reembolso de $500.00')).closest('[role="alert"]') as HTMLElement
      expect(aviso).toHaveTextContent('A tu cliente no le llegó el dinero. Regístralo aquí antes de devolvérselo de otra forma.')
      await user.click(within(aviso).getByRole('button', { name: boton }))
      expect(s.posts).toHaveLength(0)
      expect(aviso).toHaveTextContent(pregunta)
      const si = within(aviso).getByRole('button', { name: 'Sí, registrar' })
      act(() => {
        si.click()
        si.click()
      })
      expect(
        await screen.findByText(new RegExp(`El banco regresó el reembolso de \\$500.00 y se lo devolviste ${como}`)),
      ).toBeInTheDocument()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(toast).toHaveBeenCalledWith({ title: listo })
      expect(s.posts).toEqual([{ url: '/api/v1/dashboard/venues/v1/payments/p1/card-refunds/cr1/resolve', body: { method } }])
    })

    it('🔴 otra persona ya lo había cerrado: no dice que se anotó lo tuyo', async () => {
      s.tarjeta = [fila('cr1', 'REVERSED', '500.00', {})]
      s.yaLoCerroOtra = true
      const { user } = montar()
      await user.click(await screen.findByRole('button', { name: 'Transferencia' }))
      await tocar(user, 'Sí, registrar')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith({
          title: 'Ya estaba registrado cómo se lo devuelven',
          description: 'Revisa si ya se le entregó el dinero: no se lo des otra vez.',
          variant: 'destructive',
        }),
      )
    })

    it('«Todavía no» regresa a las opciones sin mandar nada', async () => {
      s.tarjeta = [fila('cr1', 'REVERSED', '500.00', {})]
      const { user } = montar()
      await user.click(await screen.findByRole('button', { name: 'Efectivo' }))
      await tocar(user, 'Todavía no')
      expect(screen.getByRole('button', { name: 'Efectivo' })).toBeInTheDocument()
      expect(s.posts).toHaveLength(0)
    })

    it('🔴 «Ya lo hice en mi Stripe» y Stripe no lo muestra: lo dice y sigue abierto', async () => {
      s.tarjeta = [fila('cr1', 'REVERSED', '500.00', {})]
      s.errorAlResolver = { status: 409, code: 'NOT_FOUND_IN_STRIPE', message: 'En tu Stripe no aparece ese reembolso.' }
      const { user } = montar()
      await user.click(await screen.findByRole('button', { name: 'Ya lo hice en mi Stripe' }))
      await tocar(user, 'Sí, registrar')
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({ description: 'En tu Stripe no aparece ese reembolso.', variant: 'destructive' }),
        ),
      )
      expect(await screen.findByRole('button', { name: 'Efectivo' })).toBeInTheDocument()
    })

    it('🔴 sin permiso para devolver en efectivo no sale «Efectivo»; los otros dos sí', async () => {
      s.enEfectivo = false
      s.tarjeta = [fila('cr1', 'REVERSED', '500.00', {})]
      montar()
      expect(await screen.findByRole('button', { name: 'Transferencia' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Ya lo hice en mi Stripe' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Efectivo' })).not.toBeInTheDocument()
    })

    it('sin permiso para reembolsar ve qué pasó, sin los botones', async () => {
      s.puede = false
      s.tarjeta = [fila('cr1', 'REVERSED', '500.00', {})]
      montar()
      const aviso = (await screen.findByText('El banco regresó el reembolso de $500.00')).closest('[role="alert"]') as HTMLElement
      expect(within(aviso).queryByRole('button')).not.toBeInTheDocument()
    })
  })

  it('🔴 fallido: dice que no salió y deja intentarlo otra vez', async () => {
    s.tarjeta = [fila('cr1', 'FAILED', '500.00')]
    const { user } = montar()
    expect(
      await screen.findByText(/No se hizo el reembolso de \$500\.00 a su tarjeta: el dinero no salió y no se anotó nada\./),
    ).toBeInTheDocument()
    expect(await itemDeReembolso(user)).not.toHaveAttribute('aria-disabled')
  })

  it('con un SERVIDOR que no manda `cardRefund`, el detalle queda como estaba y no pregunta de más', async () => {
    s.cardRefund = false
    vi.useFakeTimers({ shouldAdvanceTime: true })
    montar()
    await screen.findByText('$1,200.00 pagado')
    const lecturas = s.lecturasDelPago
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(s.lecturasDelPago).toBe(lecturas)
    expect(screen.queryByText(/Reembolso en camino|El banco regresó/)).not.toBeInTheDocument()
  })

  // hz:801a9cf9:D2: el aviso protege el dinero; después, quien lo leyó tiene que poder devolver lo que sí falta sin recargar la página.
  it('🔴 por importe: tras «se registró otra devolución», desde el mismo detalle se devuelve lo que falta', async () => {
    s.cardRefund = false
    const { user } = montar()
    await abrirVentana(user)
    anotar(100, 'de-otra-caja')
    await llenar(user, '150')
    let soltar = () => {}
    s.lento = new Promise<void>(listo => (soltar = listo))
    await tocar(user, 'Anotar reembolso de $150.00')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(hechos()).toBe(0)

    // Mientras se relee no se abre: se quedaría otra vez con la lista vieja.
    expect(await itemDeReembolso(user)).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Escape}')
    soltar()

    await abrirVentana(user)
    await llenar(user, '50')
    await tocar(user, 'Anotar reembolso de $50.00')
    await waitFor(() => expect(hechos()).toBe(1))
    expect(s.posts.map(p => [p.body.amount, p.body.devolucionesDelFolioVistas])).toEqual([
      [15000, []],
      [5000, ['de-otra-caja']],
    ])
  })

  it('🔴 si esa relectura se queda sin respuesta, «Emitir reembolso» se vuelve a prender solo', async () => {
    s.cardRefund = false
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    montar()
    await abrirVentana(user)
    anotar(100, 'de-otra-caja')
    await llenar(user, '150')
    s.lento = new Promise<void>(() => {}) // la red se quedó muda
    await tocar(user, 'Anotar reembolso de $150.00')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await itemDeReembolso(user)).toHaveAttribute('aria-disabled', 'true')
    await act(() => vi.advanceTimersByTimeAsync(31_000))
    expect(screen.getByRole('menuitem', { name: 'Emitir reembolso' })).not.toHaveAttribute('aria-disabled')
  })

  it.each([
    ['al abrir el cobro por primera vez', 40_000],
    ['al releerlo', 20_000],
  ])('🔴 una lista que tarda pero sí llega, llega: %s', async (cuando, ms) => {
    s.cardRefund = false
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const tarda = () => (s.lento = new Promise<void>(r => setTimeout(r, ms)))
    if (cuando === 'al releerlo') {
      const { client } = montar()
      await itemDeReembolso(user)
      anotar(100, 'de-otra-caja')
      tarda()
      void client.invalidateQueries({ queryKey: ['refunds', 'p1'] })
    } else {
      anotar(100, 'de-otra-caja')
      tarda()
      montar()
      await itemDeReembolso(user)
    }
    const opcion = () => screen.getByRole('menuitem', { name: 'Emitir reembolso' })
    await waitFor(() => expect(opcion()).toHaveAttribute('aria-disabled', 'true'))
    await act(() => vi.advanceTimersByTimeAsync(ms + 1_000))
    expect(opcion()).not.toHaveAttribute('aria-disabled')
    expect(screen.queryByText(/No pudimos/)).not.toBeInTheDocument()
  })

  it('🔴 si la relectura tarda 40 s, se corta a los 30, y «Reintentar» sí la espera', async () => {
    s.cardRefund = false
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { client } = montar()
    await itemDeReembolso(user)
    anotar(100, 'de-otra-caja')
    const tarda = () => (s.lento = new Promise<void>(r => setTimeout(r, 40_000)))
    tarda()
    void client.invalidateQueries({ queryKey: ['refunds', 'p1'] })
    await act(() => vi.advanceTimersByTimeAsync(31_000))
    expect(screen.getByText(/No pudimos/)).toBeInTheDocument()
    tarda()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    await act(() => vi.advanceTimersByTimeAsync(41_000))
    expect(screen.queryByText(/No pudimos/)).not.toBeInTheDocument()
  })
})
