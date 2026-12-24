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
vi.mock('@/services/onlineOrdering.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/onlineOrdering.service')>()),
  getInbox: (...a: unknown[]) => getInbox(...a),
  getToPay: (...a: unknown[]) => getToPay(...a),
  getSettings: (...a: unknown[]) => getSettings(...a),
  markDeliveredWithoutArrival: (...a: unknown[]) => markDeliveredWithoutArrival(...a),
}))

import { onlineOrderingKeys } from '@/services/onlineOrdering.service'
import { InboxTab } from '../components/InboxTab'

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
    for (const f of [getInbox, getToPay, getSettings, markDeliveredWithoutArrival, toast, mockStatus]) f.mockReset()
    mockStatus.mockReturnValue(status())
    getSettings.mockResolvedValue({ requiresAcceptance: false })
    getToPay.mockResolvedValue({
      serverTime: '2026-12-23T19:00:00.000Z',
      enabled: true,
      requiresAcceptance: false,
      showTile: false,
      pollSeconds: 30,
      counts: { toPay: 0, toDeliver: 0 },
      toPay: [],
      toDeliver: [],
      nextCursors: { toPay: null, toDeliver: null },
      store: null,
    })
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
      expect(dialogo).toHaveTextContent('¿La clienta sí se llevó su pedido?')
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
})
