/**
 * Devolver a la tarjeta (fase 2, bloque D4). El servidor decide el tope y los desenlaces; aquí se prueba lo que el panel promete:
 * la llave y lo que vio el operador (los mismos en el reintento, nuevos en una decisión nueva), el monto en PESOS como texto, el texto de cada desenlace
 * por `cardRefundStatus`, el botón sólo con permiso y cobro con tarjeta, y «Devolver por otro medio» sólo con REVERSED sin resolver.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // `defaultValue` no se pinta: es lo que i18next usa sólo si falta la llave.
    t: (key: string, { defaultValue: _, ...o }: Record<string, unknown> = {}) =>
      Object.keys(o).length ? `${key}|${Object.values(o).join(',')}` : key,
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue-1', fullBasePath: '/venues/t', venue: { name: 'Taquería' } }),
}))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDateTime: (d: string) => `DT(${d})` }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const access = { denied: [] as string[] }
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !access.denied.includes(p) }) }))

const getOnlineOrder = vi.fn()
const listCardRefunds = vi.fn()
const createCardRefund = vi.fn()
const resolveCardRefund = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/onlineOrdering.service')>()
  return {
    ...actual,
    getOnlineOrder: (...a: unknown[]) => getOnlineOrder(...a),
    // hz:be9ff982:D1: la lectura trae la lista y el `efecto`; una prueba que sólo dice la lista es un SERVIDOR que no lo manda.
    listCardRefunds: async (...a: unknown[]) => {
      const r = await listCardRefunds(...a)
      return Array.isArray(r) ? { refunds: r } : r
    },
    createCardRefund: (...a: unknown[]) => createCardRefund(...a),
    resolveCardRefund: (...a: unknown[]) => resolveCardRefund(...a),
  }
})

import enOnline from '@/locales/en/onlineOrdering.json'
import esOnline from '@/locales/es/onlineOrdering.json'
import { Currency } from '@/utils/currency'
import { CardRefundButton, OrderCardRefund } from '../components/CardRefundSheet'
import { olvidarDudas } from '../lib/devolucionEnDuda'

const captured = {
  status: 'CAPTURED',
  amount: 200,
  capturedAmount: 200,
  authorizedAt: '2026-11-02T17:00:00.000Z',
  capturedAt: '2026-11-02T17:05:00.000Z',
}
const order = (over: Record<string, unknown> = {}) =>
  ({
    orderId: 'o1',
    onlineOrderId: 'oo1',
    orderNumber: '101',
    status: 'COMPLETED',
    paymentMode: 'CARD_ONLINE',
    customerName: 'Ana',
    customerPhone: null,
    note: null,
    createdAt: '2026-11-02T17:00:00.000Z',
    acceptDeadlineAt: null,
    estimatedReadyAt: null,
    total: 200,
    remaining: 0,
    paymentStatus: 'PAID',
    needsPrint: false,
    items: [],
    cardStatus: null,
    card: captured,
    rejectReason: null,
    ...over,
  }) as never

const refund = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  status: 'RECORDED',
  amount: '50.00',
  reason: 'RETURNED_GOODS',
  note: null,
  stripeRefundId: 're_1',
  refundPaymentId: 'p-r1',
  feeRefunded: null,
  createdAt: '2026-11-02T18:00:00.000Z',
  reversal: null,
  ...over,
})
const reversal = (resolvedAt: string | null) => ({
  failureReason: 'expired_or_canceled_card',
  detectedAt: '2026-11-02T19:00:00.000Z',
  resolvedMethod: resolvedAt ? 'CASH' : null,
  resolvedAt,
  resolvedNote: null,
})

const http = (status: number, data: object) => Object.assign(new Error('http'), { isAxiosError: true, response: { status, data } })
const networkError = () => Object.assign(new Error('Network Error'), { isAxiosError: true, code: 'ERR_NETWORK' })

const wrap = (ui: React.ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

const listaLeida = async () => {
  await screen.findByRole('dialog')
  await waitFor(() => expect(document.querySelector('[role="dialog"] .animate-pulse')).toBeNull())
}

/** Abre la hoja desde el botón y espera la lista. */
const abrir = async (o = order(), boton = 'cardRefund.open') => {
  const r = wrap(<CardRefundButton venueId="venue-1" order={o} />)
  await userEvent.click(screen.getByRole('button', { name: boton }))
  await waitFor(() => expect(listCardRefunds).toHaveBeenCalled())
  await listaLeida()
  return r
}
const monto = () => screen.getByLabelText('cardRefund.amount') as HTMLInputElement
// `fireEvent` y no `userEvent.type`: teclear letra por letra tarda segundos con la máquina cargada y no prueba nada más aquí.
const escribirMonto = (v: string) => fireEvent.change(monto(), { target: { value: v } })
const motivo = (r = 'OTHER') => userEvent.click(screen.getByRole('button', { name: `refund.reasons.${r}` }))
const devolver = () => userEvent.click(screen.getByRole('button', { name: 'cardRefund.submit' }))
/** Nada que elegir ni que mandar: ni monto, ni destinos, ni motivos, ni nota, ni el botón (y ningún «$0.00»). */
const sinFormulario = () => {
  const hoja = screen.getByRole('dialog')
  const deElegir = /^(refund\.reasons|cardRefund\.(destino|submit|sending|nadie\.submit))/
  expect(within(hoja).queryAllByRole('button', { name: deElegir })).toEqual([])
  expect(within(hoja).queryByLabelText('cardRefund.amount')).toBeNull()
  expect(within(hoja).queryByLabelText('cardRefund.note')).toBeNull()
  expect(hoja).not.toHaveTextContent('$0.00')
}

describe('Devolver a la tarjeta', () => {
  beforeEach(() => {
    for (const f of [getOnlineOrder, listCardRefunds, createCardRefund, resolveCardRefund, toast]) f.mockReset()
    olvidarDudas()
    access.denied = []
    listCardRefunds.mockResolvedValue([])
  })

  // ── Dónde sale el botón ──
  it('en la bandeja: sólo con la tarjeta COBRADA', () => {
    const { unmount } = wrap(<CardRefundButton venueId="venue-1" order={order()} />)
    expect(screen.getByRole('button', { name: 'cardRefund.open' })).toBeInTheDocument()
    unmount()
    wrap(<CardRefundButton venueId="venue-1" order={order({ card: { ...captured, status: 'AUTHORIZED', capturedAmount: null } })} />)
    expect(screen.queryByRole('button', { name: 'cardRefund.open' })).toBeNull()
  })

  it('pagar al recoger nunca tiene «Devolver a la tarjeta»', () => {
    wrap(<CardRefundButton venueId="venue-1" order={order({ paymentMode: 'PAY_AT_PICKUP', card: null })} />)
    expect(screen.queryByRole('button', { name: 'cardRefund.open' })).toBeNull()
  })

  it('🔴 en el detalle de la cuenta: lee el pedido por la ruta de S3 y muestra el botón (la bandeja sólo guarda 24 h)', async () => {
    getOnlineOrder.mockResolvedValue(order())
    wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="WEB" />)
    expect(await screen.findByRole('button', { name: 'cardRefund.open' })).toBeInTheDocument()
    expect(getOnlineOrder).toHaveBeenCalledWith('venue-1', 'o1')
  })

  it('en el detalle de la cuenta: un 404 de S3 (no es pedido en línea) ⇒ sin botón', async () => {
    getOnlineOrder.mockResolvedValue(null)
    wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="WEB" />)
    await waitFor(() => expect(getOnlineOrder).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'cardRefund.open' })).toBeNull()
  })

  it('en el detalle de la cuenta: una cuenta que no es de origen en línea ni se consulta', async () => {
    wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="TPV" />)
    await new Promise(r => setTimeout(r, 20))
    expect(getOnlineOrder).not.toHaveBeenCalled()
  })

  // D661: leer en qué quedó el pedido es de quien ve la cuenta (`orders:read`, lo mismo que pide la ruta del SERVIDOR); devolver,
  // de `payments:refund`. Un gerente sin permiso de devolver sí ve «Devolviendo…».
  it('sin payments:refund no hay botón, pero sí se ve en qué quedó el pedido', async () => {
    access.denied = ['payments:refund']
    getOnlineOrder.mockResolvedValue(order({ requiresAcceptance: false, status: 'READY', refundRequestedAt: '2026-11-02T18:00:00.000Z' }))
    wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="WEB" />)
    expect(await screen.findByText('inbox.card.mark.refunding')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('sin payments:refund y sin marca: no pinta nada (ni un renglón vacío)', async () => {
    access.denied = ['payments:refund']
    getOnlineOrder.mockResolvedValue(order())
    const { container } = wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="WEB" />)
    await waitFor(() => expect(getOnlineOrder).toHaveBeenCalled())
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(container).toBeEmptyDOMElement()
  })

  it('sin orders:read ni se consulta', async () => {
    access.denied = ['orders:read']
    getOnlineOrder.mockResolvedValue(order())
    wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="WEB" />)
    await new Promise(r => setTimeout(r, 20))
    expect(getOnlineOrder).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'cardRefund.open' })).toBeNull()
  })

  // ── La hoja ──
  it('la lista (estado, monto, fecha, motivo) y la pista «Puedes devolver hasta» sin contar lo fallido', async () => {
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r1', status: 'RECORDED', amount: '50.00' }),
      refund({ id: 'r2', status: 'FAILED', amount: '30.00' }),
      refund({ id: 'r3', status: 'RESOLVED', amount: '20.00', reversal: reversal('2026-11-02T19:00:00.000Z') }),
      refund({ id: 'r4', status: 'RESOLVED', amount: '10.00', reversal: reversal('2026-11-02T20:00:00.000Z') }),
      refund({ id: 'r5', status: 'PENDING', amount: '15.50', reason: 'OTHER' }),
    ])
    await abrir()
    const r1 = await screen.findByTestId('card-refund-r1')
    expect(r1).toHaveTextContent(Currency(50))
    expect(r1).toHaveTextContent('cardRefund.outcome.done')
    expect(r1).toHaveTextContent('DT(2026-11-02T18:00:00.000Z)')
    expect(r1).toHaveTextContent('refund.reasons.RETURNED_GOODS')
    expect(screen.getByTestId('card-refund-r2')).toHaveTextContent('cardRefund.outcome.failed')
    expect(screen.getByTestId('card-refund-r5')).toHaveTextContent('cardRefund.outcome.processing')
    // 200 − (50 + 20 + 10 + 15.50) = 104.50
    expect(screen.getByText(`cardRefund.upTo|${Currency(104.5)}`)).toBeInTheDocument()
    expect(monto()).toHaveValue(104.5) // por omisión, lo que queda
  })

  it('🔴 la pista dice lo mismo que el servidor: una que se devolvió por otro medio sigue contando en el libro', async () => {
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r1', status: 'RESOLVED', amount: '30.00', reversal: reversal('2026-11-02T20:00:00.000Z') }),
    ])
    await abrir()
    expect(screen.getByText(`cardRefund.upTo|${Currency(170)}`)).toBeInTheDocument()
  })

  it('hz:866db0a4:D9: con uno que el banco regresó sin cerrar no se ofrece otro: primero se registra; ya registrado, vuelve el formulario', async () => {
    listCardRefunds.mockResolvedValueOnce([refund({ id: 'r1', status: 'REVERSED', amount: '30.00', reversal: reversal(null) })])
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r1', status: 'RESOLVED', amount: '30.00', reversal: reversal('2026-11-02T20:00:00.000Z') }),
    ])
    resolveCardRefund.mockResolvedValue({ status: 'RESOLVED', replay: false })
    await abrir()
    const r1 = await screen.findByTestId('card-refund-r1')
    expect(screen.getByText('cardRefund.reversedFirst')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'cardRefund.submit' })).toBeNull()
    await userEvent.click(within(r1).getByRole('button', { name: 'cardRefund.other.transfer' }))
    await userEvent.click(within(r1).getByRole('button', { name: 'cardRefund.other.confirmYes' }))
    expect(await screen.findByRole('button', { name: 'cardRefund.submit' })).toBeInTheDocument()
    expect(screen.queryByText('cardRefund.reversedFirst')).toBeNull()
  })

  it('hz:866db0a4:D9: con uno regresado y otro en camino, la ventana pide registrar el regresado', async () => {
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r2', status: 'PENDING', amount: '50.00' }),
      refund({ id: 'r1', status: 'REVERSED', amount: '30.00', reversal: reversal(null) }),
    ])
    await abrir()
    expect(screen.getByText('cardRefund.reversedFirst')).toBeInTheDocument()
    expect(screen.queryByText('cardRefund.nadie.inProcess')).toBeNull()
  })

  it('hz:866db0a4:D9: si el banco lo regresa con la ventana abierta, el SERVIDOR lo rechaza, se dice y el formulario se quita', async () => {
    const message = 'El banco regresó un reembolso de $30.00 de este pedido.'
    listCardRefunds.mockResolvedValueOnce([
      refund({ id: 'r1', status: 'RECORDED', amount: '30.00', createdAt: '2026-11-01T10:00:00.000Z' }),
    ])
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', status: 'REVERSED', amount: '30.00', reversal: reversal(null) })])
    createCardRefund.mockRejectedValue(http(409, { code: 'CARD_REFUND_REVERSAL_OPEN', message }))
    await abrir()
    escribirMonto('50')
    await motivo('OTHER')
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: message, variant: 'destructive' }))
    expect(await screen.findByText('cardRefund.reversedFirst')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'cardRefund.submit' })).toBeNull()
    expect(createCardRefund).toHaveBeenCalledTimes(1)
  })

  it('🔴 el monto viaja en PESOS como texto con 2 decimales, con la llave en el encabezado', async () => {
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('120.5')
    await motivo('CANCELLED_ORDER')
    fireEvent.change(screen.getByLabelText('cardRefund.note'), { target: { value: 'faltó un taco' } })
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
    const [venueId, orderId, body, key] = createCardRefund.mock.calls[0]
    expect([venueId, orderId]).toEqual(['venue-1', 'o1'])
    expect(body).toEqual({ amount: '120.50', reason: 'CANCELLED_ORDER', note: 'faltó un taco', expectedLatestRefundId: null })
    expect(key).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })

  it('sin motivo o con un monto inválido no se puede devolver', async () => {
    await abrir()
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeDisabled() // falta el motivo
    await motivo()
    escribirMonto('0')
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeDisabled()
    expect(screen.getByText('cardRefund.amountInvalid')).toBeInTheDocument()
  })

  it('🔴 dos clics pegados mandan UNA sola petición, no dependen del replay del servidor', async () => {
    let termina: (v: unknown) => void = () => {}
    createCardRefund.mockImplementation(() => new Promise(r => (termina = r)))
    await abrir()
    await motivo()
    const boton = screen.getByRole('button', { name: 'cardRefund.submit' })
    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'cardRefund.sending' })).toBeDisabled())
    expect(createCardRefund).toHaveBeenCalledTimes(1)
    await act(async () => termina({ status: 'RECORDED', cardRefundStatus: 'RECORDED', cardRefundId: 'r9', refundId: 'p9', replay: false }))
  })

  // Ruling 61: sin respuesta, la hoja se queda con lo enviado (monto, motivo, nota y llave): sólo «Reintentar» (lo mismo) y «Cerrar».
  const reintentar = () => userEvent.click(screen.getByRole('button', { name: 'cardRefund.retry' }))

  it('🔴 sin respuesta, «Reintentar» lleva la MISMA llave y lo mismo que vio; mientras tanto no se cambia el monto', async () => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', status: 'FAILED' })])
    createCardRefund
      .mockRejectedValueOnce(networkError())
      .mockResolvedValue({ status: 'RECORDED', cardRefundStatus: 'RECORDED', cardRefundId: 'r9', refundId: 'p9', replay: true })
    await abrir()
    await motivo()
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' })))
    expect(monto()).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'cardRefund.submit' })).toBeNull()
    await reintentar()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    const [p1, p2] = createCardRefund.mock.calls
    expect(p2[3]).toBe(p1[3])
    expect(p2[2]).toEqual(p1[2])
    expect(p1[2].expectedLatestRefundId).toBe('r1')
    // Con la respuesta definitiva se desbloquea.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
  })

  it('🔴 un 408 también es duda: conserva la llave', async () => {
    createCardRefund.mockRejectedValueOnce(http(408, {}))
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: true,
    })
    await abrir()
    await motivo()
    await devolver()
    // Limpieza final: el SERVIDOR sí contestó (408): no se dice «No hubo respuesta», sino que la respuesta no fue definitiva.
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.notDefinitive' })))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' }))
    await reintentar()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    expect(createCardRefund.mock.calls[1][3]).toBe(createCardRefund.mock.calls[0][3])
  })

  it('🔴 un 5xx sin código no dice «No hubo respuesta» (el SERVIDOR contestó); sin respuesta, sí', async () => {
    expect(esOnline.cardRefund.notDefinitive).toBe('La respuesta no fue definitiva. Reintenta con lo mismo: no se reembolsa dos veces.')
    createCardRefund.mockRejectedValueOnce(http(500, {}))
    const { unmount } = await abrir()
    await motivo()
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.notDefinitive' })))
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' }))
    unmount()
    olvidarDudas()
    toast.mockReset()
    createCardRefund.mockRejectedValueOnce(networkError())
    await abrir()
    await motivo()
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' })))
  })

  // Limpieza final: la duda es de UNA llave. La respuesta tardía de una llave vieja (de una hoja ya cerrada) no suelta la de un envío nuevo.
  it('🔴 la respuesta tardía de una llave vieja no suelta la duda de un envío más nuevo', async () => {
    let terminaVieja: (v: unknown) => void = () => {}
    createCardRefund
      .mockImplementationOnce(() => new Promise(r => (terminaVieja = r))) // la primera llave, en camino
      .mockImplementationOnce(() => new Promise(() => {})) // la segunda, en camino
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <CardRefundButton venueId="venue-1" order={order()} />
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    await listaLeida()
    escribirMonto('50')
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
    // La lista ya trae la fila de esa primera devolución: se sabe qué pasó y la duda se suelta.
    listCardRefunds.mockResolvedValue([refund({ id: 'r9', status: 'RECORDED', amount: '50.00' })])
    await act(async () => {
      await qc.invalidateQueries()
    })
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Otra hoja manda otra devolución (otra llave), que se queda en camino.
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    await listaLeida()
    escribirMonto('40')
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    expect(createCardRefund.mock.calls[1][3]).not.toBe(createCardRefund.mock.calls[0][3])
    // Llega, tarde, la respuesta definitiva de la PRIMERA llave.
    await act(async () =>
      terminaVieja({ status: 'RECORDED', cardRefundStatus: 'RECORDED', cardRefundId: 'r9', refundId: 'p9', replay: false }),
    )
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    await listaLeida()
    // La segunda sigue sin respuesta: la hoja sigue fija.
    expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeInTheDocument()
    expect(monto()).toHaveValue(40)
  })

  it('un 4xx muestra el texto del servidor y el siguiente intento es una operación nueva (otra llave)', async () => {
    createCardRefund.mockRejectedValueOnce(
      http(400, { code: 'CARD_REFUND_EXCEEDS_REMAINING', message: 'Sólo quedan $124.50 por devolver.' }),
    )
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    await motivo()
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Sólo quedan $124.50 por devolver.', variant: 'destructive' }))
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    expect(createCardRefund.mock.calls[1][3]).not.toBe(createCardRefund.mock.calls[0][3])
  })

  it.each([
    [{ status: 'RECORDED', cardRefundStatus: 'RECORDED', replay: false }, 'cardRefund.outcome.done'],
    [{ status: 'PENDING', cardRefundStatus: 'PENDING', replay: false }, 'cardRefund.outcome.processing'],
    [{ status: 'FAILED', cardRefundStatus: 'FAILED', replay: false }, 'cardRefund.outcome.failed'],
    [{ status: 'FAILED', cardRefundStatus: 'CANCELED', replay: false }, 'cardRefund.outcome.failed'],
    // Codex plan r1 #8: en una repetición `status` dice RECORDED también para REVERSED y RESOLVED: manda `cardRefundStatus`.
    [{ status: 'RECORDED', cardRefundStatus: 'REVERSED', replay: true }, 'cardRefund.outcome.reversed'],
    [{ status: 'RECORDED', cardRefundStatus: 'RESOLVED', replay: true }, 'cardRefund.outcome.resolved'],
    [{ status: 'UNKNOWN', cardRefundStatus: 'REQUESTED', replay: false }, 'cardRefund.outcome.unknown'],
    [{ status: 'UNKNOWN', cardRefundStatus: 'SUCCEEDED', replay: false }, 'cardRefund.outcome.unknown'],
    [{ status: 'RECORDED', cardRefundStatus: 'ALGO_NUEVO', replay: false }, 'cardRefund.outcome.unknown'],
  ])('desenlace %j ⇒ %s, y vuelve a leer la lista', async (res, text) => {
    createCardRefund.mockResolvedValue({ cardRefundId: 'r9', refundId: null, ...res })
    await abrir()
    await motivo()
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: text })))
    // abrir + releer después del desenlace
    await waitFor(() => expect(listCardRefunds.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  // ── Codex panel r4 y diseño r1: el SERVIDOR decide con lo que el operador vio; el navegador no recuerda nada ──
  it('🔴 manda lo que el operador vio y NO relee la lista al enviar: una relectura nunca renueva su decisión', async () => {
    let lecturasAlEnviar = -1
    createCardRefund.mockImplementation(async () => {
      lecturasAlEnviar = listCardRefunds.mock.calls.length
      return { status: 'RECORDED', cardRefundStatus: 'RECORDED', cardRefundId: 'r9', refundId: 'p9', replay: false }
    })
    await abrir()
    await motivo()
    const lecturas = listCardRefunds.mock.calls.length
    listCardRefunds.mockResolvedValue([refund({ id: 'r-de-otro' })])
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
    expect(createCardRefund.mock.calls[0][2].expectedLatestRefundId).toBeNull()
    expect(lecturasAlEnviar).toBe(lecturas)
  })

  it('🔴 409 CARD_REFUND_STALE_VIEW: avisa, limpia, relee; lo siguiente es una decisión nueva con otra llave y lo nuevo que vio', async () => {
    createCardRefund.mockRejectedValueOnce(http(409, { code: 'CARD_REFUND_STALE_VIEW', message: 'Hubo otra devolución.' }))
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('50')
    await motivo()
    listCardRefunds.mockResolvedValue([refund({ id: 'r-de-otro', amount: '10.00' })])
    await devolver()
    expect(await screen.findByText('cardRefund.changed')).toBeInTheDocument()
    expect(await screen.findByTestId('card-refund-r-de-otro')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeDisabled() // el motivo se limpió
    expect(toast).not.toHaveBeenCalled()
    escribirMonto('50')
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    const [p1, p2] = createCardRefund.mock.calls
    expect(p2[3]).not.toBe(p1[3])
    expect(p2[2].expectedLatestRefundId).toBe('r-de-otro')
    await waitFor(() => expect(screen.queryByText('cardRefund.changed')).toBeNull())
  })

  it('🔴 si la lista cambia con la hoja abierta: avisa, limpia y olvida el intento en duda', async () => {
    createCardRefund.mockRejectedValueOnce(networkError())
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <CardRefundButton venueId="venue-1" order={order()} />
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    await listaLeida()
    await motivo()
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' })))
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', amount: '10.00' })])
    await qc.invalidateQueries()
    expect(await screen.findByText('cardRefund.changed')).toBeInTheDocument()
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    const [p1, p2] = createCardRefund.mock.calls
    expect(p2[3]).not.toBe(p1[3])
    expect(p2[2].expectedLatestRefundId).toBe('r1')
  })

  it('🔴 sin leer la lista no se manda: dice por qué y no hay formulario', async () => {
    listCardRefunds.mockRejectedValue(networkError())
    await abrir()
    expect(await screen.findByText('cardRefund.loadFailed')).toBeInTheDocument()
    expect(screen.queryByText('cardRefund.loading')).toBeNull() // falló: no está cargando
    sinFormulario()
    listCardRefunds.mockResolvedValue([])
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.reload' }))
    await waitFor(() => expect(screen.queryByText('cardRefund.loadFailed')).toBeNull())
    await motivo()
    await waitFor(() => expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeEnabled())
  })

  // hz:be9ff982:D1 (recorrido en navegador): con la red lenta decía «Reembolsar $0.00», dejaba elegir y al llegar la lectura lo borraba.
  it.each([
    ['«Mi equipo»', {}, 'cardRefund.open'],
    ['«Nadie»', { requiresAcceptance: false }, 'cardRefund.nadie.open'],
  ])('🔴 %s: mientras no llega la primera lectura dice que carga; se elige ya con la lista a la vista', async (_n, over, boton) => {
    expect(esOnline.cardRefund.loading).toBe('Cargando los reembolsos de este pedido…')
    expect(enOnline.cardRefund.loading).toBe("Loading this order's refunds…")
    let llega: (v: unknown) => void = () => {}
    listCardRefunds.mockImplementation(() => new Promise(r => (llega = r)))
    wrap(<CardRefundButton venueId="venue-1" order={order(over)} />)
    await userEvent.click(screen.getByRole('button', { name: boton }))
    expect(await screen.findByText('cardRefund.loading')).toBeInTheDocument()
    sinFormulario()
    await act(async () => llega([]))
    expect(await screen.findByRole('button', { name: 'refund.reasons.OTHER' })).toBeEnabled()
    expect(screen.queryByText('cardRefund.loading')).toBeNull()
  })

  // hz:be9ff982:D1 (recorrido en navegador): con «Ya no queda nada por reembolsar» seguían los destinos y los motivos.
  it('«Mi equipo» sin nada por reembolsar: sólo el historial y lo que pasó', async () => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', amount: '150.00' }), refund({ id: 'r2', amount: '50.00' })])
    await abrir()
    expect(screen.getByTestId('card-refund-r2')).toBeInTheDocument()
    expect(await screen.findByText('cardRefund.nadie.nothingLeft')).toBeInTheDocument()
    sinFormulario()
  })

  it('🔴 con una lista vieja en caché tampoco se manda: hasta que la lectura de esta apertura termine', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 }, mutations: { retry: false } } })
    qc.setQueryData(['online-ordering', 'venue-1', 'order', 'o1', 'card-refunds'], { refunds: [refund({ id: 'vieja', amount: '10.00' })] })
    listCardRefunds.mockRejectedValue(networkError())
    render(
      <QueryClientProvider client={qc}>
        <CardRefundButton venueId="venue-1" order={order()} />
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    await waitFor(() => expect(listCardRefunds).toHaveBeenCalled())
    expect(await screen.findByText('cardRefund.loadFailed')).toBeInTheDocument()
    expect(screen.getByTestId('card-refund-vieja')).toBeInTheDocument() // lo leído sigue a la vista; con él no se decide
    sinFormulario()
  })

  it('🔴 respuesta perdida, cerrar y reabrir: el formulario nace vacío y lo nuevo que vio viaja con otra llave', async () => {
    createCardRefund.mockRejectedValueOnce(networkError())
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('50')
    await motivo()
    fireEvent.change(screen.getByLabelText('cardRefund.note'), { target: { value: 'hola' } })
    await devolver()
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' })))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r1', status: 'RECORDED', amount: '50.00', createdAt: new Date(Date.now() - 11 * 60_000).toISOString() }),
    ])
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    expect(await screen.findByTestId('card-refund-r1')).toBeInTheDocument()
    await listaLeida()
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeDisabled()
    expect((screen.getByLabelText('cardRefund.note') as HTMLTextAreaElement).value).toBe('')
    expect(Number(monto().value)).toBe(150) // la pista de lo que queda, no los $50 de antes
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    expect(createCardRefund.mock.calls[1][3]).not.toBe(createCardRefund.mock.calls[0][3])
    expect(createCardRefund.mock.calls[1][2].expectedLatestRefundId).toBe('r1')
  })

  it('una devolución propia que se anotó limpia todo sin aviso, y la siguiente sale de lo nuevo que vio', async () => {
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('50')
    await motivo()
    listCardRefunds.mockResolvedValue([refund({ id: 'r9', amount: '50.00', createdAt: new Date(Date.now() - 11 * 60_000).toISOString() })])
    await devolver()
    expect(await screen.findByTestId('card-refund-r9')).toBeInTheDocument()
    await waitFor(() => expect(Number(monto().value)).toBe(150))
    expect(screen.queryByText('cardRefund.changed')).toBeNull()
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    expect(createCardRefund.mock.calls[1][2].expectedLatestRefundId).toBe('r9')
    expect(createCardRefund.mock.calls[1][3]).not.toBe(createCardRefund.mock.calls[0][3])
  })

  it('🔴 FAILED tardío con otra devolución ya hecha: limpia el formulario; lo siguiente es una decisión nueva sobre lo nuevo que vio', async () => {
    createCardRefund.mockResolvedValueOnce({
      status: 'FAILED',
      cardRefundStatus: 'FAILED',
      cardRefundId: 'rf',
      refundId: null,
      replay: false,
    })
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('50')
    await motivo()
    fireEvent.change(screen.getByLabelText('cardRefund.note'), { target: { value: 'hola' } })
    const hace11 = new Date(Date.now() - 11 * 60_000).toISOString()
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r-de-otro', status: 'RECORDED', amount: '50.00', createdAt: hace11 }),
      refund({ id: 'rf', status: 'FAILED', amount: '50.00', createdAt: hace11 }),
    ])
    await devolver()
    expect(await screen.findByTestId('card-refund-r-de-otro')).toBeInTheDocument()
    await waitFor(() => expect(Number(monto().value)).toBe(150))
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeDisabled() // el motivo se limpió
    expect((screen.getByLabelText('cardRefund.note') as HTMLTextAreaElement).value).toBe('')
    await motivo()
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
    expect(createCardRefund.mock.calls[1][3]).not.toBe(createCardRefund.mock.calls[0][3])
    expect(createCardRefund.mock.calls[1][2].expectedLatestRefundId).toBe('r-de-otro')
  })

  it('🔴 si falla una relectura el historial se oculta: no se manda, y «Volver a cargar» lo recupera', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <CardRefundButton venueId="venue-1" order={order()} />
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.open' }))
    await listaLeida()
    await motivo()
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeEnabled()
    listCardRefunds.mockRejectedValue(networkError())
    await qc.invalidateQueries()
    expect(await screen.findByText('cardRefund.loadFailed')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeDisabled()
    listCardRefunds.mockResolvedValue([])
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.reload' }))
    await waitFor(() => expect(screen.queryByText('cardRefund.loadFailed')).toBeNull())
    expect(screen.getByRole('button', { name: 'cardRefund.submit' })).toBeEnabled()
  })

  it.each([
    ['REQUESTED', 'cardRefund.outcome.sending'],
    ['SENDING', 'cardRefund.outcome.sending'],
    ['PENDING', 'cardRefund.outcome.processing'],
  ])('en la lista, %s dice %s: sólo PENDING afirma que Stripe ya la tiene', async (status, text) => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', status })])
    await abrir()
    expect(await within(await screen.findByTestId('card-refund-r1')).findByText(text)).toBeInTheDocument()
  })

  it('🔴 si la lista trae una devolución del MISMO monto de hace 2 min, pide confirmar OTRA', async () => {
    const hace2 = new Date(Date.now() - 2 * 60_000).toISOString()
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', amount: '50.00', status: 'RECORDED', createdAt: hace2 })])
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('50')
    await motivo('OTHER')
    await devolver()
    expect(await screen.findByText(`cardRefund.confirmAnother|${Currency(50)},2`)).toBeInTheDocument()
    expect(createCardRefund).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'cardRefund.confirmYes' }))
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
    expect(createCardRefund.mock.calls[0][2]).toEqual({ amount: '50.00', reason: 'OTHER', expectedLatestRefundId: 'r1' })
  })

  it.each([
    ['FAILED (no se devolvió)', { status: 'FAILED', createdAt: new Date(Date.now() - 2 * 60_000).toISOString() }],
    ['de hace más de 10 min', { status: 'RECORDED', createdAt: new Date(Date.now() - 11 * 60_000).toISOString() }],
    ['de otro monto', { status: 'RECORDED', amount: '40.00', createdAt: new Date(Date.now() - 2 * 60_000).toISOString() }],
  ])('una devolución %s no pide confirmar', async (_n, over) => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r1', amount: '50.00', ...over })])
    createCardRefund.mockResolvedValue({
      status: 'RECORDED',
      cardRefundStatus: 'RECORDED',
      cardRefundId: 'r9',
      refundId: 'p9',
      replay: false,
    })
    await abrir()
    escribirMonto('50')
    await motivo('OTHER')
    await devolver()
    await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(/^cardRefund\.confirmAnother/)).toBeNull()
  })

  // ── Devolver por otro medio ──
  it('«Devolver por otro medio» sólo en una REVERSED sin resolver: efectivo de la caja y transferencia', async () => {
    listCardRefunds.mockResolvedValue([
      refund({ id: 'r1', status: 'RECORDED' }),
      refund({ id: 'r2', status: 'REVERSED', reversal: reversal(null) }),
      refund({ id: 'r3', status: 'RESOLVED', reversal: reversal('2026-11-02T20:00:00.000Z') }),
    ])
    resolveCardRefund.mockResolvedValue({ status: 'RESOLVED', replay: false })
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    expect(r2).toHaveTextContent('cardRefund.outcome.reversed')
    for (const id of ['card-refund-r1', 'card-refund-r3'])
      expect(within(screen.getByTestId(id)).queryByRole('button', { name: 'cardRefund.other.cash' })).toBeNull()
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.cash' }))
    // No se anota con un toque: sale de la caja y no se deshace.
    expect(within(r2).getByText(`cardRefund.other.confirmCASH|${Currency(50)}`)).toBeInTheDocument()
    expect(resolveCardRefund).not.toHaveBeenCalled()
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.confirmNo' }))
    expect(resolveCardRefund).not.toHaveBeenCalled()
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.cash' }))
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.confirmYes' }))
    await waitFor(() => expect(resolveCardRefund).toHaveBeenCalledWith('venue-1', 'o1', 'r2', { method: 'CASH' }))
    // D668: se registra ANTES de dar el dinero; el éxito dice que ahora sí se entrega.
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: `cardRefund.other.doneCASH|${Currency(50)}` }))
    await waitFor(() => expect(listCardRefunds).toHaveBeenCalledTimes(2))
    await userEvent.click(await within(r2).findByRole('button', { name: 'cardRefund.other.transfer' }))
    expect(within(r2).getByText(`cardRefund.other.confirmBANK_TRANSFER|${Currency(50)}`)).toBeInTheDocument()
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.confirmYes' }))
    await waitFor(() => expect(resolveCardRefund).toHaveBeenLastCalledWith('venue-1', 'o1', 'r2', { method: 'BANK_TRANSFER' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: `cardRefund.other.doneBANK_TRANSFER|${Currency(50)}` }))
  })

  // D668: la confirmación va ANTES de entregar el dinero (con la revisión de Stripe del SERVIDOR, un 409 llega antes de darlo, no
  // después). Los textos no prometen esa revisión: esta rama puede unirse antes que el SERVIDOR.
  it('«Devolver por otro medio»: la confirmación pregunta ANTES de dar el dinero y el éxito dice que ahora sí se entrega', () => {
    const es = esOnline.cardRefund.other
    const en = enOnline.cardRefund.other
    expect(es.confirmCASH).toBe(
      'Antes de darle el dinero: ¿registras que le devuelves {{amount}} en efectivo de la caja abierta? No se puede deshacer.',
    )
    expect(es.confirmBANK_TRANSFER).toBe('Antes de transferir: ¿registras que le transfieres {{amount}} al cliente? No se puede deshacer.')
    expect(es.confirmYes).toBe('Sí, registrar')
    expect(es.doneCASH).toBe('Registrado: ahora sí, dale {{amount}} al cliente')
    expect(es.doneBANK_TRANSFER).toBe('Registrado: ahora sí, transfiérele {{amount}} al cliente')
    expect(es.doneReplay).toBe('Ya estaba registrada: revisa si ya se le entregó; no se lo des otra vez')
    expect(en.confirmCASH).toBe(
      "Before you hand over the money: record that you're returning {{amount}} in cash from the open drawer? It can't be undone.",
    )
    expect(en.confirmBANK_TRANSFER).toBe(
      "Before you transfer: record that you're transferring {{amount}} to the customer? It can't be undone.",
    )
    expect(en.confirmYes).toBe('Yes, record it')
    expect(en.doneCASH).toBe('Recorded: now give the customer {{amount}}')
    expect(en.doneBANK_TRANSFER).toBe('Recorded: now transfer {{amount}} to the customer')
    expect(en.doneReplay).toBe("It was already recorded: check whether the customer already got it; don't give it again")
    for (const t of [es.confirmCASH, es.confirmBANK_TRANSFER, en.confirmCASH, en.confirmBANK_TRANSFER]) expect(t).not.toMatch(/Stripe/)
  })

  it('«Devolver por otro medio» repetido (replay): «ya estaba registrada», nunca «ahora sí, dale…»', async () => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r2', status: 'REVERSED', reversal: reversal(null) })])
    resolveCardRefund.mockResolvedValue({ status: 'RESOLVED', replay: true })
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.cash' }))
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.confirmYes' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'cardRefund.other.doneReplay' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  // Full-testing ronda 2 (21-nov): un doble clic en «Sí, registrar» mandaba 2 POST. El SERVIDOR pagaba una vez, pero la cajera veía
  // «Registrado: ahora sí, dale…» y luego «Ya estaba registrada: … no se lo des otra vez».
  it('«Devolver por otro medio»: un doble clic en «Sí, registrar» manda UNA petición y un solo aviso', async () => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r2', status: 'REVERSED', reversal: reversal(null) })])
    resolveCardRefund.mockResolvedValue({ status: 'RESOLVED', replay: false })
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.cash' }))
    const si = within(r2).getByRole('button', { name: 'cardRefund.other.confirmYes' })
    act(() => {
      fireEvent.click(si)
      fireEvent.click(si)
    })
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: `cardRefund.other.doneCASH|${Currency(50)}` }))
    await act(() => new Promise(r => setTimeout(r, 20)))
    expect(resolveCardRefund).toHaveBeenCalledTimes(1)
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('«Devolver por otro medio» con 409 EXTERNAL_REFUND_DETECTED: el texto del servidor, sin éxito', async () => {
    const message = 'Este cobro ya tiene $50.00 devueltos directo en Stripe: no pagues los $50.00 otra vez.'
    listCardRefunds.mockResolvedValue([refund({ id: 'r2', status: 'REVERSED', reversal: reversal(null) })])
    resolveCardRefund.mockRejectedValue(http(409, { code: 'EXTERNAL_REFUND_DETECTED', message }))
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.cash' }))
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.confirmYes' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: message, variant: 'destructive' }))
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('sin payments:refund-to-cash no hay «Efectivo de la caja», sí «Transferencia»', async () => {
    access.denied = ['payments:refund-to-cash']
    listCardRefunds.mockResolvedValue([refund({ id: 'r2', status: 'REVERSED', reversal: reversal(null) })])
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    expect(within(r2).queryByRole('button', { name: 'cardRefund.other.cash' })).toBeNull()
    expect(within(r2).getByRole('button', { name: 'cardRefund.other.transfer' })).toBeInTheDocument()
  })

  it('una REVERSED ya resuelta no ofrece «Devolver por otro medio»', async () => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r2', status: 'REVERSED', reversal: reversal('2026-11-02T20:00:00.000Z') })])
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    expect(within(r2).queryByRole('button', { name: 'cardRefund.other.transfer' })).toBeNull()
  })

  it('409 CASH_DRAWER_NOT_OPEN muestra el texto del servidor', async () => {
    listCardRefunds.mockResolvedValue([refund({ id: 'r2', status: 'REVERSED', reversal: reversal(null) })])
    resolveCardRefund.mockRejectedValue(http(409, { code: 'CASH_DRAWER_NOT_OPEN', message: 'Abre la caja para devolver en efectivo.' }))
    await abrir()
    const r2 = await screen.findByTestId('card-refund-r2')
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.cash' }))
    await userEvent.click(within(r2).getByRole('button', { name: 'cardRefund.other.confirmYes' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Abre la caja para devolver en efectivo.', variant: 'destructive' }))
  })

  // ── D661 · «Nadie» (los pedidos que entran solos): se devuelve completo, a saldo a favor o a su tarjeta ──
  describe('D661 · «Nadie»: devolver completo, a saldo a favor o a su tarjeta', () => {
    const nadieOrder = (over: Record<string, unknown> = {}) =>
      order({
        requiresAcceptance: false,
        orderNumber: 'W7KQ2',
        status: 'ACCEPTED',
        total: 250,
        card: { ...captured, amount: 250, capturedAmount: 250 },
        ...over,
      })
    const abrirNadie = (o = nadieOrder()) => abrir(o, 'cardRefund.nadie.cancelAndRefund')
    const destino = (d: 'saldo' | 'tarjeta') =>
      screen.getByRole('button', { name: d === 'tarjeta' ? 'cardRefund.destino.card' : 'cardRefund.destino.storeCredit|Taquería' })
    // Ruling 101: el botón dice a dónde va el dinero («… a la tarjeta» / «… como saldo a favor»); sin destino elegido, sólo el monto.
    const devolverTodo = () =>
      screen.getByRole('button', {
        name: n => /^cardRefund\.nadie\.submit(Card|StoreCredit)?\|/.test(n) && n.endsWith(`|${Currency(250)}`),
      })
    const recorded = { status: 'RECORDED', cardRefundStatus: 'RECORDED', cardRefundId: 'r9', refundId: 'p9', replay: false }

    it('el botón: por entregar «Cancelar y devolver»; ya cerrado, «Devolver»; «Mi equipo» sigue en «Devolver a la tarjeta»', () => {
      const { unmount } = wrap(<CardRefundButton venueId="venue-1" order={nadieOrder({ status: 'READY' })} />)
      expect(screen.getByRole('button', { name: 'cardRefund.nadie.cancelAndRefund' })).toBeInTheDocument()
      unmount()
      const cerrado = nadieOrder({ status: 'COMPLETED', notPickedUpAt: '2026-11-03T10:00:05.000Z' })
      const { unmount: desmontar } = wrap(<CardRefundButton venueId="venue-1" order={cerrado} />)
      expect(screen.getByRole('button', { name: 'cardRefund.nadie.open' })).toBeInTheDocument()
      desmontar()
      wrap(<CardRefundButton venueId="venue-1" order={order()} />)
      expect(screen.getByRole('button', { name: 'cardRefund.open' })).toBeInTheDocument()
    })

    // hz:be9ff982:D1 (recorrido en navegador): ya reembolsado completo seguía diciendo «Reembolsar».
    it.each([
      ['reembolsado', { refundedAt: '2026-11-03T10:00:05.000Z' }, 'cardRefund.nadie.ver'],
      ['pagado en efectivo tras la reversa', { refund: { status: 'DONE', medio: 'EFECTIVO' } }, 'cardRefund.nadie.ver'],
      ['pagado por transferencia', { refund: { status: 'DONE', medio: 'TRANSFERENCIA' } }, 'cardRefund.nadie.ver'],
      // El banco lo regresó: todavía hay que pagarlo por otro medio, desde esta ventana.
      [
        'regresado por el banco',
        { refundedAt: '2026-11-03T10:00:05.000Z', refund: { status: 'REVERSED', medio: 'TARJETA' } },
        'cardRefund.nadie.open',
      ],
      ['en camino', { refundRequestedAt: '2026-11-03T10:00:05.000Z' }, 'cardRefund.nadie.open'],
    ])('el botón de uno %s', (_n, over, nombre) => {
      expect(esOnline.cardRefund.nadie.ver).toBe('Ver reembolso')
      expect(enOnline.cardRefund.nadie.ver).toBe('View refund')
      wrap(<CardRefundButton venueId="venue-1" order={nadieOrder({ status: 'COMPLETED', ...over })} />)
      expect(screen.getByRole('button', { name: nombre })).toBeInTheDocument()
    })

    it('elige «Saldo a favor en <negocio>» o «A su tarjeta»; con tarjeta, aviso de la comisión de Stripe', async () => {
      expect(esOnline.cardRefund.destino.storeCredit).toBe('Saldo a favor en {{negocio}}')
      expect(esOnline.cardRefund.destino.card).toBe('A su tarjeta')
      expect(esOnline.cardRefund.destino.cardFee).toBe('Con tarjeta, el negocio no recupera la comisión de Stripe de este cobro.')
      await abrirNadie()
      await motivo()
      // Regla 16 del repo: lo que un recorrido guiado señala lleva su `data-tour` estable.
      expect(destino('saldo')).toHaveAttribute('data-tour', 'online-order-refund-store-credit')
      expect(destino('tarjeta')).toHaveAttribute('data-tour', 'online-order-refund-card')
      // Nada viene elegido: la decisión es de quien devuelve (decisión 3 del founder).
      expect(destino('saldo')).toHaveAttribute('aria-pressed', 'false')
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'false')
      expect(devolverTodo()).toBeDisabled()
      expect(screen.queryByText('cardRefund.destino.cardFee')).toBeNull()
      await userEvent.click(destino('tarjeta'))
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByText('cardRefund.destino.cardFee')).toBeInTheDocument()
      expect(devolverTodo()).toBeEnabled()
      await userEvent.click(destino('saldo'))
      expect(screen.queryByText('cardRefund.destino.cardFee')).toBeNull()
      expect(screen.getByText('cardRefund.destino.storeCreditHelp|Taquería')).toBeInTheDocument()
      expect(devolverTodo()).toBeEnabled()
    })

    it('«Cancelar y devolver» antes de cerrarse recuerda avisar a cocina; ya cerrado o en «Mi equipo», no', async () => {
      expect(esOnline.cardRefund.nadie.kitchen).toBe('Si ya se está preparando, avísale a cocina.')
      const { unmount } = await abrirNadie()
      // En la descripción de la hoja, como su propio renglón.
      const dialogo = screen.getByRole('dialog')
      const descripcion = document.getElementById(dialogo.getAttribute('aria-describedby') ?? '') as HTMLElement
      expect(within(descripcion).getByText('cardRefund.nadie.kitchen')).toBeInTheDocument()
      unmount()
      const { unmount: desmontar } = await abrir(nadieOrder({ status: 'COMPLETED' }), 'cardRefund.nadie.open')
      expect(screen.queryByText('cardRefund.nadie.kitchen')).toBeNull()
      desmontar()
      await abrir(order({ status: 'ACCEPTED' }))
      expect(screen.queryByText('cardRefund.nadie.kitchen')).toBeNull()
    })

    it('«Nadie»: monto total fijo; «Mi equipo»: editable', async () => {
      createCardRefund.mockResolvedValue({ ...recorded, cardRefundStatus: 'RESOLVED' })
      const { unmount } = await abrirNadie()
      // Sin campo para escribir: se devuelve lo que queda (el 100 %); el servidor contesta FULL_REFUND_ONLY a otra cosa.
      expect(screen.queryByLabelText('cardRefund.amount')).toBeNull()
      expect(screen.getByText(`cardRefund.nadie.amount|${Currency(250)}`)).toBeInTheDocument()
      await userEvent.click(destino('tarjeta'))
      await motivo('CANCELLED_ORDER')
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
      expect(createCardRefund.mock.calls[0][2].amount).toBe('250.00')
      unmount()
      // «Mi equipo»: el monto se escribe, como siempre, y no hay destino.
      await abrir()
      escribirMonto('50')
      expect(monto()).toHaveValue(50)
      expect(screen.queryByRole('button', { name: 'cardRefund.destino.card' })).toBeNull()
    })

    it('createCardRefund manda destino', async () => {
      createCardRefund.mockResolvedValue({ ...recorded, cardRefundStatus: 'RESOLVED' })
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo('CANCELLED_ORDER')
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
      expect(createCardRefund.mock.calls[0][2]).toEqual({
        amount: '250.00',
        reason: 'CANCELLED_ORDER',
        destino: 'STORE_CREDIT',
        expectedLatestRefundId: null,
      })
      // A saldo a favor el desenlace dice eso (RESOLVED en la tarjeta significa «ya se devolvió por otro medio»).
      await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.outcome.storeCredit' })))
    })

    it.each([
      [
        'STORE_CREDIT_CUSTOMER_REQUIRED',
        400,
        'Este pedido no tiene un cliente con cuenta: no hay a quién abonarle el saldo a favor. Puedes devolverlo a su tarjeta; no se aplicó nada.',
      ],
      [
        'STORE_CREDIT_CUSTOMER_PHONE_REQUIRED',
        400,
        'Ana pagó este pedido sin un teléfono verificado y todavía no tiene saldo a favor aquí: no se le puede abrir uno. Puedes devolverlo a su tarjeta; no se aplicó nada.',
      ],
      [
        'STORE_CREDIT_PHONE_MISMATCH',
        409,
        'El saldo a favor de Ana está ligado a otro teléfono que el que verificó al pagar este pedido: no se le abona. Puedes devolverlo a su tarjeta; no se aplicó nada.',
      ],
      [
        'STORE_CREDIT_UNAVAILABLE',
        422,
        'El saldo a favor no está activo en Avoqado para este negocio. Puedes devolverlo a su tarjeta; no se aplicó nada.',
      ],
      [
        'REFUND_DESTINATION_NOT_AVAILABLE',
        400,
        'Este pedido sólo se devuelve a la tarjeta: el saldo a favor es para los pedidos que entran solos. No se aplicó nada.',
      ],
    ])('cada error de saldo dice qué pasó y deja elegir «A su tarjeta» (%s)', async (code, status, message) => {
      createCardRefund.mockRejectedValueOnce(http(status, { code, message }))
      createCardRefund.mockResolvedValue(recorded)
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo()
      await userEvent.click(devolverTodo())
      // En la hoja (no sólo en un aviso que se va): qué pasó y el saldo ya no se ofrece. D1 (full-testing 21-nov): la tarjeta NO queda
      // elegida sola (antes sí, y un doble clic devolvía a la tarjeta sin que nadie la eligiera): la elige el operador.
      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(destino('saldo')).toBeDisabled()
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'false')
      expect(devolverTodo()).toBeDisabled()
      await userEvent.click(destino('tarjeta'))
      expect(screen.getByText('cardRefund.destino.cardFee')).toBeInTheDocument()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
      expect(createCardRefund.mock.calls[1][2].destino).toBe('CARD')
      expect(createCardRefund.mock.calls[1][3]).not.toBe(createCardRefund.mock.calls[0][3]) // una decisión nueva, otra llave
    })

    // D1 (full-testing 21-nov, dinero): el primer POST a saldo a favor contestó «sin saldo», la hoja cambió sola a tarjeta y el botón se
    // volvió a prender en el mismo lugar; el segundo clic (~0.7 s) devolvió a la tarjeta. Ahora el botón queda apagado hasta elegir.
    it('🔴 D1 · doble clic en «… como saldo a favor» con respuesta «sin saldo»: el segundo clic no manda nada; la tarjeta sólo con su clic', async () => {
      const message = 'El saldo a favor no está activo en Avoqado para este negocio. Puedes devolverlo a su tarjeta; no se aplicó nada.'
      createCardRefund.mockRejectedValueOnce(http(422, { code: 'STORE_CREDIT_UNAVAILABLE', message }))
      createCardRefund.mockResolvedValue(recorded)
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo()
      await userEvent.click(devolverTodo())
      expect(await screen.findByText(message)).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.sending' })).toBeNull())
      // Nada elegido: ni saldo (ya no se puede) ni tarjeta (no la eligió nadie); el botón no dice a dónde y está apagado.
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'false')
      expect(destino('saldo')).toHaveAttribute('aria-pressed', 'false')
      expect(destino('saldo')).toBeDisabled()
      expect(screen.getByRole('button', { name: `cardRefund.nadie.submit|${Currency(250)}` })).toBeDisabled()
      // El segundo clic del doble clic cae en el mismo botón: no sale nada.
      fireEvent.click(devolverTodo())
      await act(() => new Promise(r => setTimeout(r, 20)))
      expect(createCardRefund).toHaveBeenCalledTimes(1)
      // Sólo tras elegir «A su tarjeta» con su propio clic se puede mandar, y va a la tarjeta.
      await userEvent.click(destino('tarjeta'))
      expect(screen.getByRole('button', { name: `cardRefund.nadie.submitCard|${Currency(250)}` })).toBeEnabled()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
      expect(createCardRefund.mock.calls[1][2].destino).toBe('CARD')
    })

    it('EXTERNAL_REFUND_DETECTED: ya se devolvió por fuera, en Stripe; no ofrece ningún destino ni reintento', async () => {
      const message =
        'Este cobro ya tiene una devolución hecha fuera de Avoqado, directo en Stripe: termínala desde Stripe. Aquí no se devolvió ni se abonó nada.'
      createCardRefund.mockRejectedValue(http(409, { code: 'EXTERNAL_REFUND_DETECTED', message }))
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      expect(await screen.findByText(message)).toBeInTheDocument()
      expect(destino('tarjeta')).toBeDisabled()
      expect(destino('saldo')).toBeDisabled()
      expect(devolverTodo()).toBeDisabled()
      // Con la hoja abierta el texto ya está en ella: sin aviso repetido.
      expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: message }))
    })

    // Limpieza final: si la hoja ya se cerró cuando llega el rechazo, lo que dice va en un aviso (si no, nadie se entera de que no se
    // devolvió).
    it.each([
      ['EXTERNAL_REFUND_DETECTED', 409],
      ['STORE_CREDIT_UNAVAILABLE', 422],
      ['CARD_REFUND_STALE_VIEW', 409], // otra devolución entró primero: la suya no se hizo
    ])('con la hoja ya cerrada, %s avisa con el texto del servidor', async (code, status) => {
      let falla: (e: unknown) => void = () => {}
      createCardRefund.mockImplementationOnce(() => new Promise((_ok, f) => (falla = f)))
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await act(async () => falla(http(status, { code, message: `no se devolvió: ${code}` })))
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: `no se devolvió: ${code}`, variant: 'destructive' }))
      expect(toast).toHaveBeenCalledTimes(1)
    })

    it('503 STRIPE_REFUND_CHECK_UNAVAILABLE: el texto del servidor y se reintenta con la misma llave (no se aplicó nada)', async () => {
      const message =
        'No pudimos revisar en Stripe si este cobro ya se devolvió por fuera de Avoqado. Intenta de nuevo en un momento; no se aplicó nada.'
      createCardRefund.mockRejectedValueOnce(http(503, { code: 'STRIPE_REFUND_CHECK_UNAVAILABLE', message }))
      createCardRefund.mockResolvedValue(recorded)
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: message }))
      expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'cardRefund.noResponse' }))
      // Ruling 61 (enmendado): una respuesta pasajera no suelta: sólo «Reintentar», con la misma llave.
      await reintentar()
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
      expect(createCardRefund.mock.calls[1][3]).toBe(createCardRefund.mock.calls[0][3])
    })

    it.each([
      ['PRINT_IN_FLIGHT', 'Se está imprimiendo la comanda; intenta en un momento'],
      [
        'ORDER_STATE_CHANGED',
        'El pedido cambió mientras se reservaba la devolución (por ejemplo, lo cerró el fin del día). Vuelve a intentarlo; no se aplicó nada.',
      ],
    ])('%s: dice qué pasó (sin rojo), relee el pedido y deja «Reintentar» lo mismo', async (code, message) => {
      createCardRefund.mockRejectedValueOnce(http(409, { code, message }))
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: message }))
      await waitFor(() => expect(listCardRefunds.mock.calls.length).toBeGreaterThanOrEqual(2))
      expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeEnabled()
      expect(destino('saldo')).toBeDisabled()
    })

    it('FULL_REFUND_ONLY: el texto del servidor dice cuánto queda', async () => {
      const message = 'Este pedido se devuelve completo: $240.00. No se aplicó nada.'
      createCardRefund.mockRejectedValueOnce(http(400, { code: 'FULL_REFUND_ONLY', message }))
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: message, variant: 'destructive' }))
    })

    // ── Ruling 61: tras una respuesta perdida, otro destino no se ofrece hasta saber qué pasó con el primero ──
    it('🔴 sin respuesta (la petición sigue sin fila): destino, monto y llave quedan fijos; sólo «Reintentar» y «Cerrar»', async () => {
      let cortar: (e: unknown) => void = () => {}
      createCardRefund.mockImplementationOnce(() => new Promise((_ok, falla) => (cortar = falla)))
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo('CANCELLED_ORDER')
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
      await act(async () => cortar(networkError()))
      // La relectura no trae nada nuevo (la primera petición pudo no haber creado su fila todavía): sigue fija.
      const pie = (await screen.findByRole('button', { name: 'cardRefund.retry' })).parentElement
      // hz:be9ff982:D1: en una pantalla baja la hoja se recorre y «Reintentar» quedaba cortado: el pie se queda pegado abajo.
      expect(pie).toHaveClass('sticky')
      await waitFor(() => expect(listCardRefunds.mock.calls.length).toBeGreaterThanOrEqual(2))
      expect(screen.getByText('cardRefund.lockedHint')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'cardRefund.close' })).toBeEnabled()
      expect(destino('saldo')).toBeDisabled()
      expect(destino('tarjeta')).toBeDisabled()
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: 'refund.reasons.OTHER' })).toBeDisabled()
      expect(screen.queryByRole('button', { name: `cardRefund.nadie.submit|${Currency(250)}` })).toBeNull()
      createCardRefund.mockResolvedValueOnce(recorded)
      await reintentar()
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
      const [p1, p2] = createCardRefund.mock.calls
      expect(p2[3]).toBe(p1[3])
      expect(p2[2]).toEqual(p1[2])
      expect(p2[2]).toMatchObject({ destino: 'CARD', amount: '250.00', reason: 'CANCELLED_ORDER' })
      await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
    })

    it('🔴 sin respuesta, cerrar y volver a abrir sigue fija mientras la lista no traiga nada nuevo', async () => {
      createCardRefund.mockRejectedValueOnce(networkError())
      const { unmount } = await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      await userEvent.click(await screen.findByRole('button', { name: 'cardRefund.close' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      unmount()
      await abrirNadie()
      expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeInTheDocument()
      expect(destino('saldo')).toBeDisabled()
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'true')
      // Ni siquiera espera la lectura: con la red caída, «Reintentar» lo mismo es justo lo que se necesita.
      cleanup()
      listCardRefunds.mockRejectedValue(networkError())
      wrap(<CardRefundButton venueId="venue-1" order={nadieOrder()} />)
      await userEvent.click(screen.getByRole('button', { name: 'cardRefund.nadie.cancelAndRefund' }))
      expect(await screen.findByText('cardRefund.loadFailed')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeEnabled()
    })

    // ── Ruling 61 enmendado (ronda 3): la duda se anota ANTES de mandar; sólo una respuesta definitiva la suelta ──
    it('🔴 cerrar la hoja mientras dice «Devolviendo…» y volver a abrirla: sale fija, en «Reintentar»', async () => {
      createCardRefund.mockImplementationOnce(() => new Promise(() => {})) // la primera nunca contesta
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(screen.getByRole('button', { name: 'cardRefund.sending' })).toBeDisabled())
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await userEvent.click(screen.getByRole('button', { name: 'cardRefund.nadie.cancelAndRefund' }))
      await listaLeida()
      expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeInTheDocument()
      expect(screen.getByText('cardRefund.lockedTitle')).toBeInTheDocument()
      expect(destino('saldo')).toBeDisabled()
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'true')
    })

    it.each([
      ['STRIPE_REFUND_CHECK_UNAVAILABLE', 503],
      ['PRINT_IN_FLIGHT', 409],
      ['ORDER_STATE_CHANGED', 409],
    ])('🔴 bloqueada, un reintento que contesta %s sigue fija (la primera todavía puede ganar)', async (code, status) => {
      createCardRefund.mockRejectedValueOnce(networkError()).mockRejectedValueOnce(http(status, { code, message: `pasajero ${code}` }))
      await abrirNadie()
      await userEvent.click(destino('tarjeta'))
      await motivo()
      await userEvent.click(devolverTodo())
      await reintentar()
      await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: `pasajero ${code}` }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeEnabled())
      expect(destino('saldo')).toBeDisabled()
      expect(createCardRefund.mock.calls[1][3]).toBe(createCardRefund.mock.calls[0][3])
    })

    // Los `STORE_CREDIT_*` ya no están aquí: tras una respuesta perdida pueden cambiar después (Ruling 98, abajo).
    it.each([
      ['EXTERNAL_REFUND_DETECTED', 409],
      ['FULL_REFUND_ONLY', 400],
      ['REFUND_DESTINATION_NOT_AVAILABLE', 400],
    ])('bloqueada, un rechazo permanente (%s) la suelta', async (code, status) => {
      createCardRefund.mockRejectedValueOnce(networkError()).mockRejectedValueOnce(http(status, { code, message: `permanente ${code}` }))
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo()
      await userEvent.click(devolverTodo())
      await reintentar()
      await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
      expect(screen.queryByText('cardRefund.lockedTitle')).toBeNull()
    })

    // ── Ruling 101 (rotura de c171d1d4): el rechazo de saldo a favor de un intento VIEJO no cambia lo que la gerente eligió después.
    // Sólo la hoja que enseña ESE intento pasa a «A su tarjeta»; a las demás, como mucho, se les avisa. ──
    it('🔴 el 422 atrasado de un intento anterior no cambia a tarjeta lo elegido: el siguiente POST sigue siendo saldo a favor', async () => {
      expect(esOnline.cardRefund.nadie.submitCard).toBe('Reembolsar {{amount}} a la tarjeta')
      expect(esOnline.cardRefund.nadie.submitStoreCredit).toBe('Reembolsar {{amount}} como saldo a favor')
      expect(enOnline.cardRefund.nadie.submitCard).toBe('Refund {{amount}} to the card')
      expect(enOnline.cardRefund.nadie.submitStoreCredit).toBe('Refund {{amount}} as store credit')
      const bloqueado = 'El saldo de Ana está bloqueado; un gerente lo puede desbloquear.'
      let fallar: (e: unknown) => void = () => {}
      createCardRefund
        .mockImplementationOnce(() => new Promise((_ok, falla) => (fallar = falla))) // el primer intento: su respuesta tarda
        .mockResolvedValue({ ...recorded, cardRefundStatus: 'RESOLVED' })
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
      await userEvent.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      // Mientras, se publicó una devolución posterior que falló: al reabrir, la hoja deja decidir otra vez.
      listCardRefunds.mockResolvedValue([refund({ id: 'r8', status: 'FAILED', amount: '250.00', createdAt: '2026-11-02T18:30:00.000Z' })])
      await userEvent.click(screen.getByRole('button', { name: 'cardRefund.nadie.cancelAndRefund' }))
      await listaLeida()
      await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
      await userEvent.click(destino('saldo'))
      await motivo('CANCELLED_ORDER')
      // Llega el 422 atrasado del PRIMER intento: no es el que esta hoja enseña.
      await act(async () => fallar(http(422, { code: 'STORE_CREDIT_CARD_BLOCKED', message: bloqueado })))
      expect(destino('saldo')).toHaveAttribute('aria-pressed', 'true')
      expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'false')
      expect(toast).toHaveBeenCalledWith({ title: bloqueado, variant: 'destructive' })
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
      expect(createCardRefund.mock.calls[1][2].destino).toBe('STORE_CREDIT')
    })

    it('el botón dice a dónde va el dinero', async () => {
      await abrirNadie()
      await motivo()
      expect(screen.getByRole('button', { name: `cardRefund.nadie.submit|${Currency(250)}` })).toBeDisabled()
      await userEvent.click(destino('saldo'))
      expect(screen.getByRole('button', { name: `cardRefund.nadie.submitStoreCredit|${Currency(250)}` })).toBeEnabled()
      await userEvent.click(destino('tarjeta'))
      expect(screen.getByRole('button', { name: `cardRefund.nadie.submitCard|${Currency(250)}` })).toBeEnabled()
    })

    // ── Ruling 98 (resto del 90): una petición de la misma llave que terminó SIN respuesta definitiva pudo seguir en el SERVIDOR (su
    // revisión de Stripe corre antes de cualquier candado). Un rechazo de saldo a favor —lo único que puede cambiar después— no suelta la
    // duda: sigue fija hasta la salida de 10 minutos, una respuesta definitiva o una relectura con una devolución nueva.
    it.each([
      ['sin respuesta', networkError()],
      ['la página de error de un intermediario (524)', http(524, '<html>timeout</html>' as never)],
    ])(
      '🔴 la primera quedó %s y el reintento recibe STORE_CREDIT_CARD_BLOCKED: sigue fija hasta la salida de 10 minutos',
      async (_n, perdida) => {
        expect(esOnline.cardRefund.firstMaybeInFlight).toBe(
          'Este reintento no se aplicó, pero la primera petición quedó sin respuesta y todavía puede aplicarse; hasta saberlo, sólo se reintenta igual.',
        )
        expect(enOnline.cardRefund.firstMaybeInFlight).toBe(
          "This retry wasn't applied, but the first request got no answer and may still go through; until we know, you can only retry it as it is.",
        )
        vi.useFakeTimers({ shouldAdvanceTime: true })
        try {
          const bloqueado = 'El saldo de Ana está bloqueado; un gerente lo puede desbloquear.'
          createCardRefund
            .mockRejectedValueOnce(perdida)
            .mockRejectedValueOnce(http(422, { code: 'STORE_CREDIT_CARD_BLOCKED', message: bloqueado }))
          await abrirNadie()
          await userEvent.click(destino('saldo'))
          await motivo()
          await userEvent.click(devolverTodo())
          await reintentar()
          await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: bloqueado, description: 'cardRefund.firstMaybeInFlight' }))
          await waitFor(() => expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeEnabled())
          expect(createCardRefund.mock.calls[1][3]).toBe(createCardRefund.mock.calls[0][3])
          expect(destino('saldo')).toHaveAttribute('aria-pressed', 'true')
          expect(destino('saldo')).toBeDisabled()
          expect(destino('tarjeta')).toBeDisabled()
          expect(screen.queryByText(bloqueado)).toBeNull()
          // La salida de 10 minutos: una lectura de después, sin devolución nueva, la suelta.
          await act(async () => void (await vi.advanceTimersByTimeAsync(11 * 60_000)))
          await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
          expect(destino('tarjeta')).toBeEnabled()
        } finally {
          vi.useRealTimers()
        }
      },
    )

    // ── Ruling 90 (el 61 enmendado otra vez): un rechazo suelta la duda sólo si ninguna petición con esa llave sigue en camino ──
    it.each([['gana el saldo a favor'], ['la primera también se rechaza']])(
      '🔴 la primera petición sigue en camino y el reintento se rechaza: el destino sigue fijo hasta que decide la primera (%s)',
      async desenlace => {
        expect(esOnline.cardRefund.firstInFlight).toBe(
          'Este reintento no se aplicó; la primera petición sigue en camino y su respuesta decide.',
        )
        expect(enOnline.cardRefund.firstInFlight).toBe(
          "This retry wasn't applied; the first request is still on its way and its answer decides.",
        )
        const bloqueado = 'El saldo de Ana está bloqueado; un gerente lo puede desbloquear.'
        let contestar: (v: unknown) => void = () => {}
        let fallar: (e: unknown) => void = () => {}
        createCardRefund
          .mockImplementationOnce(
            () =>
              new Promise((ok, falla) => {
                contestar = ok
                fallar = falla
              }),
          ) // la primera: tarda en la revisión de Stripe del SERVIDOR
          .mockRejectedValueOnce(http(422, { code: 'STORE_CREDIT_CARD_BLOCKED', message: bloqueado })) // el reintento llega antes
        await abrirNadie()
        await userEvent.click(destino('saldo'))
        await motivo()
        await userEvent.click(devolverTodo())
        await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
        // Cierra con la primera en camino y vuelve a abrir: fija, en «Reintentar».
        await userEvent.keyboard('{Escape}')
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        await userEvent.click(screen.getByRole('button', { name: 'cardRefund.nadie.cancelAndRefund' }))
        await listaLeida()
        const lecturas = listCardRefunds.mock.calls.length
        await reintentar()
        await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
        expect(createCardRefund.mock.calls[1][3]).toBe(createCardRefund.mock.calls[0][3])
        // El reintento ya se contestó (relee la lista al terminar): la primera todavía puede ganar, así que todo sigue fijo.
        await waitFor(() => expect(listCardRefunds.mock.calls.length).toBeGreaterThan(lecturas))
        expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeEnabled()
        expect(screen.getByText('cardRefund.lockedTitle')).toBeInTheDocument()
        expect(destino('saldo')).toHaveAttribute('aria-pressed', 'true')
        expect(destino('saldo')).toBeDisabled()
        expect(destino('tarjeta')).toBeDisabled()
        expect(screen.queryByText(bloqueado)).toBeNull()
        expect(toast).toHaveBeenCalledWith({ title: bloqueado, description: 'cardRefund.firstInFlight' })
        // Decide la respuesta de la primera.
        if (desenlace === 'gana el saldo a favor') {
          listCardRefunds.mockResolvedValue([
            refund({ id: 'r9', status: 'RESOLVED', toStoreCredit: true, stripeRefundId: null, amount: '250.00' }),
          ])
          await act(async () => contestar({ ...recorded, cardRefundStatus: 'RESOLVED' }))
          await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'cardRefund.outcome.storeCredit' }))
          await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
          expect(await screen.findByText('cardRefund.nadie.nothingLeft')).toBeInTheDocument()
        } else {
          await act(async () => fallar(http(422, { code: 'STORE_CREDIT_CARD_BLOCKED', message: bloqueado })))
          await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
          // La respuesta le llegó a la hoja ya cerrada, pero la abierta dice por qué no hay saldo a favor y deja elegir la tarjeta (sin
          // repetirlo en un aviso: ya está en la hoja). D1: no la elige sola; «Devolver» queda apagado hasta que el operador la elija.
          expect(await screen.findByText(bloqueado)).toBeInTheDocument()
          expect(destino('saldo')).toBeDisabled()
          expect(destino('tarjeta')).toBeEnabled()
          expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'false')
          expect(devolverTodo()).toBeDisabled()
          expect(toast).not.toHaveBeenCalledWith({ title: bloqueado, variant: 'destructive' })
        }
      },
    )

    it('🔴 la salida de 10 minutos: una lectura de después, sin devolución nueva, la suelta (y la hoja dice cuánto falta)', async () => {
      // Limpieza final: los minutos se cuentan desde el envío, no son un «10» fijo.
      expect(esOnline.cardRefund.lockedExit_other).toBe('Si no se resuelve, en {{count}} minutos podrás elegir otra vez.')
      expect(esOnline.cardRefund.lockedExit_one).toBe('Si no se resuelve, en 1 minuto podrás elegir otra vez.')
      // Cierto en los tres caminos: respuesta no definitiva, sin respuesta, y la primera petición todavía en camino.
      expect(esOnline.cardRefund.lockedTitle).toBe(
        'Mandamos este reembolso y todavía no hay una respuesta definitiva; reintenta con lo mismo.',
      )
      expect(enOnline.cardRefund.lockedTitle).toBe("We sent this refund and there's no definitive answer yet; retry it as it is.")
      vi.useFakeTimers({ shouldAdvanceTime: true })
      try {
        createCardRefund.mockRejectedValueOnce(networkError())
        await abrirNadie()
        await userEvent.click(destino('tarjeta'))
        await motivo()
        await userEvent.click(devolverTodo())
        expect(await screen.findByText('cardRefund.lockedExit|10')).toBeInTheDocument()
        await act(async () => void (await vi.advanceTimersByTimeAsync(9 * 60_000)))
        expect(screen.getByRole('button', { name: 'cardRefund.retry' })).toBeInTheDocument()
        expect(await screen.findByText('cardRefund.lockedExit|1')).toBeInTheDocument()
        await act(async () => void (await vi.advanceTimersByTimeAsync(2 * 60_000)))
        await waitFor(() => expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull())
        expect(destino('saldo')).toBeEnabled()
      } finally {
        vi.useRealTimers()
      }
    })

    it('🔴 sin respuesta, si al releer aparece una devolución nueva ya se sabe qué pasó: se suelta y avisa', async () => {
      let cortar: (e: unknown) => void = () => {}
      createCardRefund.mockImplementationOnce(() => new Promise((_ok, falla) => (cortar = falla)))
      await abrirNadie()
      await userEvent.click(destino('saldo'))
      await motivo()
      await userEvent.click(devolverTodo())
      await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
      listCardRefunds.mockResolvedValue([refund({ id: 'r9', status: 'PENDING', amount: '250.00' })])
      await act(async () => cortar(networkError()))
      expect(await screen.findByText('cardRefund.changed')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'cardRefund.retry' })).toBeNull()
      expect(screen.getByText('cardRefund.nadie.inProcess')).toBeInTheDocument()
    })

    // ── Ruling 60: lo que dice la hoja cuando ya no queda nada por devolver a la tarjeta ──
    it.each([
      ['una en proceso por el total', refund({ id: 'r1', status: 'PENDING', amount: '250.00' }), 'cardRefund.nadie.inProcess'],
      ['hecha (RECORDED)', refund({ id: 'r1', status: 'RECORDED', amount: '250.00' }), 'cardRefund.nadie.nothingLeft'],
      [
        'regresada por el banco (REVERSED, sin pagar por otro medio)',
        refund({ id: 'r1', status: 'REVERSED', amount: '250.00', reversal: reversal(null) }),
        'cardRefund.reversedFirst',
      ],
      [
        'pagada por otro medio (RESOLVED)',
        refund({ id: 'r1', status: 'RESOLVED', amount: '250.00', reversal: reversal('2026-11-02T20:00:00.000Z') }),
        'cardRefund.nadie.nothingLeft',
      ],
    ])('«Nadie» %s: la hoja dice el estado real, no «nada por devolver» a secas', async (_n, fila, texto) => {
      expect(esOnline.cardRefund.nadie.inProcess).toBe('Reembolso en proceso')
      listCardRefunds.mockResolvedValue([fila])
      await abrir(nadieOrder({ status: 'COMPLETED' }), 'cardRefund.nadie.open')
      expect(screen.getByText(texto)).toBeInTheDocument()
      for (const otro of ['cardRefund.nadie.inProcess', 'cardRefund.reversedFirst', 'cardRefund.nadie.nothingLeft']) {
        if (otro !== texto) expect(screen.queryByText(otro)).toBeNull()
      }
      // W7 (full-testing 21-nov): sin nada por devolver no queda un «Devolver $0.00» apagado; ni destinos, motivos o nota.
      sinFormulario()
    })

    it('en la lista, una devolución a saldo a favor dice eso; con todo devuelto, ya no queda nada por devolver', async () => {
      listCardRefunds.mockResolvedValue([
        refund({ id: 'r1', status: 'RESOLVED', toStoreCredit: true, stripeRefundId: null, amount: '250.00' }),
      ])
      const devuelto = nadieOrder({
        status: 'COMPLETED',
        refundRequestedAt: '2026-11-02T18:00:00.000Z',
        refundedAt: '2026-11-02T18:00:00.000Z',
      })
      await abrir(devuelto, 'cardRefund.nadie.ver')
      expect(within(await screen.findByTestId('card-refund-r1')).getByText('cardRefund.outcome.storeCredit')).toBeInTheDocument()
      expect(screen.getByText('cardRefund.nadie.nothingLeft')).toBeInTheDocument()
      // W7 (full-testing 21-nov): ya no se enseña un «Devolver $0.00» apagado (antes esta prueba lo fijaba).
      sinFormulario()
    })

    // ── hz:be9ff982:D1 · «Reembolsar» manda lo que vio el dueño ──
    describe('el efecto que se vio', () => {
      const leer = (efecto?: string, refunds: unknown[] = []) => listCardRefunds.mockResolvedValue({ refunds, efecto })
      const enEspera = (over: Record<string, unknown> = {}) =>
        nadieOrder({ pickupDeadlineAt: '2026-11-03T03:00:00.000Z', noArrivalAt: null, ...over })
      const llenar = async () => {
        await userEvent.click(destino('tarjeta'))
        await motivo('CANCELLED_ORDER')
      }
      const cambio = (efecto: string) =>
        http(409, {
          message: 'El pedido cambió desde que lo revisaste.',
          code: 'REFUND_EFFECT_CHANGED',
          details: { efecto, cierraComoDevuelto: efecto !== 'ENTREGADO' },
        })
      /** Los efectos que viajaron, en orden, y sus llaves. */
      const mandados = () => createCardRefund.mock.calls.map(c => [c[2].efecto, c[3]])

      it('el que espera su llegada dice «Reembolsar» (no hay nada en marcha que cancelar)', () => {
        const { unmount } = wrap(<CardRefundButton venueId="venue-1" order={enEspera()} />)
        expect(screen.getByRole('button', { name: 'cardRefund.nadie.open' })).toBeInTheDocument()
        unmount()
        wrap(<CardRefundButton venueId="venue-1" order={enEspera({ noArrivalAt: '2026-11-03T03:01:00.000Z' })} />)
        expect(screen.getByRole('button', { name: 'cardRefund.nadie.open' })).toBeInTheDocument()
      })

      it.each([
        ['EN_ESPERA', false],
        ['SIN_LLEGADA', false],
        ['POR_ENTREGAR', true],
        ['ENTREGADO', false],
      ])('%s: la hoja dice qué le pasa al pedido (avisar a cocina: %s) y lo manda', async (efecto, cocina) => {
        leer(efecto)
        createCardRefund.mockResolvedValue(recorded)
        await abrirNadie()
        expect(screen.getByText(`cardRefund.efecto.${efecto}`)).toBeInTheDocument()
        expect(!!screen.queryByText('cardRefund.nadie.kitchen')).toBe(cocina)
        await llenar()
        await userEvent.click(devolverTodo())
        await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
        expect(createCardRefund.mock.calls[0][2]).toMatchObject({ efecto, destino: 'CARD', amount: '250.00' })
      })

      it.each(['REGRESA', 'NO_REGRESA'])(
        'hz:24d26862:D8 · pagó algo con su paquete (%s): la hoja lo dice antes de confirmar',
        async credito => {
          listCardRefunds.mockResolvedValue({ refunds: [], efecto: 'POR_ENTREGAR', credito })
          await abrirNadie()
          expect(screen.getByText(`cardRefund.credito.${credito}`)).toBeInTheDocument()
          for (const l of [esOnline, enOnline]) expect(l.cardRefund.credito).toHaveProperty(credito)
        },
      )

      it('hz:24d26862:D8 · sin paquete (o servidor viejo) no menciona ningún crédito', async () => {
        leer('POR_ENTREGAR')
        await abrirNadie()
        expect(screen.queryByText(/^cardRefund\.credito/)).toBeNull()
      })

      it('los textos: qué se cierra y qué no', () => {
        const e = esOnline.cardRefund.efecto
        expect(e.EN_ESPERA).toBe('No se va a preparar: el pedido se cierra como reembolsado.')
        expect(e.SIN_LLEGADA).toBe(e.EN_ESPERA)
        expect(e.POR_ENTREGAR).toBe('El pedido también se cierra como reembolsado.')
        expect(e.ENTREGADO).toBe('Sólo se reembolsa el dinero: el pedido se queda como está.')
      })

      it('sin `efecto` (servidor viejo o «Mi equipo») la hoja y lo que manda quedan como hoy', async () => {
        createCardRefund.mockResolvedValue(recorded)
        await abrirNadie()
        expect(screen.queryByText(/^cardRefund\.efecto/)).toBeNull()
        expect(screen.getByText('cardRefund.nadie.kitchen')).toBeInTheDocument()
        await llenar()
        await userEvent.click(devolverTodo())
        await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(1))
        expect(createCardRefund.mock.calls[0][2]).toEqual({
          amount: '250.00',
          reason: 'CANCELLED_ORDER',
          destino: 'CARD',
          expectedLatestRefundId: null,
        })
      })

      it('🔴 409 REFUND_EFFECT_CHANGED: enseña el texto del servidor, relee, NO reenvía; confirmar otra vez es otra llave y otro efecto', async () => {
        leer('EN_ESPERA')
        createCardRefund.mockRejectedValueOnce(cambio('POR_ENTREGAR'))
        createCardRefund.mockResolvedValue(recorded)
        await abrirNadie()
        await llenar()
        leer('POR_ENTREGAR')
        await userEvent.click(devolverTodo())
        expect(await screen.findByText('El pedido cambió desde que lo revisaste.')).toBeInTheDocument()
        expect(await screen.findByText('cardRefund.efecto.POR_ENTREGAR')).toBeInTheDocument()
        expect(screen.queryByText('cardRefund.efecto.EN_ESPERA')).toBeNull()
        // Hay que decidir otra vez: nada quedó elegido y nada salió solo.
        expect(destino('tarjeta')).toHaveAttribute('aria-pressed', 'false')
        expect(devolverTodo()).toBeDisabled()
        await act(() => new Promise(r => setTimeout(r, 50)))
        expect(createCardRefund).toHaveBeenCalledTimes(1)
        await llenar()
        await userEvent.click(devolverTodo())
        await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
        const [uno, dos] = mandados()
        expect([uno[0], dos[0]]).toEqual(['EN_ESPERA', 'POR_ENTREGAR'])
        expect(dos[1]).not.toBe(uno[1])
        await waitFor(() => expect(screen.queryByText('El pedido cambió desde que lo revisaste.')).toBeNull())
      })

      it('🔴 400 REFUND_EFFECT_REQUIRED: enseña el texto, relee y pide confirmar otra vez, ya con el efecto', async () => {
        createCardRefund.mockRejectedValueOnce(
          http(400, { message: 'Actualiza la página para devolver este pedido', code: 'REFUND_EFFECT_REQUIRED' }),
        )
        createCardRefund.mockResolvedValue(recorded)
        await abrirNadie()
        await llenar()
        leer('SIN_LLEGADA')
        await userEvent.click(devolverTodo())
        expect(await screen.findByText('Actualiza la página para devolver este pedido')).toBeInTheDocument()
        expect(await screen.findByText('cardRefund.efecto.SIN_LLEGADA')).toBeInTheDocument()
        expect(devolverTodo()).toBeDisabled()
        expect(createCardRefund).toHaveBeenCalledTimes(1)
        await llenar()
        await userEvent.click(devolverTodo())
        await waitFor(() => expect(mandados().map(m => m[0])).toEqual([undefined, 'SIN_LLEGADA']))
      })

      it('🔴 si el efecto cambia con la hoja abierta, lo elegido se limpia y se avisa: no se manda lo que nadie vio', async () => {
        leer('EN_ESPERA')
        createCardRefund.mockResolvedValue(recorded)
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        render(
          <QueryClientProvider client={qc}>
            <CardRefundButton venueId="venue-1" order={enEspera()} />
          </QueryClientProvider>,
        )
        await userEvent.click(screen.getByRole('button', { name: 'cardRefund.nadie.open' }))
        await listaLeida()
        await llenar()
        expect(devolverTodo()).toBeEnabled()
        leer('POR_ENTREGAR')
        await act(async () => void (await qc.invalidateQueries()))
        expect(await screen.findByText('cardRefund.efectoChanged')).toBeInTheDocument()
        expect(screen.getByText('cardRefund.efecto.POR_ENTREGAR')).toBeInTheDocument()
        expect(devolverTodo()).toBeDisabled()
        expect(createCardRefund).not.toHaveBeenCalled()
      })

      it('🔴 sin respuesta: «Reintentar» lleva la MISMA llave y el MISMO efecto, aunque la relectura ya diga otro', async () => {
        leer('EN_ESPERA')
        createCardRefund.mockRejectedValueOnce(networkError())
        createCardRefund.mockResolvedValue(recorded)
        await abrirNadie()
        await llenar()
        leer('POR_ENTREGAR')
        await userEvent.click(devolverTodo())
        const reintentar = await screen.findByRole('button', { name: 'cardRefund.retry' })
        await waitFor(() => expect(listCardRefunds.mock.calls.length).toBeGreaterThan(1))
        await act(() => new Promise(r => setTimeout(r, 20)))
        // Mientras no se sepa qué pasó, la hoja enseña lo que se mandó y no pide decidir otra cosa.
        expect(screen.getByText('cardRefund.efecto.EN_ESPERA')).toBeInTheDocument()
        expect(screen.queryByText('cardRefund.efectoChanged')).toBeNull()
        await userEvent.click(reintentar)
        await waitFor(() => expect(createCardRefund).toHaveBeenCalledTimes(2))
        const [uno, dos] = mandados()
        expect(dos).toEqual(uno)
        expect(uno[0]).toBe('EN_ESPERA')
      })

      it('ya reembolsado completo no se dice qué le pasa al pedido ni que «cambió»: el SERVIDOR contesta ENTREGADO a todo pedido cerrado', async () => {
        const hecho = refund({ amount: '250.00' })
        leer('EN_ESPERA')
        createCardRefund.mockImplementation(async () => {
          leer('EN_ESPERA', [hecho]) // primero la lista trae el reembolso y el pedido todavía no se cierra…
          return recorded
        })
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
        render(
          <QueryClientProvider client={qc}>
            <CardRefundButton venueId="venue-1" order={enEspera()} />
          </QueryClientProvider>,
        )
        await userEvent.click(screen.getByRole('button', { name: 'cardRefund.nadie.open' }))
        await listaLeida()
        await llenar()
        await userEvent.click(devolverTodo())
        expect(await screen.findByText('cardRefund.nadie.nothingLeft')).toBeInTheDocument()
        await waitFor(() => expect(screen.queryByText(/^cardRefund\.efecto/)).toBeNull())
        leer('ENTREGADO', [hecho]) // …y en la siguiente ya está cerrado
        await act(async () => void (await qc.invalidateQueries()))
        await act(() => new Promise(r => setTimeout(r, 20)))
        expect(screen.getByText('cardRefund.nadie.nothingLeft')).toBeInTheDocument()
        expect(screen.queryByText(/^cardRefund\.efecto/)).toBeNull()
      })

      it.each([
        ['llega', () => ({ refunds: [refund({ amount: '250.00' })], efecto: 'ENTREGADO' })],
        ['falla', () => Promise.reject(http(500, {}))],
      ])(
        '🔴 N2 · recién reembolsado no dice «Todavía no hay reembolsos» con la lista de antes · la relectura %s',
        async (caso, relectura) => {
          leer('EN_ESPERA')
          let termina!: () => void
          createCardRefund.mockImplementation(async () => {
            listCardRefunds.mockImplementation(async () => {
              await new Promise<void>(r => (termina = r))
              return relectura()
            })
            return recorded
          })
          await abrirNadie()
          expect(screen.getByText('cardRefund.empty')).toBeInTheDocument() // recién leída y sin ninguno: sí se dice
          await llenar()
          await userEvent.click(devolverTodo())
          expect(await screen.findByText('cardRefund.loading')).toBeInTheDocument()
          expect(screen.queryByText('cardRefund.empty')).toBeNull()
          await act(async () => termina())
          if (caso === 'falla') expect(await screen.findByText('cardRefund.loadFailed')).toBeInTheDocument()
          else expect(await screen.findByTestId('card-refund-r1')).toBeInTheDocument()
          expect(screen.queryByText('cardRefund.empty')).toBeNull()
          expect(document.querySelector('[role="dialog"] .animate-pulse')).toBeNull() // ya no está «cargando»
        },
      )

      it('en el detalle de la venta (sin la fecha límite) no se manda avisar a cocina mientras no se sepa el efecto', async () => {
        getOnlineOrder.mockResolvedValue(nadieOrder({ status: 'ACCEPTED' }))
        let leida!: (v: unknown) => void
        listCardRefunds.mockReturnValue(new Promise(r => (leida = r)))
        wrap(<OrderCardRefund venueId="venue-1" orderId="o1" source="WEB" />)
        await userEvent.click(await screen.findByRole('button', { name: 'cardRefund.nadie.cancelAndRefund' }))
        await screen.findByRole('dialog')
        expect(screen.queryByText('cardRefund.nadie.kitchen')).toBeNull()
        await act(async () => leida({ refunds: [], efecto: 'EN_ESPERA' }))
        expect(await screen.findByText('cardRefund.efecto.EN_ESPERA')).toBeInTheDocument()
        expect(screen.queryByText('cardRefund.nadie.kitchen')).toBeNull()
        // Tampoco mientras se relee después de un rechazo: el pedido sigue siendo de los que esperan.
        await llenar()
        listCardRefunds.mockReturnValue(new Promise(() => {}))
        createCardRefund.mockRejectedValueOnce(cambio('SIN_LLEGADA'))
        await userEvent.click(devolverTodo())
        expect(await screen.findByText('El pedido cambió desde que lo revisaste.')).toBeInTheDocument()
        expect(screen.queryByText('cardRefund.nadie.kitchen')).toBeNull()
        // Y mientras se relee no se elige: al llegar la lectura se borraría.
        expect(screen.getByText('cardRefund.loading')).toBeInTheDocument()
        sinFormulario()
      })

      it('🔴 con la hoja ya cerrada, el cambio se dice en un aviso (que sepa que no se reembolsó)', async () => {
        leer('EN_ESPERA')
        let rechazar!: (e: unknown) => void
        createCardRefund.mockReturnValue(new Promise((_r, x) => (rechazar = x)))
        await abrirNadie()
        await llenar()
        await userEvent.click(devolverTodo())
        await userEvent.keyboard('{Escape}')
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        await act(async () => rechazar(cambio('SIN_LLEGADA')))
        await waitFor(() =>
          expect(toast).toHaveBeenCalledWith(
            expect.objectContaining({ title: 'El pedido cambió desde que lo revisaste.', variant: 'destructive' }),
          ),
        )
        expect(createCardRefund).toHaveBeenCalledTimes(1)
      })
    })
  })
})
