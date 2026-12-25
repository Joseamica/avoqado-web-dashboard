/**
 * hz:be9ff982:D1 · Los pagados con tarjeta con la caja apagada, en la Bandeja del dueño: qué marca y qué botones lleva cada uno, el aviso
 * de los que nadie recogió, «Ya se entregó» y la segunda página. Con los textos REALES en español: aquí el texto es parte del contrato.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', async () => {
  const { createInstance } = await import('i18next')
  const i18n = createInstance()
  await i18n.init({
    lng: 'es',
    resources: { es: { onlineOrdering: (await import('@/locales/es/onlineOrdering.json')).default } },
    interpolation: { escapeValue: false },
  })
  const t = i18n.getFixedT('es', 'onlineOrdering')
  return { useTranslation: () => ({ t, i18n }) }
})
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-1', fullBasePath: '/venues/t' }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatTime: (d: string) => `T(${d})`,
    formatDateTime: (d: string) => `DT(${d})`,
    formatDateISO: (d: string | Date) => new Date(d).toISOString().slice(0, 10),
  }),
}))
const mockStatus = vi.fn()
vi.mock('@/hooks/use-online-ordering-status', () => ({ useOnlineOrderingStatus: () => mockStatus() }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const socket = { on: () => {}, off: () => {} }
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ socket, isConnected: true, joinVenueRoom: () => {}, leaveVenueRoom: () => {} }),
}))
vi.mock('../lib/chime', () => ({ createChime: () => ({ unlock: () => Promise.resolve(true), play: () => {}, state: () => 'running' }) }))

const getInbox = vi.fn()
const getToPay = vi.fn()
const getSettings = vi.fn()
const markDeliveredWithoutArrival = vi.fn()
const listCardRefunds = vi.fn()
const createCardRefund = vi.fn()
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/services/onlineOrdering.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/onlineOrdering.service')>()),
  getInbox: (...a: unknown[]) => getInbox(...a),
  getToPay: (...a: unknown[]) => getToPay(...a),
  getSettings: (...a: unknown[]) => getSettings(...a),
  markDeliveredWithoutArrival: (...a: unknown[]) => markDeliveredWithoutArrival(...a),
  listCardRefunds: (...a: unknown[]) => listCardRefunds(...a),
  createCardRefund: (...a: unknown[]) => createCardRefund(...a),
}))

import { onlineOrderingKeys } from '@/services/onlineOrdering.service'
import { InboxTab } from '../components/InboxTab'
import { olvidarDudas } from '../lib/devolucionEnDuda'

const VALE = '2026-12-24T03:00:00.000Z'
/** Un pagado que espera su llegada, como lo manda el SERVIDOR: `status` ACCEPTED (no se decide con él). */
const pagado = (over: Record<string, unknown> = {}) => ({
  orderId: 'p1',
  onlineOrderId: 'op1',
  orderNumber: 'W7KQ2',
  status: 'ACCEPTED',
  requiresAcceptance: false,
  paymentMode: 'CARD_ONLINE',
  card: { status: 'CAPTURED', amount: 120, capturedAmount: 120, authorizedAt: null, capturedAt: '2026-12-23T18:00:00.000Z' },
  customerName: 'Ana',
  customerPhone: null,
  note: null,
  createdAt: '2026-12-23T18:00:00.000Z',
  acceptDeadlineAt: null,
  estimatedReadyAt: null,
  total: 120,
  remaining: 0,
  paymentStatus: 'PAID',
  needsPrint: false,
  items: [{ name: 'Café', quantity: 1, note: null, modifiers: [] }],
  notPickedUpAt: null,
  arrivedAt: null,
  refundRequestedAt: null,
  refundedAt: null,
  refund: null,
  pickupDeadlineAt: VALE,
  noArrivalAt: null,
  ...over,
})
const sinLlegada = (over: Record<string, unknown> = {}) => pagado({ noArrivalAt: '2026-12-24T03:01:00.000Z', ...over })
type Pedido = ReturnType<typeof pagado>

const inbox = (enEspera?: Pedido[], over: { sinLlegada?: number; total?: number; nextCursor?: string | null; orders?: Pedido[] } = {}) => ({
  serverTime: '2026-12-23T19:00:00.000Z',
  counts: {
    pending: 0,
    accepted: 0,
    ready: 0,
    active: 0,
    done: over.orders?.length ?? 0,
    ...(enEspera ? { sinLlegada: over.sinLlegada ?? enEspera.filter(o => o.noArrivalAt).length } : {}),
  },
  orders: over.orders ?? [],
  truncated: false,
  nextCursor: null,
  store: { status: 'OPEN', reason: 'OPEN', pausedUntil: null, manualPause: false },
  ...(enEspera ? { pagadosEnEspera: { orders: enEspera, total: over.total ?? enEspera.length, nextCursor: over.nextCursor ?? null } } : {}),
})

const toPay = (toDeliver: Pedido[] = []) => ({
  serverTime: '2026-12-23T19:00:00.000Z',
  enabled: true,
  requiresAcceptance: false,
  showTile: false,
  pollSeconds: 30,
  counts: { toPay: 0, toDeliver: toDeliver.length },
  toPay: [],
  toDeliver,
  nextCursors: { toPay: null, toDeliver: null },
  store: null,
})

const status = (over: Record<string, unknown> = {}) => ({
  hasPlan: true,
  tierLoading: false,
  canManage: true,
  canAnswer: true,
  canCancel: true,
  canPause: true,
  canRefund: true,
  keepsStoreOpen: true,
  ...over,
})
const http = (st: number, data: object) => Object.assign(new Error('http'), { isAxiosError: true, response: { status: st, data } })
const deferred = <T,>() => {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((r, x) => ((resolve = r), (reject = x)))
  return { promise, resolve, reject }
}

const renderTab = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <InboxTab />
    </QueryClientProvider>,
  )
  // TanStack avisa a la pantalla en el turno siguiente: sin dejarlo pasar, un «sigue ahí» se comprobaría contra lo de antes.
  const releer = () =>
    act(async () => {
      await qc.refetchQueries({ queryKey: onlineOrderingKeys.inbox('venue-1') })
      await qc.refetchQueries({ queryKey: onlineOrderingKeys.toPay('venue-1') })
      await new Promise(r => setTimeout(r, 20))
    })
  return { releer }
}
const boton = (dentro: HTMLElement, name: string | RegExp) => within(dentro).queryByRole('button', { name })
/** Abre «Ya se entregó» de un pedido y devuelve el botón que lo confirma. */
const abrirEntrega = async (id = 'p1') => {
  await userEvent.click(boton(await screen.findByTestId(`order-${id}`), 'Ya se entregó')!)
  return within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Sí, ya se entregó' })
}

describe('InboxTab · pagados con la caja apagada (hz:be9ff982:D1)', () => {
  beforeEach(() => {
    for (const f of [getInbox, getToPay, getSettings, markDeliveredWithoutArrival, listCardRefunds, createCardRefund, toast, mockStatus])
      f.mockReset()
    olvidarDudas()
    mockStatus.mockReturnValue(status())
    getSettings.mockResolvedValue({ requiresAcceptance: false })
    getToPay.mockResolvedValue(toPay())
  })

  it('marca «Pagado · se prepara al llegar», hasta cuándo vale y sólo «Reembolsar»', async () => {
    getInbox.mockResolvedValue(inbox([pagado()]))
    renderTab()
    const card = await screen.findByTestId('order-p1')
    expect(within(screen.getByTestId('pagados-en-espera')).getByTestId('order-p1')).toBe(card)
    expect(within(card).getByText('Pagado · se prepara al llegar')).toBeInTheDocument()
    expect(within(card).getByText(`Vale hasta ${`DT(${VALE})`}`)).toBeInTheDocument()
    expect(
      within(card)
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual(['Reembolsar'])
    // Sin ninguno vencido no hay aviso.
    expect(screen.queryByTestId('aviso-sin-llegada')).toBeNull()
  })

  it('el de otro día dice el día junto a la hora, en «Pagados en espera» y en «Últimas 24 horas»; el de hoy, sólo la hora', async () => {
    const hace3 = '2026-12-20T22:40:00.000Z'
    getInbox.mockResolvedValue(
      inbox([pagado({ createdAt: hace3 }), pagado({ orderId: 'p2' })], {
        orders: [
          pagado({ orderId: 'c1', status: 'COMPLETED', pickupDeadlineAt: null, createdAt: hace3 }),
          pagado({ orderId: 'c2', status: 'COMPLETED', pickupDeadlineAt: null }),
        ],
      }),
    )
    renderTab()
    for (const [viejo, deHoy] of [
      ['p1', 'p2'],
      ['c1', 'c2'],
    ]) {
      expect(within(await screen.findByTestId(`order-${viejo}`)).getByText(`20 dic, T(${hace3})`)).toBeInTheDocument()
      expect(within(screen.getByTestId(`order-${deHoy}`)).getByText('T(2026-12-23T18:00:00.000Z)')).toBeInTheDocument()
    }
  })

  it('marca «Pagado · sin llegada registrada» con «Reembolsar» y «Ya se entregó»', async () => {
    getInbox.mockResolvedValue(inbox([sinLlegada()]))
    renderTab()
    const card = await screen.findByTestId('order-p1')
    expect(within(card).getByText('Pagado · sin llegada registrada')).toBeInTheDocument()
    expect(within(card).getByText(`Venció ${`DT(${VALE})`}`)).toBeInTheDocument()
    expect(within(card).queryByText(/^Vale hasta/)).toBeNull()
    expect(
      within(card)
        .getAllByRole('button')
        .map(b => b.textContent)
        .sort(),
    ).toEqual(['Reembolsar', 'Ya se entregó'])
  })

  it('devolviendo: «Reembolsando…», sin botones', async () => {
    const refundRequestedAt = '2026-12-24T04:00:00.000Z'
    getInbox.mockResolvedValue(
      inbox([
        sinLlegada({ refundRequestedAt }),
        pagado({ orderId: 'p2', refund: { status: 'PENDING', medio: 'TARJETA' }, refundRequestedAt }),
      ]),
    )
    renderTab()
    for (const id of ['p1', 'p2']) {
      const card = await screen.findByTestId(`order-${id}`)
      expect(within(card).getByText('Reembolsando…')).toBeInTheDocument()
      expect(within(card).queryAllByRole('button')).toEqual([])
      expect(within(card).queryByText(/^(Vale hasta|Venció)/)).toBeNull()
    }
  })

  it('sin permiso no salen: «Ya se entregó» pide orders:update y «Reembolsar» payments:refund', async () => {
    mockStatus.mockReturnValue(status({ canAnswer: false }))
    getInbox.mockResolvedValue(inbox([sinLlegada()]))
    renderTab()
    const card = await screen.findByTestId('order-p1')
    expect(
      within(card)
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual(['Reembolsar'])
  })

  it('sin permiso de reembolsar queda sólo «Ya se entregó»', async () => {
    mockStatus.mockReturnValue(status({ canRefund: false }))
    getInbox.mockResolvedValue(inbox([sinLlegada(), pagado({ orderId: 'p2' })]))
    renderTab()
    expect(
      within(await screen.findByTestId('order-p1'))
        .getAllByRole('button')
        .map(b => b.textContent),
    ).toEqual(['Ya se entregó'])
    expect(within(screen.getByTestId('order-p2')).queryAllByRole('button')).toEqual([])
  })

  it('aviso con el conteo del SERVIDOR (no lo que cabe en la página), en singular y en plural', async () => {
    getInbox.mockResolvedValue(inbox([sinLlegada()], { sinLlegada: 7, total: 9 }))
    const { releer } = renderTab()
    expect(await screen.findByTestId('aviso-sin-llegada')).toHaveTextContent('7 pedidos pagados vencieron sin llegada registrada')
    getInbox.mockResolvedValue(inbox([sinLlegada()], { sinLlegada: 1 }))
    await releer()
    expect(screen.getByTestId('aviso-sin-llegada')).toHaveTextContent('1 pedido pagado venció sin llegada registrada')
    getInbox.mockResolvedValue(inbox([pagado()]))
    await releer()
    expect(screen.queryByTestId('aviso-sin-llegada')).toBeNull()
  })

  // hz:be9ff982:D1 (recorrido en navegador): a quien no puede reembolsar se le pedía hacerlo y su único botón era «Ya se entregó».
  it.each([
    [true, 'si no, reembólsalo.', 'pídele a quien pueda reembolsar'],
    [false, 'Si no lo recogió, pídele a quien pueda reembolsar que lo haga.', 'reembólsalo'],
  ])('el aviso de vencidos, con permiso de reembolsar: %s', async (canRefund, dice, noDice) => {
    mockStatus.mockReturnValue(status({ canRefund }))
    getInbox.mockResolvedValue(inbox([sinLlegada()], { sinLlegada: 1 }))
    const { releer } = renderTab()
    const uno = await screen.findByTestId('aviso-sin-llegada')
    expect(uno).toHaveTextContent('si el cliente sí se lo llevó, márcalo como entregado')
    expect(uno).toHaveTextContent(dice)
    expect(uno).not.toHaveTextContent(noDice)
    getInbox.mockResolvedValue(inbox([sinLlegada()], { sinLlegada: 3 }))
    await releer()
    expect(screen.getByTestId('aviso-sin-llegada')).toHaveTextContent('3 pedidos pagados vencieron sin llegada registrada')
    expect(screen.getByTestId('aviso-sin-llegada')).toHaveTextContent(dice)
  })

  it('servidor viejo sin los campos → nada nuevo se pinta; con la sección vacía, tampoco', async () => {
    getInbox.mockResolvedValue(inbox())
    const { releer } = renderTab()
    await screen.findByTestId('online-inbox')
    expect(screen.queryByTestId('pagados-en-espera')).toBeNull()
    expect(screen.queryByTestId('aviso-sin-llegada')).toBeNull()
    getInbox.mockResolvedValue(inbox([]))
    await releer()
    expect(screen.queryByTestId('pagados-en-espera')).toBeNull()
    expect(screen.queryByTestId('aviso-sin-llegada')).toBeNull()
  })

  it('una lectura sin los campos (la sección falló sola) no borra lo que ya se veía', async () => {
    getInbox.mockResolvedValue(inbox([sinLlegada()]))
    const { releer } = renderTab()
    await screen.findByTestId('order-p1')
    getInbox.mockResolvedValue(inbox())
    await releer()
    expect(screen.getByTestId('order-p1')).toBeInTheDocument()
    expect(screen.getByTestId('aviso-sin-llegada')).toHaveTextContent('1 pedido pagado')
    // Y en cuanto vuelve, manda lo nuevo.
    getInbox.mockResolvedValue(inbox([]))
    await releer()
    expect(screen.queryByTestId('order-p1')).toBeNull()
  })

  it('segunda página de la sección: «Cargar más» con su cursor, y «Mostrando X de Y»', async () => {
    getInbox.mockImplementation(async (_v: string, o: { cursorEnEspera?: string }) =>
      o.cursorEnEspera ? inbox([pagado({ orderId: 'p2' })], { total: 2 }) : inbox([pagado()], { total: 2, nextCursor: 'CUR_1' }),
    )
    renderTab()
    const seccion = await screen.findByTestId('pagados-en-espera')
    expect(within(seccion).getByText('Mostrando 1 de 2')).toBeInTheDocument()
    await userEvent.click(boton(seccion, 'Cargar más')!)
    expect(await within(seccion).findByTestId('order-p2')).toBeInTheDocument()
    expect(
      within(seccion)
        .getAllByTestId(/^order-/)
        .map(c => c.dataset.testid),
    ).toEqual(['order-p1', 'order-p2'])
    expect(getInbox).toHaveBeenCalledWith('venue-1', { tray: false, cursorEnEspera: 'CUR_1' })
    expect(within(seccion).getByTestId('order-p1')).toBeInTheDocument()
    expect(within(seccion).queryByText(/^Mostrando/)).toBeNull()
    expect(boton(seccion, 'Cargar más')).toBeNull()
  })

  it('si la segunda página viene sin la sección se avisa y se puede volver a pedir (no se toma por «no hay más»)', async () => {
    getInbox.mockImplementation(async (_v: string, o: { cursorEnEspera?: string }) =>
      o.cursorEnEspera ? inbox() : inbox([pagado()], { total: 2, nextCursor: 'CUR_1' }),
    )
    renderTab()
    const seccion = await screen.findByTestId('pagados-en-espera')
    await userEvent.click(boton(seccion, 'Cargar más')!)
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No pudimos cargar más pedidos. Vuelve a intentar.' })),
    )
    expect(boton(seccion, 'Cargar más')).toBeEnabled()
  })

  it('«Llegó · nadie marcó Entregado» en lugar de «No lo recogió» cuando sí llegó', async () => {
    const cerrado = (id: string, arrivedAt: string | null) => ({
      ...pagado({ orderId: id, status: 'COMPLETED', notPickedUpAt: '2026-12-24T05:00:00.000Z', arrivedAt }),
      pickupDeadlineAt: undefined,
      noArrivalAt: undefined,
    })
    getInbox.mockResolvedValue(
      inbox([], { orders: [cerrado('d1', '2026-12-23T20:00:00.000Z'), cerrado('d2', null)] as unknown as Pedido[] }),
    )
    renderTab()
    const llego = await screen.findByTestId('order-d1')
    expect(within(llego).getByText('Llegó · nadie marcó Entregado')).toBeInTheDocument()
    expect(within(llego).queryByText('No lo recogió')).toBeNull()
    expect(within(screen.getByTestId('order-d2')).getByText('No lo recogió')).toBeInTheDocument()
  })

  describe('«Ya se entregó»', () => {
    it('pregunta antes, con lo que hace y lo que no; «Volver» no manda nada', async () => {
      getInbox.mockResolvedValue(inbox([sinLlegada()]))
      renderTab()
      await abrirEntrega()
      const dialogo = screen.getByRole('alertdialog')
      expect(dialogo).toHaveTextContent('¿El cliente sí se llevó su pedido?')
      expect(dialogo).toHaveTextContent('Se descuenta del inventario. No se manda a cocina ni se mueve dinero.')
      expect(dialogo).toHaveTextContent(/W\s?7\s?K\s?Q\s?2/)
      await userEvent.click(within(dialogo).getByRole('button', { name: 'Volver' }))
      expect(markDeliveredWithoutArrival).not.toHaveBeenCalled()
    })

    it('200: sale de la sección y se refresca, aunque la relectura todavía lo traiga', async () => {
      getInbox.mockResolvedValue(inbox([sinLlegada(), pagado({ orderId: 'p2' })]))
      markDeliveredWithoutArrival.mockResolvedValue({ status: 'COMPLETED' })
      renderTab()
      await userEvent.click(await abrirEntrega())
      await waitFor(() => expect(screen.queryByTestId('order-p1')).toBeNull())
      expect(markDeliveredWithoutArrival).toHaveBeenCalledWith('venue-1', 'p1')
      expect(getInbox).toHaveBeenCalledTimes(2)
      expect(screen.queryByTestId('aviso-sin-llegada')).toBeNull()
      expect(screen.getByTestId('order-p2')).toBeInTheDocument()
      expect(screen.queryByText(/^Mostrando/)).toBeNull()
      expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }))
    })

    it('409 ORDER_STATE_CHANGED con COMPLETED: ya estaba, como éxito y sin texto de error', async () => {
      getInbox.mockResolvedValue(inbox([sinLlegada()]))
      markDeliveredWithoutArrival.mockRejectedValue(http(409, { code: 'ORDER_STATE_CHANGED', status: 'COMPLETED', error: 'ya cambió' }))
      renderTab()
      await userEvent.click(await abrirEntrega())
      await waitFor(() => expect(screen.queryByTestId('order-p1')).toBeNull())
      expect(getInbox).toHaveBeenCalledTimes(2)
      expect(toast).not.toHaveBeenCalled()
    })

    it.each([
      [409, { code: 'ORDER_STATE_CHANGED', status: 'ACCEPTED', error: 'El pedido ya cambió de estado.' }],
      [409, { code: 'ORDER_CLOSED_NOT_DELIVERED', status: 'COMPLETED', refundedAt: VALE, error: 'Este pedido ya se cerró.' }],
      [409, { code: 'PAYMENT_REQUIRED', error: 'Este pedido ya no está pagado.' }],
      [409, { code: 'ONLINE_ORDER_CONFIRMING_PAYMENT', error: 'Confirmando el pago con el banco.' }],
      [404, { code: 'ORDER_NOT_FOUND', error: 'No encontramos ese pedido.' }],
    ])('%s %o: enseña `error` tal cual, refresca y no lo da por entregado', async (st, data) => {
      getInbox.mockResolvedValue(inbox([sinLlegada()]))
      markDeliveredWithoutArrival.mockRejectedValue(http(st, { success: false, ...data }))
      renderTab()
      await userEvent.click(await abrirEntrega())
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: data.error })))
      await waitFor(() => expect(getInbox).toHaveBeenCalledTimes(2))
      expect(screen.getByTestId('order-p1')).toBeInTheDocument()
      await waitFor(() => expect(boton(screen.getByTestId('order-p1'), 'Ya se entregó')).toBeEnabled())
    })

    it('sin respuesta: lo dice, el pedido se queda y se puede volver a tocar', async () => {
      getInbox.mockResolvedValue(inbox([sinLlegada()]))
      markDeliveredWithoutArrival.mockRejectedValue(Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' }))
      renderTab()
      await userEvent.click(await abrirEntrega())
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reintenta cuando vuelva la conexión' })))
      await waitFor(() => expect(boton(screen.getByTestId('order-p1'), 'Ya se entregó')).toBeEnabled())
    })

    it('doble clic: una petición; mientras va, dice que está en camino y todo queda apagado', async () => {
      const lenta = deferred<unknown>()
      getInbox.mockResolvedValue(inbox([sinLlegada(), sinLlegada({ orderId: 'p2' })]))
      markDeliveredWithoutArrival.mockReturnValue(lenta.promise)
      renderTab()
      const si = await abrirEntrega()
      act(() => {
        fireEvent.click(si)
        fireEvent.click(si)
      })
      const card = screen.getByTestId('order-p1')
      expect(await within(card).findByRole('button', { name: 'Marcando como entregado…' })).toBeDisabled()
      expect(boton(card, 'Reembolsar')).toBeDisabled()
      // El otro sólo se apaga: no dice que él también va en camino.
      expect(boton(screen.getByTestId('order-p2'), 'Ya se entregó')).toBeDisabled()
      expect(markDeliveredWithoutArrival).toHaveBeenCalledTimes(1)
      expect(toast).not.toHaveBeenCalled()
      await act(async () => lenta.resolve({ status: 'COMPLETED' }))
      await waitFor(() => expect(screen.queryByTestId('order-p1')).toBeNull())
    })
  })

  // La hoja vive en la Bandeja, no en el renglón: si el pedido sale de la sección o cambia de marca, sigue abierta y dice qué pasó.
  describe('«Reembolsar»: la hoja no se cierra sola', () => {
    const NO_SE_PREPARA = 'No se va a preparar: el pedido se cierra como reembolsado.'
    const TAMBIEN_SE_CIERRA = 'El pedido también se cierra como reembolsado.'
    const CAMBIO = 'El pedido cambió desde que abriste esta ventana. Revísalo y elige otra vez.'
    const HAY_OTRO = 'Hay un reembolso nuevo en la lista. Revísalo antes de reembolsar.'
    const sinRespuesta = () => Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' })
    const leer = (efecto: string, refunds: unknown[] = []) => listCardRefunds.mockResolvedValue({ refunds, efecto })
    const hoja = () => within(screen.getByRole('dialog'))
    const enviar = () => hoja().getByRole('button', { name: /^Reembolsar .*120.* a la tarjeta$/ })
    const abrirHoja = async (id = 'p1') => {
      await userEvent.click(boton(await screen.findByTestId(`order-${id}`), 'Reembolsar')!)
      await screen.findByRole('dialog')
    }
    const llenar = async (frase = NO_SE_PREPARA) => {
      expect(await hoja().findByText(frase)).toBeInTheDocument()
      await userEvent.click(hoja().getByRole('button', { name: 'A su tarjeta' }))
      await userEvent.click(hoja().getByRole('button', { name: 'refund.reasons.OTHER' }))
      expect(enviar()).toBeEnabled()
    }

    it('🔴 409 REFUND_EFFECT_CHANGED y el pedido ya no viene: el texto del servidor sigue a la vista, con lo nuevo por decidir', async () => {
      const message = 'La clienta ya llegó: el pedido cambió desde que lo revisaste.'
      getInbox.mockResolvedValue(inbox([pagado()]))
      leer('EN_ESPERA')
      createCardRefund.mockImplementation(async () => {
        getInbox.mockResolvedValue(inbox([]))
        leer('POR_ENTREGAR')
        throw http(409, { code: 'REFUND_EFFECT_CHANGED', message, details: { efecto: 'POR_ENTREGAR' } })
      })
      renderTab()
      await abrirHoja()
      await llenar()
      await userEvent.click(enviar())
      await waitFor(() => expect(screen.queryByTestId('order-p1')).toBeNull())
      expect(await hoja().findByText(TAMBIEN_SE_CIERRA)).toBeInTheDocument()
      expect(hoja().getByText(message)).toBeInTheDocument()
      expect(hoja().getByRole('button', { name: 'A su tarjeta' })).toHaveAttribute('aria-pressed', 'false')
      expect(createCardRefund).toHaveBeenCalledTimes(1)
    })

    it('🔴 «Reembolsando…» en el renglón y respuesta perdida: «Reintentar» sigue a la mano, con la misma llave y el mismo efecto', async () => {
      const primera = deferred<unknown>()
      getInbox.mockResolvedValue(inbox([pagado()]))
      leer('EN_ESPERA')
      createCardRefund.mockReturnValueOnce(primera.promise)
      createCardRefund.mockResolvedValue({ status: 'RECORDED', cardRefundStatus: 'RECORDED' })
      const { releer } = renderTab()
      await abrirHoja()
      await llenar()
      await userEvent.click(enviar())
      getInbox.mockResolvedValue(inbox([pagado({ refundRequestedAt: '2026-12-23T19:00:00.000Z' })]))
      await releer()
      const card = screen.getByTestId('order-p1')
      expect(within(card).getByText('Reembolsando…')).toBeInTheDocument()
      await act(async () => primera.reject(sinRespuesta()))
      await userEvent.click(await hoja().findByRole('button', { name: 'Reintentar' }))
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
      const [uno, dos] = createCardRefund.mock.calls
      expect(dos).toEqual(uno)
      expect(uno[2]).toMatchObject({ efecto: 'EN_ESPERA', destino: 'CARD' })
    })

    it('su propio reembolso en camino no se confunde con uno ajeno, y al terminar la hoja sigue y dice que ya no queda nada', async () => {
      const lenta = deferred<unknown>()
      const hecho = {
        id: 'r1',
        status: 'RECORDED',
        amount: '120.00',
        reason: 'OTHER',
        note: null,
        stripeRefundId: 're_1',
        refundPaymentId: 'pr1',
        feeRefunded: null,
        createdAt: '2026-12-23T19:00:00.000Z',
        reversal: null,
      }
      getInbox.mockResolvedValue(inbox([pagado()]))
      leer('EN_ESPERA')
      createCardRefund.mockReturnValue(lenta.promise)
      const { releer } = renderTab()
      await abrirHoja()
      await llenar()
      await userEvent.click(enviar())
      getInbox.mockResolvedValue(inbox([pagado({ refundRequestedAt: '2026-12-23T19:00:00.000Z' })]))
      leer('EN_ESPERA', [hecho])
      await releer()
      await act(() => new Promise(r => setTimeout(r, 20))) // si la hoja releyera, aquí ya habría llegado la lista
      expect(hoja().getByRole('button', { name: 'Reembolsando…' })).toBeDisabled()
      expect(hoja().queryByText(HAY_OTRO)).toBeNull()
      getInbox.mockResolvedValue(inbox([]))
      leer('ENTREGADO', [hecho])
      await act(async () => lenta.resolve({ status: 'RECORDED', cardRefundStatus: 'RECORDED' }))
      expect(await hoja().findByText('Ya no queda nada por reembolsar.')).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByTestId('order-p1')).toBeNull())
      expect(toast).toHaveBeenCalledWith({ title: 'Reembolsado a la tarjeta' })
      for (const texto of [HAY_OTRO, CAMBIO, /el pedido se queda como está/, /el pedido se cierra/]) {
        expect(hoja().queryByText(texto)).toBeNull()
      }
    })

    it.each([
      ['la clienta llegó y salió de la sección', () => inbox([]), 'POR_ENTREGAR', TAMBIEN_SE_CIERRA],
      ['otra persona lo marcó entregado', () => inbox([]), 'ENTREGADO', 'Sólo se reembolsa el dinero: el pedido se queda como está.'],
      ['venció sin llegada (sigue en la sección)', () => inbox([sinLlegada()]), 'SIN_LLEGADA', NO_SE_PREPARA],
    ])(
      '🔴 con la hoja a medio llenar, el sondeo cambia el pedido · %s: sigue abierta, dice qué cambió y pide elegir otra vez',
      async (_c, luego, efecto, frase) => {
        getInbox.mockResolvedValue(inbox([pagado()]))
        leer('EN_ESPERA')
        const { releer } = renderTab()
        await abrirHoja()
        await llenar()
        getInbox.mockResolvedValue(luego())
        leer(efecto)
        await releer()
        expect(await hoja().findByText(CAMBIO)).toBeInTheDocument()
        expect(hoja().getByText(frase)).toBeInTheDocument()
        expect(hoja().getByRole('button', { name: 'A su tarjeta' })).toHaveAttribute('aria-pressed', 'false')
        expect(createCardRefund).not.toHaveBeenCalled()
      },
    )

    it('si nada cambió, los sondeos no tocan lo que se está llenando; «Escape» la cierra y se puede volver a abrir', async () => {
      getInbox.mockResolvedValue(inbox([pagado()]))
      leer('EN_ESPERA')
      const { releer } = renderTab()
      await abrirHoja()
      await llenar()
      await releer()
      expect(enviar()).toBeEnabled()
      expect(listCardRefunds).toHaveBeenCalledTimes(1)
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await abrirHoja()
      await llenar()
    })

    it('en las secciones de siempre también sobrevive al renglón', async () => {
      getInbox.mockResolvedValue(inbox([], { orders: [pagado({ status: 'COMPLETED', pickupDeadlineAt: null })] }))
      leer('ENTREGADO')
      const { releer } = renderTab()
      await abrirHoja()
      getInbox.mockResolvedValue(inbox([]))
      await releer()
      expect(screen.queryByTestId('order-p1')).toBeNull()
      expect(hoja().getByText('Sólo se reembolsa el dinero: el pedido se queda como está.')).toBeInTheDocument()
    })

    it('pasar a otro pedido empieza de cero: nada de lo que se llenó para el anterior', async () => {
      getInbox.mockResolvedValue(inbox([pagado(), pagado({ orderId: 'p2', orderNumber: 'W9XYZ' })]))
      leer('EN_ESPERA')
      renderTab()
      await abrirHoja()
      await llenar()
      fireEvent.click(within(screen.getByTestId('order-p2')).getByText('Reembolsar'))
      expect(await hoja().findByText(/W9XYZ/)).toBeInTheDocument()
      expect(await hoja().findByText(NO_SE_PREPARA)).toBeInTheDocument()
      expect(hoja().getByRole('button', { name: 'A su tarjeta' })).toHaveAttribute('aria-pressed', 'false')
    })

    describe('desde «Por entregar»', () => {
      const porEntregar = (over: Record<string, unknown> = {}) => pagado({ arrivedAt: '2026-12-23T18:30:00.000Z', ...over })
      const abrirFolio = async () => {
        const tarjeta = await screen.findByTestId('folio-p1')
        // hz:24d26862:D4: al llegar los folios la lista se mueve, y sus botones no contestan un clic en medio segundo.
        await act(async () => void (await new Promise(r => setTimeout(r, 510))))
        await userEvent.click(boton(tarjeta, 'Cancelar y reembolsar')!)
        await screen.findByRole('dialog')
        await llenar(TAMBIEN_SE_CIERRA)
      }

      it('🔴 la caja lo marca «Entregado» con la hoja abierta: 409, el renglón sale y el texto del servidor sigue a la vista', async () => {
        const message = 'El pedido ya se entregó: cambió desde que lo revisaste.'
        getInbox.mockResolvedValue(inbox([]))
        getToPay.mockResolvedValue(toPay([porEntregar()]))
        leer('POR_ENTREGAR')
        createCardRefund.mockImplementation(async () => {
          getToPay.mockResolvedValue(toPay())
          leer('ENTREGADO')
          throw http(409, { code: 'REFUND_EFFECT_CHANGED', message, details: { efecto: 'ENTREGADO' } })
        })
        renderTab()
        await abrirFolio()
        await userEvent.click(enviar())
        await waitFor(() => expect(screen.queryByTestId('folio-p1')).toBeNull())
        expect(await hoja().findByText('Sólo se reembolsa el dinero: el pedido se queda como está.')).toBeInTheDocument()
        expect(hoja().getByText(message)).toBeInTheDocument()
        expect(hoja().getByRole('button', { name: 'A su tarjeta' })).toHaveAttribute('aria-pressed', 'false')
        expect(createCardRefund).toHaveBeenCalledTimes(1)
      })

      it('🔴 a medio llenar, el sondeo ya no lo trae: sigue abierta, dice qué cambió y pide elegir otra vez', async () => {
        getInbox.mockResolvedValue(inbox([], { orders: [porEntregar()] }))
        getToPay.mockResolvedValue(toPay([porEntregar()]))
        leer('POR_ENTREGAR')
        const { releer } = renderTab()
        await abrirFolio()
        await releer()
        expect(enviar()).toBeEnabled() // sin cambios, el sondeo no toca lo que se llenó
        getInbox.mockResolvedValue(inbox([], { orders: [porEntregar({ status: 'COMPLETED' })] }))
        getToPay.mockResolvedValue(toPay())
        leer('ENTREGADO')
        await releer()
        expect(await hoja().findByText(CAMBIO)).toBeInTheDocument()
        expect(hoja().getByText('Sólo se reembolsa el dinero: el pedido se queda como está.')).toBeInTheDocument()
        expect(hoja().getByRole('button', { name: 'A su tarjeta' })).toHaveAttribute('aria-pressed', 'false')
        expect(createCardRefund).not.toHaveBeenCalled()
      })
    })

    it('un efecto que este panel no conoce no pinta la llave cruda', async () => {
      getInbox.mockResolvedValue(inbox([pagado()]))
      leer('OTRO_EFECTO')
      renderTab()
      await abrirHoja()
      expect(await hoja().findByText('Todavía no hay reembolsos.')).toBeInTheDocument()
      expect(screen.queryByText(/OTRO_EFECTO/)).toBeNull()
    })
  })

  describe('el estado de la tienda sin caja conectada (N1)', () => {
    const SIGUE = 'Sin caja conectada: la tienda sigue recibiendo pedidos y se preparan cuando el cliente llega.'
    const CON_TARJETA = `${SIGUE} Si paga con tarjeta, se le cobra al pedir.`
    const DE_SIEMPRE =
      'Sin aparato conectado: la tienda recibe pedidos mientras una terminal o un POS con «Pedidos por pagar» esté conectado y con la caja abierta'
    const NEUTRO = 'Sin aparato conectado'
    const LA_MANTIENE_LA_CAJA = /tu tienda sigue abierta mientras una terminal/
    const tienda = (st: string, over: Record<string, unknown> = {}) => ({
      status: st,
      reason: null,
      pausedUntil: null,
      manualPause: false,
      ...over,
    })
    const con = (store: object) => getInbox.mockResolvedValue({ ...inbox(), store })
    const ajustes = (over: Record<string, unknown> = {}) => ({
      requiresAcceptance: false,
      prepareOnArrival: true,
      alLlegarBloqueo: null,
      cardAlLlegar: false,
      cardLlegada: { enabled: false, cajaCapaz: true, offeredNow: false },
      ...over,
    })
    const conTarjeta = { cardAlLlegar: true, cardLlegada: { enabled: true, cajaCapaz: true, offeredNow: true } }
    const estado = async () => (await screen.findByText(/^Estado de la tienda/)).parentElement!.textContent!.replace(/^[^:]*: /, '')

    it.each([
      ['prendido «Recibir pedidos aunque no haya nadie en caja»', {}, SIGUE],
      ['y además se cobra al pedir', conTarjeta, CON_TARJETA],
      // Prendida, pero hoy no se ofrece (p. ej. sin una cuenta de Stripe que cobre): no se dice que se cobra.
      [
        'la tarjeta prendida que ahora no se ofrece',
        { ...conTarjeta, cardLlegada: { enabled: true, cajaCapaz: true, offeredNow: false } },
        SIGUE,
      ],
    ])('🔴 sigue recibiendo y no dice que necesita un aparato · %s', async (_c, over, texto) => {
      con(tienda('OFFLINE'))
      getSettings.mockResolvedValue(ajustes(over))
      renderTab()
      expect(await screen.findByText(texto)).toBeInTheDocument()
      expect(await estado()).toBe(texto)
      expect(screen.queryByText(/Sin aparato conectado/)).toBeNull()
      expect(screen.queryByText(LA_MANTIENE_LA_CAJA)).toBeNull()
    })

    it.each([
      ['apagada la casilla', { prepareOnArrival: false }],
      ['apagada, con la tarjeta todavía guardada', { ...conTarjeta, prepareOnArrival: false }],
      ['prendida, pero ninguna caja puede recibirlos', { alLlegarBloqueo: 'NO_AL_LLEGAR_DEVICE' }],
      ['servidor viejo', { prepareOnArrival: undefined, alLlegarBloqueo: undefined, cardAlLlegar: undefined, cardLlegada: undefined }],
    ])('no recibe sin caja: los textos de siempre · %s', async (_c, over) => {
      con(tienda('OFFLINE'))
      getSettings.mockResolvedValue(ajustes(over))
      renderTab()
      expect(await screen.findByText(DE_SIEMPRE)).toBeInTheDocument()
      expect(screen.getByText(LA_MANTIENE_LA_CAJA)).toBeInTheDocument()
    })

    it('hz:24d26862:D3: sin caja, si otra persona prende la casilla el texto se corrige solo', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        con(tienda('OFFLINE'))
        getSettings.mockResolvedValue(ajustes({ prepareOnArrival: false }))
        renderTab()
        expect(await screen.findByText(DE_SIEMPRE)).toBeInTheDocument()
        getSettings.mockResolvedValue(ajustes())
        await act(() => vi.advanceTimersByTimeAsync(31_000))
        expect(await screen.findByText(SIGUE)).toBeInTheDocument()
      } finally {
        vi.useRealTimers()
      }
    })

    it('🔴 mientras los ajustes no cargan no afirma ninguna de las dos cosas', async () => {
      const leyendo = deferred<unknown>()
      con(tienda('OFFLINE'))
      getSettings.mockReturnValue(leyendo.promise)
      const { releer } = renderTab()
      await screen.findByTestId('online-inbox')
      await releer() // «Por pagar» ya dijo que entran solos; los ajustes siguen sin llegar
      expect(await estado()).toBe(NEUTRO)
      await act(async () => leyendo.resolve(ajustes(conTarjeta)))
      expect(await screen.findByText(CON_TARJETA)).toBeInTheDocument()
    })

    it('si los ajustes no se pueden leer (sin permiso), tampoco', async () => {
      con(tienda('OFFLINE'))
      getSettings.mockRejectedValue(http(403, {}))
      const { releer } = renderTab()
      await screen.findByTestId('online-inbox')
      await releer()
      expect(await estado()).toBe(NEUTRO)
    })

    // La segunda línea: sin leer los ajustes tampoco promete quién mantiene abierta la tienda.
    const LA_MANTIENE_ESTA_PESTANA = /Mientras esta pestaña esté abierta y visible/
    const SIN_LEER: [string, () => Promise<unknown>][] = [
      ['ajustes cargando', () => new Promise(() => {})],
      ['ajustes en 403', () => Promise.reject(http(403, {}))],
    ]
    it.each(SIN_LEER)('🔴 sin caja y sin leer los ajustes, no sale quién mantiene abierta la tienda · %s', async (_c, leer) => {
      con(tienda('OFFLINE'))
      getSettings.mockImplementation(leer)
      const { releer } = renderTab()
      await screen.findByTestId('online-inbox')
      const ninguna = () => {
        expect(screen.queryByText(LA_MANTIENE_LA_CAJA)).toBeNull()
        expect(screen.queryByText(LA_MANTIENE_ESTA_PESTANA)).toBeNull()
      }
      ninguna()
      await releer()
      expect(await estado()).toBe(NEUTRO)
      ninguna()
    })

    it.each(SIN_LEER)('con caja conectada, la línea de siempre sigue · %s', async (_c, leer) => {
      con(tienda('OPEN'))
      getSettings.mockImplementation(leer)
      const { releer } = renderTab()
      await screen.findByTestId('online-inbox')
      await releer()
      expect(screen.getByText(LA_MANTIENE_LA_CAJA)).toBeInTheDocument()
    })

    it.each([
      ['«Por pagar» dice que alguien los acepta (sin leer los ajustes)', () => new Promise(() => {}), { requiresAcceptance: true }],
      [
        'los ajustes lo dicen, con la casilla todavía guardada',
        async () => ajustes({ requiresAcceptance: true }),
        { requiresAcceptance: true },
      ],
    ])('en «Mi equipo» nada cambia · %s', async (_c, leer, por) => {
      con(tienda('OFFLINE'))
      getSettings.mockImplementation(leer)
      getToPay.mockResolvedValue({ ...toPay(), ...por })
      const { releer } = renderTab()
      await screen.findByTestId('online-inbox')
      await releer()
      expect(await estado()).toBe(
        'Sin aparato conectado: deja la Bandeja abierta y visible en una computadora o tableta para recibir pedidos',
      )
    })

    it.each([
      ['sin plan', 'OFFLINE', {}, { hasPlan: false }, 'Sin plan: no llegan pedidos nuevos'],
      ['en pausa', 'PAUSED', { manualPause: true }, {}, 'Pausada desde Configuración'],
      ['apagada', 'DISABLED', {}, {}, 'Apagada'],
      ['fuera de horario', 'CLOSED', {}, {}, 'Cerrada por horario'],
      ['abierta', 'OPEN', {}, {}, 'Abierta'],
    ])('con las dos casillas prendidas, gana el texto de siempre · %s', async (_c, st, over, permisos, texto) => {
      mockStatus.mockReturnValue(status(permisos))
      con(tienda(st, over))
      getSettings.mockResolvedValue(ajustes(conTarjeta))
      const { releer } = renderTab()
      await screen.findByTestId('online-inbox')
      await releer()
      expect(await estado()).toBe(texto)
    })
  })
})
