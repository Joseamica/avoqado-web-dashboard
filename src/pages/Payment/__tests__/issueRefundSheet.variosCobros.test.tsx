/** hz:801a9cf9:D2 · Un producto de $800 pagado $300 en efectivo y $500 por transferencia se devuelve en UNA devolución. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { post, toast } = vi.hoisted(() => ({ post: vi.fn(), toast: vi.fn() }))
vi.mock('@/api', () => ({ default: { post, get: vi.fn(async () => ({ data: { data: [] } })) } }))
vi.mock('@/utils/datetime', async orig => ({ ...(await orig<object>()), useVenueDateTime: () => ({ formatDateTime: () => '25 dic, 14:05' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: any) =>
      (
        (k === 'methods.cash' ? 'Efectivo' : k === 'methods.bankTransfer' ? 'Transferencia Bancaria' : undefined) ??
        o?.defaultValue ??
        k
      ).replace(/\{\{(\w+)\}\}/g, (_: string, x: string) => o[x]),
  }),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))

import { IssueRefundSheet } from '../IssueRefundSheet'
import { refundableItemsFromOrder } from '../refundAmount'

const chamarra = { id: 'a1', productId: 'pr', productName: 'Chamarra', quantity: 1, unitPrice: 800, total: 800 }
const vista = (efectivo = 30000, transferencia = 50000, propina = 0) => ({
  parts: [
    { paymentId: 'p1', saleCents: efectivo, tipCents: propina, method: 'CASH', label: null, refundToGiftCardBalance: false },
    { paymentId: 'p2', saleCents: transferencia, tipCents: 0, method: 'BANK_TRANSFER', label: null, refundToGiftCardBalance: false },
  ],
  tipAvailableCents: propina,
  tipDefault: propina > 0,
})
const rechazo = (status: number, message: string, code?: string) => ({ response: { status, data: { message, code } } })

let previa: () => Promise<unknown>
let reembolso: () => Promise<unknown>
const llamadas = (final: string) => post.mock.calls.filter(([url]) => String(url).endsWith(final)).map(([, cuerpo]) => cuerpo)

function mount(over: Partial<React.ComponentProps<typeof IssueRefundSheet>> = {}, cliente = new QueryClient()) {
  const ventana = (props: typeof over) => (
    <QueryClientProvider client={cliente}>
      <IssueRefundSheet
        venueId="v1"
        paymentId="p1"
        maxRefundable={300}
        methodLabel="Efectivo"
        orderItems={[chamarra]}
        remainingSaleAmount={300}
        repartible="siempre"
        open
        onOpenChange={() => {}}
        onRefunded={() => {}}
        {...props}
      />
    </QueryClientProvider>
  )
  const { rerender, ...resto } = render(ventana(over))
  return { ...resto, rerender: (props: typeof over) => rerender(ventana(props)) }
}
const siguiente = () => screen.getAllByRole('button', { name: 'Reembolsar productos' }).pop()!
const reembolsar = () => screen.getByRole('button', { name: /^Reembolsar( \$|$)/ })

async function hastaConfirmar(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByText('Chamarra'))
  await waitFor(() => expect(siguiente()).toBeEnabled())
  await user.click(siguiente())
  await user.selectOptions(screen.getByRole('combobox'), 'RETURNED_GOODS')
}

describe('Reembolsar un producto pagado en varios cobros', () => {
  beforeEach(() => {
    toast.mockReset()
    previa = async () => ({ data: { data: vista() } })
    reembolso = async () => ({ data: {} })
    post.mockReset()
    post.mockImplementation((url: string) => (url.endsWith('/preview') ? previa() : reembolso()))
  })

  it('avisa lo que la terminal ya reembolsó, con su tarjeta y su hora, sin bloquear', async () => {
    const devuelta = { paymentId: 'p3', state: 'RETURNED', saleCents: 50000, tipCents: 5000, fits: true, returnedAt: '2026-12-25T20:05:00Z', last4: '4242' }
    previa = async () => ({ data: { data: { ...vista(), terminalCards: [devuelta, { ...devuelta, paymentId: 'p4', state: 'OPEN' }] } } })
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByText('Chamarra'))
    expect(await screen.findByText('Ya se reembolsaron $550.00 de la tarjeta •••• 4242 (25 dic, 14:05).')).toBeInTheDocument()
    expect(screen.getByText(/termina en el punto de venta/)).toBeInTheDocument()
    expect(siguiente()).toBeEnabled()
    await user.click(siguiente())
    expect(screen.getByText(/Ya se reembolsaron/)).toBeInTheDocument()
  })

  it('si lo ya devuelto no cabe en lo elegido no manda al punto de venta: ahí ya no falta nada', async () => {
    const devuelta = { paymentId: 'p3', refundPaymentId: 'r1', state: 'RETURNED', saleCents: 80000, tipCents: 0, fits: false, returnedAt: '2026-12-25T20:05:00Z' }
    previa = async () => ({ data: { data: { ...vista(), terminalCards: [devuelta] } } })
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByText('Chamarra'))
    expect(await screen.findByText('Si fue por estos productos, ese dinero ya quedó registrado: no lo reembolses ni lo anotes otra vez.')).toBeInTheDocument()
    expect(screen.queryByText(/punto de venta/)).not.toBeInTheDocument()
    expect(siguiente()).toBeEnabled()
  })

  it('si ya se reembolsó toda la venta lo dice y no deja seguir', async () => {
    previa = async () => ({ data: { data: { parts: null, reason: 'ALL_RETURNED', terminalCards: [], tipAvailableCents: 0, tipDefault: false } } })
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByText('Chamarra'))
    expect(await screen.findByText('Ya se reembolsó toda la venta. Revisa que lo que lleva inventario haya regresado.')).toBeInTheDocument()
    expect(siguiente()).toBeDisabled()
  })

  it('enseña cuánto sale de cada cobro y manda las mismas partes en un solo reembolso', async () => {
    const user = userEvent.setup()
    mount()
    await hastaConfirmar(user)
    expect(screen.getByText('Reembolso de $800.00')).toBeInTheDocument()
    expect(screen.getByText('Sale de 2 cobros de esta cuenta')).toBeInTheDocument()
    for (const texto of ['Sale de la caja.', 'Tú le haces la transferencia.', '$300.00', '$500.00', 'Transferencia Bancaria'])
      expect(screen.getByText(texto)).toBeInTheDocument()
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(1))
    expect(llamadas('/refund')[0]).toEqual({
      reason: 'RETURNED_GOODS',
      items: [{ orderItemId: 'a1', quantity: 1 }],
      parts: [
        { paymentId: 'p1', saleCents: 30000, tipCents: 0 },
        { paymentId: 'p2', saleCents: 50000, tipCents: 0 },
      ],
      idempotencyKey: expect.any(String),
    })
  })

  it('repartido, el aviso «sólo se anota» del cobro abierto se quita: cada parte dice quién la entrega', async () => {
    const user = userEvent.setup()
    mount({ caso: 'POR_FUERA' })
    expect(screen.getByRole('note')).toBeInTheDocument()
    await hastaConfirmar(user)
    expect(screen.queryByRole('note')).toBeNull()
    expect(screen.getByText('Tú le haces la transferencia.')).toBeInTheDocument()
    await user.click(reembolsar())
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso emitido' }))
  })

  it('repartido sólo entre pagos por fuera, el panel no manda dinero: dice «Anotar» y «Reembolso anotado»', async () => {
    const fuera = vista()
    fuera.parts[0].method = 'BANK_TRANSFER'
    previa = async () => ({ data: { data: fuera } })
    const user = userEvent.setup()
    mount({ caso: 'POR_FUERA' })
    await hastaConfirmar(user)
    await user.click(screen.getByRole('button', { name: 'Anotar reembolso de $800.00' }))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso anotado' }))
  })

  it('un vale que el negocio cuenta como efectivo sale de la caja: lo dice el SERVIDOR, no el nombre del medio', async () => {
    const conVale = vista()
    Object.assign(conVale.parts[0], { method: 'OTHER', label: 'Vales', fromDrawer: true })
    previa = async () => ({ data: { data: conVale } })
    const user = userEvent.setup()
    mount({ caso: 'POR_FUERA' })
    await hastaConfirmar(user)
    expect(screen.getByText('Sale de la caja.')).toBeInTheDocument()
    expect(screen.queryByText('Devuélveselo tú por ese mismo medio.')).toBeNull()
    await user.click(reembolsar())
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Reembolso emitido' }))
  })

  it('la propina la dice el SERVIDOR; quitarla no vuelve a preguntar y sale en cero', async () => {
    previa = async () => ({ data: { data: vista(30000, 50000, 2000) } })
    const user = userEvent.setup()
    mount()
    await hastaConfirmar(user)
    expect(screen.getByText('Reembolso de $820.00')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox'))
    expect(screen.getByText('Reembolso de $800.00')).toBeInTheDocument()
    expect(llamadas('/preview')).toHaveLength(1)
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(1))
    expect(llamadas('/refund')[0].parts[0].tipCents).toBe(0)
  })

  it('si se pierde la respuesta, el reintento lleva la misma llave y las mismas partes, sin volver a preguntar', async () => {
    reembolso = async () => Promise.reject(new Error('Network Error'))
    const user = userEvent.setup()
    mount()
    await hastaConfirmar(user)
    await user.click(reembolsar())
    await waitFor(() => expect(toast).toHaveBeenCalled())
    await waitFor(() => expect(reembolsar()).toBeEnabled())
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(2))
    expect(llamadas('/refund')[1]).toEqual(llamadas('/refund')[0])
    expect(llamadas('/preview')).toHaveLength(1)
  })

  it('si la cuenta cambió, dice por qué, vuelve a preguntar y manda lo nuevo', async () => {
    reembolso = async () => Promise.reject(rechazo(409, 'Lo que queda por devolver cambió.', 'REFUND_SPLIT_CHANGED'))
    const user = userEvent.setup()
    mount()
    await hastaConfirmar(user)
    previa = async () => ({ data: { data: vista(10000, 70000) } })
    await user.click(reembolsar())
    await waitFor(() => expect(siguiente()).toBeEnabled())
    expect(toast.mock.calls[0][0].description).toBe('Lo que queda por devolver cambió.')
    expect(llamadas('/refund')).toHaveLength(1)
    await user.click(siguiente())
    expect(screen.getByText('$700.00')).toBeInTheDocument()
    reembolso = async () => ({ data: {} })
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(2))
    expect(llamadas('/refund')[1].parts.map((p: any) => p.saleCents)).toEqual([10000, 70000])
  })

  // La otra caja pudo reembolsar por importe sin que cambie de qué cobro sale cada peso: sólo lo delata la lista de cuando se abrió la ventana.
  const YA_HAY_OTRO = 'Mientras capturabas se registró otra devolución: revísala.'
  it.each([
    ['repartido', vista().parts, 800],
    ['de un solo cobro', [vista().parts[0]], 300],
  ])('%s: manda los reembolsos de cuando se abrió aunque se recalcule; si otra caja hizo uno, avisa y se cierra', async (_caso, parts, precio) => {
    previa = async () => ({ data: { data: { ...vista(), parts } } })
    reembolso = async () => Promise.reject(rechazo(409, YA_HAY_OTRO, 'PACK_NEW_REFUND'))
    const onOpenChange = vi.fn()
    const user = userEvent.setup()
    const props = { orderItems: [{ ...chamarra, unitPrice: precio, total: precio }], orderHref: '/orders/o1', onOpenChange }
    const { rerender } = mount({ ...props, devolucionesDelFolio: ['r1'] })
    rerender({ ...props, devolucionesDelFolio: ['r1', 'el-de-otra-caja'] })
    await hastaConfirmar(user)
    await user.click(reembolsar())
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(llamadas('/refund')).toHaveLength(1)
    expect(llamadas('/refund')[0].devolucionesDelFolioVistas).toEqual(['r1'])
    expect(toast.mock.calls[0][0]).toMatchObject({ description: YA_HAY_OTRO, action: { props: { altText: 'Ver la cuenta' } } })
  })

  it('por importe también las manda; con un SERVIDOR de antes, que no las da, no inventa nada', async () => {
    const user = userEvent.setup()
    const porImporte = async (props: Partial<React.ComponentProps<typeof IssueRefundSheet>>) => {
      const { unmount } = mount(props)
      await user.click(screen.getByRole('button', { name: 'Reembolsos por importe' }))
      await user.type(screen.getByRole('textbox'), '80')
      await user.selectOptions(screen.getByRole('combobox'), 'OTHER')
      await user.click(reembolsar())
      await waitFor(() => expect(llamadas('/refund').length).toBeGreaterThan(0))
      unmount()
      return llamadas('/refund').pop()
    }
    expect(await porImporte({ devolucionesDelFolio: [] })).toMatchObject({ amount: 8000, devolucionesDelFolioVistas: [] })
    post.mockClear()
    expect(await porImporte({})).not.toHaveProperty('devolucionesDelFolioVistas')
  })

  it('si falta una tarjeta de la terminal, lo dice y no deja avanzar', async () => {
    previa = async () => ({
      data: { data: { parts: null, reason: 'NEEDS_TERMINAL', missingCents: 50000, tipAvailableCents: 0, tipDefault: false } },
    })
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByText('Chamarra'))
    expect(await screen.findByText(/\$800\.00 y \$500\.00 se pagaron con tarjeta en la terminal/)).toBeInTheDocument()
    expect(siguiente()).toBeDisabled()
  })

  it('si a la cuenta ya no le alcanza, dice cuánto se puede devolver de la CUENTA, no de este cobro', async () => {
    previa = async () => ({
      data: { data: { parts: null, reason: 'NOT_ENOUGH', missingCents: 10000, tipAvailableCents: 0, tipDefault: false } },
    })
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByText('Chamarra'))
    expect(await screen.findByText(/suma \$800\.00 y así sólo se pueden devolver \$700\.00 de esta cuenta/)).toBeInTheDocument()
    expect(siguiente()).toBeDisabled()
  })

  it('lo que cabe en este cobro se reembolsa como siempre aunque el reparto no conteste', async () => {
    previa = async () => Promise.reject(new Error('timeout'))
    const user = userEvent.setup()
    mount({ orderItems: [{ ...chamarra, unitPrice: 200, total: 200 }], devolucionesDelFolio: ['r1'] })
    await hastaConfirmar(user)
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(1))
    expect(llamadas('/refund')[0]).not.toHaveProperty('parts')
    expect(llamadas('/refund')[0].devolucionesDelFolioVistas).toEqual(['r1'])
  })

  it('lo que cabe en este cobro sale de este cobro, aunque él no pueda repartirse con los demás', async () => {
    previa = async () => ({ data: { data: { ...vista(), parts: [{ ...vista().parts[1], saleCents: 20000 }] } } })
    const user = userEvent.setup()
    mount({ orderItems: [{ ...chamarra, unitPrice: 200, total: 200 }] })
    await hastaConfirmar(user)
    expect(screen.queryByText(/de esta cuenta/)).toBeNull()
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(1))
    expect(llamadas('/refund')[0]).not.toHaveProperty('parts')
  })

  it('si todo salió de OTRO cobro, el aviso lo dice y lleva a él: en el abierto no queda rastro', async () => {
    previa = async () => ({ data: { data: { ...vista(), parts: [vista().parts[1]] } } })
    const user = userEvent.setup()
    mount({ cobrosHref: '/venues/uno/payments' })
    await hastaConfirmar(user)
    await user.click(screen.getByRole('button', { name: /^Anotar reembolso/ }))
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0]).toMatchObject({ title: 'Reembolso anotado', description: 'Salió de otro cobro de esta cuenta.' })
    expect(toast.mock.calls[0][0].action.props.children.props.to).toBe('/venues/uno/payments/p2')
  })

  it('si salió también de este cobro, el aviso es el de siempre', async () => {
    const user = userEvent.setup()
    mount({ cobrosHref: '/venues/uno/payments' })
    await hastaConfirmar(user)
    await user.click(reembolsar())
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast.mock.calls[0][0]).toEqual({ title: 'Reembolso emitido' })
  })

  it('un «no» del SERVIDOR a lo que cabía aquí relee el pago: otra caja ya lo pudo devolver', async () => {
    reembolso = async () => Promise.reject(rechazo(400, 'De este cobro sólo quedan $0.00 por devolver.'))
    const cliente = new QueryClient()
    const releer = vi.spyOn(cliente, 'invalidateQueries')
    const user = userEvent.setup()
    mount({ orderItems: [{ ...chamarra, unitPrice: 200, total: 200 }], repartible: undefined }, cliente)
    await hastaConfirmar(user)
    await user.click(reembolsar())
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(releer.mock.calls.map(([f]) => f?.queryKey)).toEqual(expect.arrayContaining([['payment', 'p1'], ['refunds', 'p1']]))
  })

  it('si todo sale de este cobro es el reembolso de siempre, sin partes', async () => {
    previa = async () => ({ data: { data: { ...vista(), parts: [vista().parts[0]] } } })
    const user = userEvent.setup()
    mount({ orderItems: [{ ...chamarra, unitPrice: 300, total: 300 }] })
    await hastaConfirmar(user)
    expect(screen.queryByText(/de esta cuenta/)).toBeNull()
    await user.click(reembolsar())
    await waitFor(() => expect(llamadas('/refund')).toHaveLength(1))
    expect(llamadas('/refund')[0]).not.toHaveProperty('parts')
  })

  it.each([
    ['con un SERVIDOR anterior', undefined, 800],
    ['si cabe en un cobro con tarjeta de la terminal', 'si-no-cabe' as const, 200],
  ])('%s no pregunta', async (_caso, repartible, precio) => {
    const user = userEvent.setup()
    mount({ repartible, orderItems: [{ ...chamarra, unitPrice: precio, total: precio }] })
    await user.click(screen.getByText('Chamarra'))
    if (precio === 800) expect(screen.getByText(/de la venta de este cobro quedan \$300\.00/)).toBeInTheDocument()
    else expect(siguiente()).toBeEnabled()
    expect(post).not.toHaveBeenCalled()
  })

  it('lo devuelto desde otro cobro de la cuenta ya sale como reembolsado', () => {
    const [linea] = refundableItemsFromOrder([{ ...chamarra, refundedQty: 1, refundedAmount: 800 }], [])
    expect(linea).toMatchObject({ priorRefundedQty: 1, priorRefundedAmount: 800 })
  })
})
