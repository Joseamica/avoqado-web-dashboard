import { describe, it, expect, vi, beforeEach } from 'vitest'

const get = vi.fn()
const post = vi.fn()
const put = vi.fn()
vi.mock('@/api', () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a), put: (...a: unknown[]) => put(...a) },
}))

import {
  getSettings,
  updateSettings,
  getMenuCategories,
  getMenuProducts,
  setMenuAvailability,
  getInbox,
  getToPay,
  acceptOrder,
  rejectOrder,
  markReady,
  markDelivered,
  markDeliveredWithoutArrival,
  cancelOrder,
  pauseOrdering,
  serverMessage,
  onlineOrderingKeys,
  listCardRefunds,
  createCardRefund,
  resolveCardRefund,
  getOnlineOrder,
} from '../onlineOrdering.service'

const base = '/api/v1/dashboard/venues/v1/online-ordering'

describe('onlineOrdering.service', () => {
  beforeEach(() => {
    get.mockReset()
    post.mockReset()
    put.mockReset()
  })

  it('getSettings / updateSettings desenvuelven data.data', async () => {
    get.mockResolvedValue({ data: { data: { enabled: true } } })
    put.mockResolvedValue({ data: { data: { enabled: false } } })
    // D662 v4: pide la forma nueva (`?pausaSola=1`, en la URL: el CORS no deja pasar una cabecera nueva) y anota cuándo salió.
    expect(await getSettings('v1')).toEqual({ enabled: true, enviadoEn: expect.any(Number) })
    expect(get).toHaveBeenCalledWith(`${base}/settings`, { params: { pausaSola: '1' } })
    expect(await updateSettings('v1', { enabled: false })).toEqual({ enabled: false })
    // D661 · Ruling 64: este guardado no se repite solo tras un corte (sólo él; el cliente global no cambia).
    expect(put).toHaveBeenCalledWith(`${base}/settings`, { enabled: false }, { repetible: false })
  })

  it('menú: categorías, productos acotados y disponibilidad', async () => {
    get.mockResolvedValue({ data: { data: { items: [], nextCursor: null, total: 0 } } })
    await getMenuCategories('v1')
    expect(get).toHaveBeenLastCalledWith(`${base}/menu/categories`)
    await getMenuProducts('v1', { categoryId: 'c1', search: 'taco', cursor: 'x', limit: 20 })
    expect(get).toHaveBeenLastCalledWith(`${base}/menu/products`, { params: { categoryId: 'c1', search: 'taco', cursor: 'x', limit: 20 } })
    put.mockResolvedValue({ data: { data: { updated: 3 } } })
    expect(await setMenuAvailability('v1', { availableOnline: true, allProducts: true })).toEqual({ updated: 3 })
    expect(put).toHaveBeenCalledWith(`${base}/menu/availability`, { availableOnline: true, allProducts: true })
  })

  it('getInbox: tray=true manda la cabecera; tray=false no', async () => {
    get.mockResolvedValue({ data: { data: { orders: [] } } })
    await getInbox('v1', { tray: true })
    expect(get).toHaveBeenLastCalledWith(`${base}/orders`, {
      params: { status: 'all', pausaSola: '1' },
      headers: { 'x-online-orders-tray': '1' },
    })
    await getInbox('v1', { tray: false })
    const cfg = get.mock.calls[1][1]
    expect(cfg.params).toEqual({ status: 'all', pausaSola: '1' })
    expect(cfg.headers).toBeUndefined()
  })

  it('hz:be9ff982:D1 · getInbox: la siguiente página de los pagados en espera va con su propio cursor, sin latido', async () => {
    get.mockResolvedValue({ data: { data: { orders: [] } } })
    await getInbox('v1', { tray: false, cursorEnEspera: '2026-12-24T01:00:00.000Z_oo9' })
    expect(get).toHaveBeenLastCalledWith(`${base}/orders`, {
      params: { status: 'all', pausaSola: '1', cursorEnEspera: '2026-12-24T01:00:00.000Z_oo9' },
    })
  })

  it('getToPay: pide siempre los que esperan su hora (`salidas=1`), también al «Cargar más»', async () => {
    // hz:a5bfc2b4:D1: en la URL, como `pausaSola` (el CORS no deja pasar una cabecera nueva). Un servidor viejo lo ignora.
    get.mockResolvedValue({ data: { data: { toDeliver: [] } } })
    expect(await getToPay('v1')).toEqual({ toDeliver: [] })
    expect(get).toHaveBeenLastCalledWith(`${base}/orders/to-pay`, { params: { salidas: 1 } })
    await getToPay('v1', { section: 'toDeliver', cursor: 'CUR1' })
    expect(get).toHaveBeenLastCalledWith(`${base}/orders/to-pay`, { params: { section: 'toDeliver', cursor: 'CUR1', salidas: 1 } })
  })

  it('acciones sobre el pedido', async () => {
    post.mockResolvedValue({ data: { data: { status: 'ACCEPTED' } } })
    await acceptOrder('v1', 'o1', 20)
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/accept`, { estimatedMinutes: 20 })
    await rejectOrder('v1', 'o1', 'CLOSED', 'nota')
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/reject`, { reason: 'CLOSED', note: 'nota' })
    await markReady('v1', 'o1')
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/ready`, {})
    await markDelivered('v1', 'o1')
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/delivered`, {})
    await markDeliveredWithoutArrival('v1', 'o1')
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/entregado-sin-llegada`, {})
    await cancelOrder('v1', 'o1')
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/cancel`, {})
  })

  it('pauseOrdering', async () => {
    post.mockResolvedValue({ data: { data: { pausedUntil: null, manualPause: false } } })
    expect(await pauseOrdering('v1', null)).toEqual({ pausedUntil: null, manualPause: false })
    expect(post).toHaveBeenCalledWith(`${base}/pause`, { minutes: null })
  })

  // ── Fase 2: devolver a la tarjeta (contrato del servidor: monto en PESOS como texto, llave en el encabezado) ──
  it('listCardRefunds: GET …/orders/:orderId/card-refunds, con el `efecto` que va junto a `data` (hz:be9ff982:D1)', async () => {
    get.mockResolvedValue({ data: { data: [{ id: 'r1', amount: '120.50' }] } })
    // Un servidor viejo (o «Mi equipo») no manda `efecto`.
    expect(await listCardRefunds('v1', 'o1')).toEqual({ refunds: [{ id: 'r1', amount: '120.50' }], efecto: undefined })
    expect(get).toHaveBeenLastCalledWith(`${base}/orders/o1/card-refunds`)
    get.mockResolvedValue({ data: { data: [], efecto: 'SIN_LLEGADA' } })
    expect(await listCardRefunds('v1', 'o1')).toEqual({ refunds: [], efecto: 'SIN_LLEGADA' })
  })

  it('createCardRefund: POST …/card-refund con Idempotency-Key y el monto en pesos como texto', async () => {
    post.mockResolvedValue({ data: { data: { status: 'RECORDED', cardRefundStatus: 'RECORDED', replay: false } } })
    const res = await createCardRefund(
      'v1',
      'o1',
      { amount: '120.50', reason: 'RETURNED_GOODS', note: 'faltó un taco', expectedLatestRefundId: 'r1' },
      'llave-123456',
    )
    expect(res).toEqual({ status: 'RECORDED', cardRefundStatus: 'RECORDED', replay: false })
    expect(post).toHaveBeenLastCalledWith(
      `${base}/orders/o1/card-refund`,
      { amount: '120.50', reason: 'RETURNED_GOODS', note: 'faltó un taco', expectedLatestRefundId: 'r1' },
      // D661 · Ruling 61: sin reenvío automático; una respuesta perdida queda en duda y la hoja sólo deja «Reintentar».
      { headers: { 'Idempotency-Key': 'llave-123456' }, repetible: false },
    )
    expect(typeof post.mock.calls[0][1].amount).toBe('string')
  })

  it('resolveCardRefund: POST …/card-refund/:refundId/resolve con el método', async () => {
    post.mockResolvedValue({ data: { data: { status: 'RESOLVED', replay: false } } })
    expect(await resolveCardRefund('v1', 'o1', 'r1', { method: 'CASH' })).toEqual({ status: 'RESOLVED', replay: false })
    expect(post).toHaveBeenLastCalledWith(`${base}/orders/o1/card-refund/r1/resolve`, { method: 'CASH' }, { repetible: true }) // D6: el servidor contesta `replay`
  })

  it('getOnlineOrder: un pedido por su cuenta; 404 ⇒ null (no es pedido en línea), lo demás truena', async () => {
    get.mockResolvedValueOnce({ data: { data: { orderId: 'o1', paymentMode: 'CARD_ONLINE' } } })
    expect(await getOnlineOrder('v1', 'o1')).toEqual({ orderId: 'o1', paymentMode: 'CARD_ONLINE' })
    expect(get).toHaveBeenLastCalledWith(`${base}/orders/o1`)
    get.mockRejectedValueOnce({ response: { status: 404, data: { message: 'Esta cuenta no es un pedido en línea.' } } })
    expect(await getOnlineOrder('v1', 'o2')).toBeNull()
    get.mockRejectedValueOnce({ response: { status: 500, data: {} } })
    await expect(getOnlineOrder('v1', 'o3')).rejects.toBeTruthy()
  })

  it('serverMessage lee las dos formas de error', () => {
    expect(serverMessage({ response: { data: { success: false, code: 'X', error: 'Desde transición' } } }, 'F')).toBe('Desde transición')
    expect(serverMessage({ response: { data: { message: 'Desde global' } } }, 'F')).toBe('Desde global')
    expect(serverMessage(new Error('boom'), 'Respaldo')).toBe('Respaldo')
    expect(serverMessage(undefined, 'Respaldo')).toBe('Respaldo')
  })

  it('llaves de caché', () => {
    expect(onlineOrderingKeys.settings('v')).toEqual(['online-ordering', 'v', 'settings'])
    expect(onlineOrderingKeys.categories('v')).toEqual(['online-ordering', 'v', 'menu', 'categories'])
    expect(onlineOrderingKeys.products('v', { search: 'a' })).toEqual(['online-ordering', 'v', 'menu', 'products', { search: 'a' }])
    expect(onlineOrderingKeys.inbox('v')).toEqual(['online-ordering', 'v', 'inbox'])
    expect(onlineOrderingKeys.order('v', 'o')).toEqual(['online-ordering', 'v', 'order', 'o'])
    expect(onlineOrderingKeys.cardRefunds('v', 'o')).toEqual(['online-ordering', 'v', 'order', 'o', 'card-refunds'])
  })
})
