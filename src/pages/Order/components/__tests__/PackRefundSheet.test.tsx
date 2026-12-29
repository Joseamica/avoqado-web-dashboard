/**
 * hz:433063d4:D18 · «Devolver paquete», «Devolver más» y «Ya se devolvió por fuera» en el folio del panel, y los botones del renglón.
 * La API va simulada con el contrato del SERVIDOR (Tasks 18–21). Folios, nombres y montos de ejemplo, inventados.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ordersEs from '@/locales/es/orders.json'
import ordersEn from '@/locales/en/orders.json'
import commonEs from '@/locales/es/common.json'
import type { CobroDelPaquete, EstadoDelPaqueteEnElFolio, PaqueteDelFolio } from '@/services/creditPackFolio.service'
import type { Order } from '@/types'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
const permisos = vi.hoisted(() => ({ lista: ['payments:refund', 'payments:refund-to-cash', 'creditPacks:delete'] as string[] }))
vi.mock('@/api', () => ({ default: api }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => permisos.lista.includes(p) }) }))
const fechas = vi.hoisted(() => ({
  hora: (_d: string): string => '12:41',
  fecha: (d: string) => `el-${String(d).slice(0, 10)}`,
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatTime: (d: string) => fechas.hora(d),
    formatDate: (d: string) => fechas.fecha(d),
    formatDateISO: (d: string) => String(d).slice(0, 10),
  }),
}))
vi.mock('react-i18next', async () => {
  const { default: i18n } = await import('i18next')
  return { useTranslation: (ns = 'common') => ({ t: i18n.getFixedT(null, ns) }) }
})

import { textoDelRechazo } from '../../paqueteDelFolio'
import { PackRefundSheet, type ModoDeLaHoja } from '../PackRefundSheet'
import { ItemsSection } from '../sections/ItemsSection'

type Estado = EstadoDelPaqueteEnElFolio

const EFECTIVO: CobroDelPaquete = {
  paymentId: 'pay-cash',
  metodo: 'CASH',
  etiqueta: 'Efectivo',
  last4: null,
  quedanVentaCents: 100000,
  quedanPropinaCents: 0,
  destinos: [{ destino: 'MISMO_MEDIO', permisoRequerido: 'payments:refund' }],
  porFuera: false,
  devolucionesPrevias: [],
}
// La máquina de efectivo: el servidor la manda a la gaveta y pide el permiso de devolver efectivo de la caja.
const MAQUINA: CobroDelPaquete = {
  ...EFECTIVO,
  paymentId: 'pay-machine',
  quedanVentaCents: 20000,
  destinos: [{ destino: 'GAVETA', permisoRequerido: 'payments:refund-to-cash' }],
}
const TRANSFERENCIA: CobroDelPaquete = {
  ...EFECTIVO,
  paymentId: 'pay-transfer',
  metodo: 'BANK_TRANSFER',
  etiqueta: 'Transferencia',
  quedanVentaCents: 30000,
  destinos: [{ destino: 'MISMO_MEDIO', permisoRequerido: 'payments:refund' }],
}
const TARJETA: CobroDelPaquete = {
  ...EFECTIVO,
  paymentId: 'pay-card',
  metodo: 'CREDIT_CARD',
  etiqueta: 'Tarjeta',
  last4: '4242',
  quedanVentaCents: 60000,
  quedanPropinaCents: 2000,
  destinos: [{ destino: 'SALDO_A_FAVOR', permisoRequerido: 'payments:refund' }],
  porFuera: true,
}
const paquete = (p: Partial<PaqueteDelFolio> = {}): PaqueteDelFolio => ({
  orderItemId: 'oi-pack',
  name: 'Paquete 10 clases',
  totalCents: 100000,
  devueltoCents: 0,
  estado: 'ENTREGADO',
  devueltoFueraDespuesDelRetiroCents: 0,
  devolverMas: false,
  compra: {
    id: 'cpp-1',
    status: 'ACTIVE',
    clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: 10, restantes: 7 }],
    ilimitado: false,
    vencido: false,
    movimientos: 3,
  },
  sugeridoCents: 70000,
  cobros: [EFECTIVO],
  ...p,
})
const estado = (e: Partial<Estado> = {}): Estado => ({
  puede: { devolver: true, retirar: true, absorber: true, quitarAviso: true },
  caso: null,
  avisos: [],
  devolucionesDelFolio: [],
  paquetes: [paquete()],
  ...e,
})
const retirado = (p: Partial<PaqueteDelFolio> = {}) =>
  paquete({
    estado: 'DEVUELTO',
    compra: {
      ...paquete().compra!,
      status: 'REFUNDED',
      clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: 10, restantes: 0 }],
    },
    ...p,
  })

const rechazo = (status: number, data: unknown) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } })
const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const cuerpo = (n = 0) => api.post.mock.calls[n][1] as Record<string, any>

function cliente() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}

function montarHoja(e: Estado, modo: ModoDeLaHoja = 'devolver', onOpenChange = vi.fn(), creadoEn?: string) {
  const client = cliente()
  render(
    <QueryClientProvider client={client}>
      <PackRefundSheet
        venueId="v1"
        orderId="o1"
        orderItemId="oi-pack"
        estado={e}
        modo={modo}
        open
        onOpenChange={onOpenChange}
        creadoEn={creadoEn}
      />
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), onOpenChange, client }
}

const renglonDePaquete = (id = 'oi-pack', name = 'Paquete 10 clases') =>
  ({
    id,
    productId: null,
    productName: name,
    quantity: 1,
    unitPrice: 1000,
    total: 1000,
    creditPackId: 'cp-1',
  }) as unknown as Order['items'][number]
const orden = (items = [renglonDePaquete()]) =>
  ({ id: 'o1', items, subtotal: 1000, total: 1000, taxAmount: 0, tipAmount: 0 }) as unknown as Order

function montarRenglon(e: Estado, items?: Order['items']) {
  api.get.mockResolvedValue({ data: e })
  render(
    <QueryClientProvider client={cliente()}>
      <ItemsSection order={orden(items)} venueId="v1" />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

describe('PackRefundSheet · «Devolver paquete»', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'es', resources: { es: { orders: ordersEs, common: commonEs } }, interpolation: { escapeValue: false } })
  })
  beforeEach(() => {
    api.get.mockReset()
    api.post.mockReset()
    toast.mockReset()
    permisos.lista = ['payments:refund', 'payments:refund-to-cash', 'creditPacks:delete']
  })
  afterEach(() => vi.useRealTimers())

  // hz:05efe1a4:D3: las palabras salen de lo que trae el paquete; sin `productTypes` (SERVIDOR viejo) dice «clases», como la de abajo.
  it.each([
    ['puras clases', ['CLASS'], 'clases'],
    ['puras citas', ['APPOINTMENTS_SERVICE'], 'créditos'],
    ['clases y citas', ['CLASS', 'APPOINTMENTS_SERVICE'], 'créditos'],
    ['un tipo que este panel no conoce', ['ALGO_NUEVO'], 'créditos'],
  ])('las palabras de un paquete de %s', async (_que, productTypes, unidad) => {
    const p = paquete({ compra: { ...paquete().compra!, productTypes: productTypes as string[] } })
    montarHoja(estado({ paquetes: [p] }))
    expect(screen.getByText(`Ya usó 3 de 10 ${unidad}`)).toBeInTheDocument()
    expect(screen.getByText(`sugerido: $700.00 · 7 de 10 ${unidad} sin usar`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Devolver $700.00 y retirar 7 ${unidad}` })).toBeEnabled()
  })

  it('«Retirar el paquete» de citas: con saldo y con un ilimitado', async () => {
    const deCitas = { ...paquete().compra!, productTypes: ['APPOINTMENTS_SERVICE'] }
    const user = montarRenglon(estado({ paquetes: [paquete({ compra: deCitas })] }))
    await user.click(await screen.findByRole('button', { name: 'Retirar el paquete' }))
    expect(screen.getByText('Se retiran los 7 créditos de «Paquete 10 clases» y no se devuelve dinero')).toBeInTheDocument()
    cleanup()

    const ilimitado = { ...deCitas, ilimitado: true, clases: [{ productId: 'm', nombre: 'Masaje', total: null, restantes: null }] }
    const otra = montarRenglon(estado({ paquetes: [paquete({ compra: ilimitado })] }))
    await otra.click(await screen.findByRole('button', { name: 'Retirar el paquete' }))
    expect(screen.getByText('Se retiran los créditos de «Paquete 10 clases» y no se devuelve dinero')).toBeInTheDocument()
  })

  it('sugiere $700 con 3 de 10 usadas', () => {
    montarHoja(estado())
    expect(screen.getByText('Ya usó 3 de 10 clases')).toBeInTheDocument()
    expect(screen.getByText('sugerido: $700.00 · 7 de 10 clases sin usar')).toBeInTheDocument()
    expect(screen.getByLabelText('Importe a devolver')).toHaveValue('700.00')
    expect(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' })).toBeEnabled()
  })

  it('la hoja deja elegir un solo cobro', async () => {
    api.post.mockResolvedValue({ data: { refundPaymentId: 'r1', paquete: retirado() } })
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [EFECTIVO, TRANSFERENCIA] })] }))
    const [efectivo, transferencia] = screen.getAllByRole('radio')
    expect(efectivo).toBeChecked()
    await user.click(transferencia)
    expect(transferencia).toBeChecked()
    expect(efectivo).not.toBeChecked()
    // Topado en lo que le queda a ese cobro, con el aviso de «Devolver más».
    expect(screen.getByLabelText('Importe a devolver')).toHaveValue('300.00')
    expect(
      screen.getByText(/De este cobro salen hasta \$300\.00\. Lo demás lo puedes devolver después con «Devolver más»/),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Devolver $300.00 y retirar 7 clases' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(api.post.mock.calls[0][0]).toBe('/api/v1/dashboard/venues/v1/orders/o1/credit-packs/oi-pack/refund')
    expect(cuerpo()).toMatchObject({
      paymentId: 'pay-transfer',
      amountCents: 30000,
      destino: 'MISMO_MEDIO',
      clasesVistas: [{ productId: 'cls-pilates', restantes: 7 }],
      movimientosVistos: 3,
      devolucionesDelFolioVistas: [],
    })
    expect(cuerpo().idempotencyKey).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })

  it('cobro con tarjeta de la terminal muestra el texto de la terminal', () => {
    montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA] })] }))
    expect(
      screen.getByText(
        'Este paquete se pagó con tarjeta: devuélvelo en la terminal con la tarjeta del cliente y luego toca «Retirar el paquete» en el folio',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/Si la terminal ya no lo deja \(pasó el corte\)/)).toBeInTheDocument()
    expect(screen.getByText('Saldo a favor')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ya se devolvió por fuera' })).toBeInTheDocument()
  })

  it('«Ya se devolvió por fuera» enseña las previas con «Ir al folio» y «Es otra: seguir»', async () => {
    const conPrevia = {
      ...TARJETA,
      devolucionesPrevias: [{ refundPaymentId: 'r-prev', amountCents: 10000, quien: 'Lupita', origen: 'POS', at: '2026-12-14T18:41:00Z' }],
    }
    const { user, onOpenChange } = montarHoja(estado({ paquetes: [paquete({ cobros: [conPrevia] })] }), 'porFuera')
    expect(screen.getByText('Este cobro ya tiene devoluciones anotadas:')).toBeInTheDocument()
    expect(screen.getByText('$100.00 · Lupita · POS · 12:41')).toBeInTheDocument()
    expect(screen.getByText('Si una era del paquete, no la anotes otra vez: retíralo en su renglón del folio.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Número de la devolución')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Es otra: seguir' }))
    expect(screen.getByLabelText('Número de la devolución')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Atrás' }))
    await user.click(screen.getByRole('button', { name: 'Ir al folio' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('$600 tarjeta + $500 efectivo por importe: $50 en «Lo demás» del comprobante de la tarjeta pasa de la hoja al POST', async () => {
    api.post.mockResolvedValue({ data: {} })
    const efectivo500 = { ...EFECTIVO, quedanVentaCents: 50000 }
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, efectivo500] })] }), 'porFuera')
    const delPaquete = screen.getByLabelText('Paquete 10 clases')
    expect(delPaquete).toHaveValue('600.00')
    await user.clear(delPaquete)
    await user.type(delPaquete, '550')
    await user.type(screen.getByLabelText('Lo demás'), '50')
    await user.type(screen.getByLabelText('Número de la devolución'), 'abc-123')
    await user.click(screen.getByRole('button', { name: 'Revisar' }))
    expect(screen.getByText('¿Ya se le devolvieron $600.00 de la tarjeta ···4242 por fuera de Avoqado?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sí, ya se devolvió' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(api.post.mock.calls[0][0]).toBe('/api/v1/dashboard/venues/v1/orders/o1/credit-packs/external-refund')
    expect(cuerpo()).toMatchObject({
      paymentId: 'pay-card',
      receiptNumber: 'abc-123',
      description: null,
      paquetes: [
        { orderItemId: 'oi-pack', amountCents: 55000, clasesVistas: [{ productId: 'cls-pilates', restantes: 7 }], movimientosVistos: 3 },
      ],
      loDemasCents: 5000,
      propinaCents: 0,
      devolucionesDelFolioVistas: [],
    })
  })

  it('«Ya se devolvió por fuera» sin número pide la descripción; «Lo demás» no pasa de lo que le queda al cobro', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA] })] }), 'porFuera')
    await user.type(screen.getByLabelText('Lo demás'), '50')
    expect(screen.getByText('Con lo de los paquetes, de este cobro sólo quedan $0.00 para «Lo demás».')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revisar' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Lo demás'))
    await user.click(screen.getByRole('checkbox', { name: 'Este comprobante no trae número' }))
    expect(screen.getByRole('button', { name: 'Revisar' })).toBeDisabled()
    await user.type(screen.getByLabelText('¿Quién la hizo y cuándo?'), 'El banco, ayer')
    expect(screen.getByRole('button', { name: 'Revisar' })).toBeEnabled()
  })

  it('doble clic manda una sola petición con la misma llave', async () => {
    let soltar: (v: unknown) => void = () => {}
    api.post.mockImplementationOnce(() => Promise.reject(sinRespuesta())).mockImplementationOnce(() => new Promise(r => (soltar = r)))
    const { user } = montarHoja(estado())
    const boton = screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' })
    await user.click(boton)
    await waitFor(() => expect(screen.getByText(/No supimos si se guardó/)).toBeInTheDocument())

    act(() => {
      boton.click()
      boton.click()
    })
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    await act(async () => soltar({ data: { refundPaymentId: 'r1', paquete: retirado() } }))
    expect(api.post).toHaveBeenCalledTimes(2)
    expect(cuerpo(1).idempotencyKey).toBe(cuerpo(0).idempotencyKey)
  })

  it('mientras devuelve no se pasa a «Ya se devolvió por fuera»: la respuesta borraba ese comprobante (hz:fefe1a4f:D4)', async () => {
    api.post.mockReturnValue(new Promise(() => {}))
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...EFECTIVO, porFuera: true }] })] }))
    const porFuera = screen.getByRole('button', { name: 'Ya se devolvió por fuera' })
    expect(porFuera).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    await screen.findByRole('button', { name: 'Devolviendo…' })
    expect(porFuera).toBeDisabled()
  })

  it('con la respuesta lenta (3 s) el botón dice «Devolviendo…» y no se puede volver a tocar', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    api.post.mockImplementation(() => new Promise(r => setTimeout(() => r({ data: { refundPaymentId: 'r1', paquete: retirado() } }), 3000)))
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    montarHoja(estado())
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    const esperando = await screen.findByRole('button', { name: 'Devolviendo…' })
    expect(esperando).toBeDisabled()
    await user.click(esperando)
    expect(api.post).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(api.post).toHaveBeenCalledTimes(1)
  })

  it('PACK_NEW_REFUND → repinta el folio', async () => {
    api.post.mockRejectedValueOnce(
      rechazo(409, { code: 'PACK_NEW_REFUND', message: 'Mientras capturabas se registró otra devolución: revísala.' }),
    )
    api.post.mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: retirado() } })
    const nuevo = estado({
      devolucionesDelFolio: [{ refundPaymentId: 'r-tpv', amountCents: 40000, at: '2026-12-14T18:41:00Z', deLaPuerta: false }],
      paquetes: [paquete({ cobros: [{ ...EFECTIVO, quedanVentaCents: 60000 }] })],
    })
    api.get.mockResolvedValue({ data: nuevo })
    const { user } = montarHoja(estado())
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    expect(await screen.findByText('Mientras capturabas se registró otra devolución: revísala.')).toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/orders/o1/credit-packs'))
    expect(await screen.findByText('Efectivo · le quedan $600.00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Devolver $600.00 y retirar 7 clases' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({ amountCents: 60000, devolucionesDelFolioVistas: ['r-tpv'] })
    // El primer intento no escribió nada: el siguiente es otra operación, con su propia llave (atada a su cuerpo).
    expect(cuerpo(1).idempotencyKey).not.toBe(cuerpo(0).idempotencyKey)
  })

  it.each([
    ['tiempo agotado', Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }), /No supimos si se guardó/],
    ['un 502', rechazo(502, { message: 'Bad Gateway' }), /No supimos si se guardó/],
    // Sale del candado de la venta antes de reconocer la llave: pudo llegar con la devolución ya escrita (rechazoDeSaldo.ts del SERVIDOR).
    [
      'REFUND_AUTHORITY_UNAVAILABLE',
      rechazo(409, { code: 'REFUND_AUTHORITY_UNAVAILABLE', message: 'La venta está ocupada: vuelve a intentarlo.' }),
      /La venta está ocupada/,
    ],
  ])('en duda (%s) el reintento manda la MISMA llave y el folio se vuelve a leer', async (_caso, err, texto) => {
    api.post.mockRejectedValueOnce(err).mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: retirado() } })
    const { user, client } = montarHoja(estado())
    const releer = vi.spyOn(client, 'invalidateQueries')
    const boton = screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' })
    await user.click(boton)
    expect(await screen.findByText(texto)).toBeInTheDocument()
    expect(releer).toHaveBeenCalledWith({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    expect(releer).toHaveBeenCalledWith({ queryKey: ['order', 'v1', 'o1'] })
    // La hoja abierta sigue con su foto: el mismo botón, sin repintar.
    await user.click(boton)
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(1).idempotencyKey).toBe(cuerpo(0).idempotencyKey)
  })

  it('un rechazo definitivo no vuelve a leer el folio por duda', async () => {
    api.post.mockRejectedValueOnce(rechazo(403, { code: 'REFUND_NEEDS_REFUND_TO_CASH', message: 'Te falta el permiso.' }))
    const { user, client } = montarHoja(estado())
    const releer = vi.spyOn(client, 'invalidateQueries')
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    expect(await screen.findByText('Te falta el permiso.')).toBeInTheDocument()
    expect(releer).not.toHaveBeenCalled()
  })

  it('un 403 definitivo (sin el permiso) no escribió nada: el siguiente intento lleva llave nueva', async () => {
    api.post
      .mockRejectedValueOnce(rechazo(403, { code: 'REFUND_NEEDS_REFUND_TO_CASH', message: 'Te falta el permiso para devolver efectivo.' }))
      .mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: retirado() } })
    const { user } = montarHoja(estado())
    const boton = screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' })
    await user.click(boton)
    expect(await screen.findByText('Te falta el permiso para devolver efectivo.')).toBeInTheDocument()
    await user.click(boton)
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(1).idempotencyKey).not.toBe(cuerpo(0).idempotencyKey)
  })

  it.each([
    ['PACK_NEW_REFUND', 409, 'Mientras capturabas se registró otra devolución: revísala.'],
    ['PACK_CLASSES_CHANGED', 409, 'El cliente acaba de usar el paquete: revisa el importe.'],
    ['PACK_OVER_LINE', 400, 'A este paquete sólo le quedan $600.00 por devolver.'],
    [
      'PACK_OTHER_PACK_SHORT',
      409,
      'Esta devolución le quitaría su dinero a otro paquete de este folio. Ahora puedes devolver hasta $400.00; para devolver más, retira antes el otro paquete.',
    ],
  ])('a saldo a favor: STORE_CREDIT_REJECTED con originalCode %s → su mismo texto y repinta', async (originalCode, status, message) => {
    const aSaldo = { ...EFECTIVO, destinos: [{ destino: 'SALDO_A_FAVOR' as const, permisoRequerido: 'payments:refund' as const }] }
    api.post.mockRejectedValueOnce(rechazo(status, { code: 'STORE_CREDIT_REJECTED', message, details: { originalCode } }))
    api.post.mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: retirado() } })
    const usoUna = paquete({
      cobros: [aSaldo],
      sugeridoCents: 60000,
      compra: { ...paquete().compra!, clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: 10, restantes: 6 }], movimientos: 4 },
    })
    api.get.mockResolvedValue({ data: estado({ paquetes: [usoUna] }) })
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [aSaldo] })] }))
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 a saldo a favor y retirar 7 clases' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(await screen.findByText('sugerido: $600.00 · 6 de 10 clases sin usar')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 6 clases' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(1)).toMatchObject({
      amountCents: 60000,
      clasesVistas: [{ productId: 'cls-pilates', restantes: 6 }],
      movimientosVistos: 4,
    })
    expect(cuerpo(1).idempotencyKey).not.toBe(cuerpo(0).idempotencyKey)
  })

  it('un rechazo que no es del paquete (sobre bloqueado) se dice tal cual y no repinta', async () => {
    api.post.mockRejectedValueOnce(
      rechazo(400, {
        code: 'STORE_CREDIT_REJECTED',
        message: 'La tarjeta de regalo está bloqueada.',
        details: { originalCode: 'GIFT_CARD_BLOCKED' },
      }),
    )
    const { user } = montarHoja(estado())
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    expect(await screen.findByText('La tarjeta de regalo está bloqueada.')).toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalled()
  })
})

describe('El renglón del paquete en el folio', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'es', resources: { es: { orders: ordersEs, common: commonEs } }, interpolation: { escapeValue: false } })
  })
  beforeEach(() => {
    api.get.mockReset()
    api.post.mockReset()
    toast.mockReset()
    permisos.lista = ['payments:refund', 'payments:refund-to-cash', 'creditPacks:delete']
  })

  it('dice «Paquete» y, con permiso, «Devolver paquete» y «Retirar el paquete»', async () => {
    montarRenglon(estado())
    expect(screen.getByText('Paquete')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Devolver paquete' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retirar el paquete' })).toBeInTheDocument()
  })

  it('regresión · venta sin paquete: ni «Paquete» ni la lectura del paquete', () => {
    montarRenglon(estado(), [
      { id: 'oi-1', productId: 'p1', productName: 'Shake', quantity: 1, unitPrice: 100, total: 100 } as unknown as Order['items'][number],
    ])
    expect(screen.getByText('Shake')).toBeInTheDocument()
    expect(screen.queryByText('Paquete')).not.toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalled()
  })

  it('sin permiso, el texto del permiso', async () => {
    montarRenglon(estado({ puede: { devolver: false, retirar: false, absorber: false, quitarAviso: false } }))
    expect(await screen.findByText('Para devolver un paquete hace falta el permiso de reembolsar compras de paquetes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Devolver paquete' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retirar el paquete' })).not.toBeInTheDocument()
  })

  it('con creditPacks:delete sin payments:refund → ve «Retirar el paquete» y no «Devolver paquete»', async () => {
    montarRenglon(estado({ puede: { devolver: false, retirar: true, absorber: true, quitarAviso: false } }))
    expect(await screen.findByRole('button', { name: 'Retirar el paquete' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Devolver paquete' })).not.toBeInTheDocument()
  })

  it('SIN_PAGAR → sin botones', async () => {
    montarRenglon(estado({ paquetes: [paquete({ estado: 'SIN_PAGAR', compra: null })] }))
    expect(within(await screen.findByTestId('pack-line-oi-pack')).queryAllByRole('button')).toHaveLength(0)
  })

  it('«Retirar el paquete» confirma «Se retiran las 7 clases…» y manda las clases que vio, sin faltante', async () => {
    api.post.mockResolvedValue({ data: {} })
    const user = montarRenglon(estado())
    await user.click(await screen.findByRole('button', { name: 'Retirar el paquete' }))
    expect(screen.getByText('Se retiran las 7 clases de «Paquete 10 clases» y no se devuelve dinero')).toBeInTheDocument()
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retirar el paquete' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(api.post.mock.calls[0][0]).toBe('/api/v1/dashboard/venues/v1/orders/o1/credit-packs/oi-pack/retire')
    expect(cuerpo()).toMatchObject({
      clasesVistas: [{ productId: 'cls-pilates', restantes: 7 }],
      movimientosVistos: 3,
      faltanteVistoCents: null,
    })
  })

  it('tras devolver, pinta el renglón con el paquete de la respuesta', async () => {
    api.post.mockResolvedValue({ data: { refundPaymentId: 'r1', paquete: retirado({ devueltoCents: 70000 }) } })
    const user = montarRenglon(estado())
    await user.click(await screen.findByRole('button', { name: 'Devolver paquete' }))
    api.get.mockImplementation(() => new Promise(() => {})) // la relectura no contesta: lo pinta la respuesta
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    expect(await screen.findByText('Retirado · devuelto $700.00 de $1,000.00')).toBeInTheDocument()
  })

  it('en duda, al cerrar la hoja el renglón ya no se queda con lo viejo: se volvió a leer el folio', async () => {
    api.post.mockRejectedValueOnce(Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' }))
    const user = montarRenglon(estado())
    await user.click(await screen.findByRole('button', { name: 'Devolver paquete' }))
    // La devolución sí entró: la relectura ya la trae.
    api.get.mockResolvedValue({ data: estado({ paquetes: [retirado({ devueltoCents: 70000 })] }) })
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    expect(await screen.findByText(/No supimos si se guardó/)).toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByText('Retirado · devuelto $700.00 de $1,000.00')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Devolver paquete' })).not.toBeInTheDocument()
  })

  it('único paquete ya retirado, pagado con tarjeta → «Ya se devolvió por fuera» sigue a la vista y abre su captura', async () => {
    const user = montarRenglon(estado({ paquetes: [retirado({ cobros: [TARJETA] })] }))
    await user.click(await screen.findByRole('button', { name: 'Ya se devolvió por fuera' }))
    expect(screen.getByLabelText('Número de la devolución')).toBeInTheDocument()
  })

  it('con payments:read sin permiso de devolver → no ve «Ya se devolvió por fuera»', async () => {
    montarRenglon(
      estado({
        puede: { devolver: false, retirar: true, absorber: true, quitarAviso: false },
        paquetes: [retirado({ cobros: [TARJETA] })],
      }),
    )
    expect(await screen.findByText('Retirado')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ya se devolvió por fuera' })).not.toBeInTheDocument()
  })

  it('devuelto $600 de $1,000 → «Retirado · devuelto $600 de $1,000» y «Devolver más», que abre la hoja sin clases y sólo con los cobros que tienen saldo', async () => {
    const user = montarRenglon(
      estado({
        paquetes: [
          retirado({
            devueltoCents: 60000,
            devolverMas: true,
            cobros: [
              { ...EFECTIVO, quedanVentaCents: 0 },
              { ...TRANSFERENCIA, quedanVentaCents: 40000 },
            ],
          }),
        ],
      }),
    )
    expect(await screen.findByText('Retirado · devuelto $600.00 de $1,000.00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Devolver más' }))
    const hoja = screen.getByRole('dialog')
    expect(within(hoja).queryByText(/Ya usó/)).not.toBeInTheDocument()
    expect(within(hoja).getAllByRole('radio', { name: /le quedan/ })).toHaveLength(1)
    expect(within(hoja).getByText('Transferencia · le quedan $400.00')).toBeInTheDocument()
    expect(within(hoja).getByRole('button', { name: 'Devolver $400.00' })).toBeEnabled()
  })

  it('devolverMas false → sin «Devolver más»', async () => {
    montarRenglon(estado({ paquetes: [retirado({ devueltoCents: 60000, devolverMas: false, cobros: [TRANSFERENCIA] })] }))
    expect(await screen.findByText('Retirado · devuelto $600.00 de $1,000.00')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Devolver más' })).not.toBeInTheDocument()
  })

  it('«Devolver más» con una devolución de la terminal después del retiro → enseña el aviso de no devolverlos otra vez', async () => {
    const user = montarRenglon(
      estado({
        paquetes: [
          retirado({ devueltoCents: 60000, devolverMas: true, devueltoFueraDespuesDelRetiroCents: 40000, cobros: [TRANSFERENCIA] }),
        ],
      }),
    )
    await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
    expect(
      screen.getByText(
        'Después de retirar el paquete se devolvieron $400.00 de este folio: si eran de este paquete, no los devuelvas otra vez',
      ),
    ).toBeInTheDocument()
  })

  it('dos paquetes retirados en momentos distintos y una devolución de la terminal entre los dos → el aviso sale sólo en el primero', async () => {
    const a = retirado({
      orderItemId: 'oi-a',
      name: 'Paquete A',
      devueltoCents: 60000,
      devolverMas: true,
      devueltoFueraDespuesDelRetiroCents: 40000,
      cobros: [TRANSFERENCIA],
    })
    const b = retirado({
      orderItemId: 'oi-b',
      name: 'Paquete B',
      devueltoCents: 60000,
      devolverMas: true,
      devueltoFueraDespuesDelRetiroCents: 0,
      cobros: [TRANSFERENCIA],
    })
    const user = montarRenglon(estado({ paquetes: [a, b] }), [renglonDePaquete('oi-a', 'Paquete A'), renglonDePaquete('oi-b', 'Paquete B')])
    const aviso = /Después de retirar el paquete se devolvieron/

    await user.click(within(await screen.findByTestId('pack-line-oi-a')).getByRole('button', { name: 'Devolver más' }))
    expect(within(screen.getByRole('dialog')).getByText(aviso)).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(within(screen.getByTestId('pack-line-oi-b')).getByRole('button', { name: 'Devolver más' }))
    expect(within(screen.getByRole('dialog')).queryByText(aviso)).not.toBeInTheDocument()
  })
})

describe('Pulidos del panel con paquetes (T27a)', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'es', resources: { es: { orders: ordersEs, common: commonEs } }, interpolation: { escapeValue: false } })
  })
  beforeEach(() => {
    api.get.mockReset()
    api.post.mockReset()
    toast.mockReset()
    permisos.lista = ['payments:refund', 'payments:refund-to-cash', 'creditPacks:delete', 'payments:read']
  })
  const TEXTO_TERMINAL = 'Este paquete se pagó con tarjeta: devuélvelo en la terminal con la tarjeta del cliente'
  const OTRA_TERMINAL = 'Este cobro con tarjeta no se hizo en una terminal de Avoqado'

  it('1 · una tarjeta de OTRA terminal (seDevuelveEnLaTerminal false) no dice «devuélvelo en la terminal» y guía a «Ya se devolvió por fuera»', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...TARJETA, seDevuelveEnLaTerminal: false }] })] }))
    expect(screen.queryByText(new RegExp(TEXTO_TERMINAL))).not.toBeInTheDocument()
    expect(screen.getByText(new RegExp(OTRA_TERMINAL))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ya se devolvió por fuera' }))
    expect(screen.getByLabelText('Número de la devolución')).toBeInTheDocument()
  })

  it('1 · si el servidor dice que es de la terminal (true), manda esa marca aunque haya otro destino', () => {
    const conMismoMedio = { ...TARJETA, seDevuelveEnLaTerminal: true, destinos: [...TARJETA.destinos, ...TRANSFERENCIA.destinos] }
    montarHoja(estado({ paquetes: [paquete({ cobros: [conMismoMedio] })] }))
    expect(screen.getByText(new RegExp(TEXTO_TERMINAL))).toBeInTheDocument()
  })

  it('2 · un cobro en efectivo devuelto por el mismo medio dice «Efectivo»; la gaveta, «Efectivo de la caja»', () => {
    const { unmount } = render(
      <QueryClientProvider client={cliente()}>
        <PackRefundSheet venueId="v1" orderId="o1" orderItemId="oi-pack" estado={estado()} modo="devolver" open onOpenChange={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(screen.getByText('Efectivo', { exact: true })).toBeInTheDocument()
    expect(screen.queryByText('Por el mismo medio')).not.toBeInTheDocument()
    unmount()
    montarHoja(estado({ paquetes: [paquete({ cobros: [MAQUINA] })] }))
    expect(screen.getByText('Efectivo de la caja')).toBeInTheDocument()
  })

  it('2 · la transferencia devuelta por el mismo medio sigue diciendo «Por el mismo medio»', () => {
    montarHoja(estado({ paquetes: [paquete({ cobros: [TRANSFERENCIA] })] }))
    expect(screen.getByText('Por el mismo medio')).toBeInTheDocument()
  })

  it('4 · «Devolver más» con tarjeta de la terminal no manda a «Retirar el paquete»: ya está retirado', async () => {
    const user = montarRenglon(
      estado({
        paquetes: [retirado({ devueltoCents: 60000, devolverMas: true, cobros: [{ ...TARJETA, quedanVentaCents: 40000 }] })],
      }),
    )
    await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
    expect(screen.getByText(TEXTO_TERMINAL)).toBeInTheDocument()
    expect(screen.queryByText(/luego toca «Retirar el paquete»/)).not.toBeInTheDocument()
  })

  it('5 · puede devolver pero sin payments:read: dice que falta el permiso, no «nada por devolver»', () => {
    permisos.lista = ['payments:refund', 'creditPacks:delete']
    montarHoja(estado({ paquetes: [paquete({ cobros: [] })] }))
    expect(screen.getByText('Te falta el permiso «Ver pagos y transacciones» para ver los cobros de este paquete.')).toBeInTheDocument()
    expect(screen.queryByText(/ya no les queda nada por devolver/)).not.toBeInTheDocument()
  })

  it('5 · con payments:read y todos los cobros en 0, sí dice «nada por devolver»', () => {
    montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...EFECTIVO, quedanVentaCents: 0 }] })] }))
    expect(screen.getByText('A los cobros de este paquete ya no les queda nada por devolver.')).toBeInTheDocument()
  })

  it('6 · «Lo demás» dice su tope (lo que queda del cobro menos lo de los paquetes), no todo el saldo del cobro', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA] })] }), 'porFuera')
    const delPaquete = screen.getByLabelText('Paquete 10 clases')
    await user.clear(delPaquete)
    await user.type(delPaquete, '400')
    await user.type(screen.getByLabelText('Lo demás'), '300')
    expect(screen.getByText('Con lo de los paquetes, de este cobro sólo quedan $200.00 para «Lo demás».')).toBeInTheDocument()
  })

  it('7 · «Ya usó 0 de 1 clase» en singular', () => {
    const una = paquete({
      compra: { ...paquete().compra!, clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: 1, restantes: 1 }] },
    })
    montarHoja(estado({ paquetes: [una] }))
    expect(screen.getByText('Ya usó 0 de 1 clase')).toBeInTheDocument()
  })

  const SOLO_PROPINA = { ...TARJETA, paymentId: 'pay-card-tip', last4: '1111', quedanVentaCents: 0, quedanPropinaCents: 5000 }

  it('10 · un cobro con tarjeta que sólo conserva propina SÍ se ofrece en «Ya se devolvió por fuera» (selector)', () => {
    montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, SOLO_PROPINA] })] }), 'porFuera')
    expect(screen.getByText('¿De qué cobro con tarjeta?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Tarjeta ···1111/ })).toBeInTheDocument()
  })

  it('10 · el selector dice la propina que le queda al cobro; sin propina, sólo la venta', () => {
    const sinPropina = { ...TARJETA, paymentId: 'pay-card-2', last4: '2222', quedanPropinaCents: 0 }
    montarHoja(estado({ paquetes: [paquete({ cobros: [SOLO_PROPINA, sinPropina] })] }), 'porFuera')
    expect(screen.getByRole('button', { name: 'Tarjeta ···1111 · le quedan $0.00 de venta y $50.00 de propina' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tarjeta ···2222 · le quedan $600.00' })).toBeInTheDocument()
  })

  it('10 · «Ya se devolvió por fuera» se ofrece en el renglón con una tarjeta que sólo conserva propina', async () => {
    montarRenglon(estado({ paquetes: [retirado({ cobros: [SOLO_PROPINA] })] }))
    expect(await screen.findByText('Retirado')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ya se devolvió por fuera' })).toBeInTheDocument()
  })

  it('10 · «Devolver paquete» no ofrece el cobro al que ya no le queda venta (sólo propina)', () => {
    montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, SOLO_PROPINA] })] }))
    expect(screen.getAllByRole('radio', { name: /le quedan/ })).toHaveLength(1)
    expect(screen.queryByText(/···1111/)).not.toBeInTheDocument()
  })

  it('10 · con venta en $0 y propina de $50, «Lo demás» en $0 no estorba: se manda la devolución de la propina', async () => {
    api.post.mockResolvedValue({ data: {} })
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [SOLO_PROPINA] })] }), 'porFuera')
    await user.type(screen.getByLabelText('Número de la devolución'), 'prop-1')
    await user.type(screen.getByLabelText('Propina'), '50')
    await user.click(screen.getByRole('button', { name: 'Revisar' }))
    await user.click(screen.getByRole('button', { name: 'Sí, ya se devolvió' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(cuerpo()).toMatchObject({
      paymentId: 'pay-card-tip',
      receiptNumber: 'prop-1',
      paquetes: [],
      loDemasCents: 0,
      propinaCents: 5000,
    })
  })

  it('10 · en «Devolver paquete», una tarjeta que sólo conserva propina se llega por «Ya se devolvió por fuera» (el paquete se pagó con efectivo)', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [EFECTIVO, SOLO_PROPINA] })] }))
    expect(screen.getAllByRole('radio', { name: /le quedan/ })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Ya se devolvió por fuera' }))
    expect(screen.getByLabelText('Número de la devolución')).toBeInTheDocument()
  })

  it('10 · si ningún cobro tiene venta por devolver, el aviso de «nada por devolver» trae «Ya se devolvió por fuera» para la propina', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [SOLO_PROPINA] })] }))
    expect(screen.getByText('A los cobros de este paquete ya no les queda nada por devolver.')).toBeInTheDocument()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Ya se devolvió por fuera' }))
    expect(screen.getByLabelText('Número de la devolución')).toBeInTheDocument()
  })

  it('10 · con una tarjeta con venta y otra sólo con propina, el botón abre el selector de cobros', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, SOLO_PROPINA] })] }))
    await user.click(screen.getByRole('button', { name: 'Ya se devolvió por fuera' }))
    expect(screen.getByText('¿De qué cobro con tarjeta?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Tarjeta ···1111/ })).toBeInTheDocument()
  })

  it('10 · sin tarjeta con propina pendiente no hay botón de «por fuera» en un cobro en efectivo', () => {
    montarHoja(estado({ paquetes: [paquete({ cobros: [EFECTIVO] })] }))
    expect(screen.queryByRole('button', { name: 'Ya se devolvió por fuera' })).not.toBeInTheDocument()
  })

  // Tras guardar, el folio se vuelve a leer ANTES de otra operación: nunca se manda como «visto» lo que la pantalla no enseñó.
  const diferido = <T,>() => {
    let ok!: (v: T) => void
    let mal!: (e: unknown) => void
    const promesa = new Promise<T>((a, b) => {
      ok = a
      mal = b
    })
    return { promesa, ok, mal }
  }
  const montarConCliente = (client = cliente()) => {
    render(
      <QueryClientProvider client={client}>
        <ItemsSection order={orden()} venueId="v1" />
      </QueryClientProvider>,
    )
    return { user: userEvent.setup(), client }
  }
  const PARTE = { refundPaymentId: 'r1', amountCents: 70000, at: '2026-12-14T18:50:00Z', deLaPuerta: true }
  const trasLaPrimeraParte = () => retirado({ devueltoCents: 70000, devolverMas: true, cobros: [{ ...EFECTIVO, quedanVentaCents: 30000 }] })

  it('«Devolver paquete» y luego «Devolver más»: mientras se relee el folio los botones están apagados con «Actualizando…»; al leerlo manda la primera devolución', async () => {
    const relectura = diferido<{ data: Estado }>()
    api.get.mockResolvedValueOnce({ data: estado() }).mockReturnValueOnce(relectura.promesa)
    api.post.mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: trasLaPrimeraParte() } })
    api.post.mockResolvedValueOnce({ data: { refundPaymentId: 'r2', paquete: retirado({ devueltoCents: 100000 }) } })
    const { user } = montarConCliente()
    await user.click(await screen.findByRole('button', { name: 'Devolver paquete' }))
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('button', { name: 'Devolver más' })).toBeDisabled()
    expect(screen.getByText('Actualizando…')).toBeInTheDocument()
    await act(async () => relectura.ok({ data: estado({ devolucionesDelFolio: [PARTE], paquetes: [trasLaPrimeraParte()] }) }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Devolver más' })).toBeEnabled())
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Devolver más' }))
    await user.click(screen.getByRole('button', { name: 'Devolver $300.00' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(0).devolucionesDelFolioVistas).toEqual([])
    expect(cuerpo(1).devolucionesDelFolioVistas).toEqual(['r1'])
  })

  it('«Ya se devolvió por fuera» con dos devoluciones: apagado mientras se relee; después la hoja enseña las previas y manda x1 y x2', async () => {
    const relectura = diferido<{ data: Estado }>()
    const antes = estado({ paquetes: [retirado({ devueltoCents: 60000, devolverMas: true, cobros: [TARJETA, TRANSFERENCIA] })] })
    const previas = ['x1', 'x2'].map(id => ({
      refundPaymentId: id,
      amountCents: id === 'x1' ? 10000 : 7000,
      quien: 'Lupita',
      origen: 'Por fuera',
      at: '2026-12-14T18:50:00Z',
    }))
    const despues = estado({
      devolucionesDelFolio: previas.map(d => ({
        refundPaymentId: d.refundPaymentId,
        amountCents: d.amountCents,
        at: d.at,
        deLaPuerta: true,
      })),
      paquetes: [
        retirado({ devueltoCents: 60000, devolverMas: true, cobros: [{ ...TARJETA, devolucionesPrevias: previas }, TRANSFERENCIA] }),
      ],
    })
    api.get.mockResolvedValueOnce({ data: antes }).mockReturnValueOnce(relectura.promesa)
    api.post.mockResolvedValueOnce({ data: { captureId: 'c1', refundPaymentIds: ['x1', 'x2'] } })
    api.post.mockResolvedValueOnce({ data: { refundPaymentId: 'r3', paquete: retirado({ devueltoCents: 90000 }) } })
    const { user } = montarConCliente()
    await user.click(await screen.findByRole('button', { name: 'Ya se devolvió por fuera' }))
    await user.type(screen.getByLabelText('Número de la devolución'), 'abc-1')
    await user.clear(screen.getByLabelText('Paquete 10 clases'))
    await user.type(screen.getByLabelText('Paquete 10 clases'), '100')
    // Como la respuesta real: una devolución por el paquete y otra por lo demás con la propina (dos ids).
    await user.type(screen.getByLabelText('Lo demás'), '50')
    await user.type(screen.getByLabelText('Propina'), '20')
    await user.click(screen.getByRole('button', { name: 'Revisar' }))
    await user.click(screen.getByRole('button', { name: 'Sí, ya se devolvió' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1))
    expect(cuerpo(0)).toMatchObject({ paquetes: [{ orderItemId: 'oi-pack', amountCents: 10000 }], loDemasCents: 5000, propinaCents: 2000 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ya se devolvió por fuera' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Devolver más' })).toBeDisabled()
    await act(async () => relectura.ok({ data: despues }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ya se devolvió por fuera' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Ya se devolvió por fuera' }))
    expect(screen.getByText('Este cobro ya tiene devoluciones anotadas:')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
    await user.click(screen.getByRole('radio', { name: /Transferencia · le quedan/ }))
    await user.click(screen.getByRole('button', { name: /^Devolver \$/ }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(cuerpo(1).devolucionesDelFolioVistas).toEqual(['x1', 'x2'])
  })

  it('si la relectura falla, los botones siguen apagados y la línea dice «No se pudo cargar el paquete.» con «Reintentar»', async () => {
    api.get
      .mockResolvedValueOnce({ data: estado() })
      .mockRejectedValueOnce(sinRespuesta())
      .mockResolvedValueOnce({ data: estado({ devolucionesDelFolio: [PARTE], paquetes: [trasLaPrimeraParte()] }) })
    api.post.mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: trasLaPrimeraParte() } })
    const { user } = montarConCliente()
    await user.click(await screen.findByRole('button', { name: 'Devolver paquete' }))
    await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
    expect(await screen.findByText('No se pudo cargar el paquete.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Devolver más' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Devolver más' })).toBeEnabled())
    expect(screen.queryByText('No se pudo cargar el paquete.')).not.toBeInTheDocument()
  })

  it('una relectura de fondo de otra persona (no tras guardar nosotros) no apaga nada', async () => {
    const relectura = diferido<{ data: Estado }>()
    api.get.mockResolvedValueOnce({ data: estado() }).mockReturnValueOnce(relectura.promesa)
    const { client } = montarConCliente()
    expect(await screen.findByRole('button', { name: 'Devolver paquete' })).toBeEnabled()
    await act(async () => {
      void client.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    })
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('button', { name: 'Devolver paquete' })).toBeEnabled()
    expect(screen.queryByText('Actualizando…')).not.toBeInTheDocument()
  })

  // H2: lo que viene escrito nunca es más de lo que toca; el texto dice el importe sugerido aunque el cobro no alcance.
  describe('el importe que viene escrito', () => {
    const DIEZ_Y_OCHO = { total: 18, restantes: 15 }
    const conClases = {
      ...paquete().compra!,
      clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: DIEZ_Y_OCHO.total, restantes: DIEZ_Y_OCHO.restantes }],
    }
    const grande = (p: Partial<PaqueteDelFolio> = {}) => paquete({ totalCents: 320000, compra: conClases, sugeridoCents: 266667, ...p })

    it('«Devolver paquete» con un cobro que no alcanza: trae el tope del cobro y el texto dice el sugerido completo', () => {
      montarHoja(estado({ paquetes: [grande({ cobros: [{ ...EFECTIVO, quedanVentaCents: 200000 }] })] }))
      expect(screen.getByLabelText('Importe a devolver')).toHaveValue('2000.00')
      expect(screen.getByText('sugerido: $2,666.67 · 15 de 18 clases sin usar')).toBeInTheDocument()
    })

    it('«Devolver más» trae el sugerido (lo que falta), no todo lo que le queda al renglón', async () => {
      const user = montarRenglon(
        estado({
          paquetes: [
            retirado({
              totalCents: 320000,
              devueltoCents: 200000,
              devolverMas: true,
              sugeridoCents: 66667,
              cobros: [{ ...TRANSFERENCIA, quedanVentaCents: 120000 }],
            }),
          ],
        }),
      )
      await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
      expect(screen.getByLabelText('Importe a devolver')).toHaveValue('666.67')
      expect(screen.getByText('sugerido: $666.67, lo que falta')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Devolver $666.67' })).toBeEnabled()
    })

    it('«Devolver más» no pasa de lo que le queda al cobro ni al renglón', async () => {
      const user = montarRenglon(
        estado({
          paquetes: [
            retirado({
              totalCents: 320000,
              devueltoCents: 200000,
              devolverMas: true,
              sugeridoCents: 66667,
              cobros: [{ ...TRANSFERENCIA, quedanVentaCents: 30000 }],
            }),
          ],
        }),
      )
      await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
      expect(screen.getByLabelText('Importe a devolver')).toHaveValue('300.00')
    })

    it.each([
      ['0', 0],
      ['null', null],
    ])('«Devolver más» con sugerido %s: el importe viene vacío y el botón apagado', async (_n, sugeridoCents) => {
      const user = montarRenglon(
        estado({ paquetes: [retirado({ devueltoCents: 60000, devolverMas: true, sugeridoCents, cobros: [TRANSFERENCIA] })] }),
      )
      await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
      expect(screen.getByLabelText('Importe a devolver')).toHaveValue('')
      expect(screen.queryByText(/sugerido:/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Devolver $0.00' })).toBeDisabled()
    })
  })

  // H4: con tarjeta de la terminal no hay destino escogido de entrada, y el botón dice a dónde va el dinero si no es «por el mismo medio».
  describe('el destino en el botón', () => {
    const DE_LA_TERMINAL = { ...TARJETA, seDevuelveEnLaTerminal: true }

    it('tarjeta de la terminal: ningún destino escogido, el botón apagado; al escoger «Saldo a favor» el botón lo dice', async () => {
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [DE_LA_TERMINAL] })] }))
      const saldo = screen.getByRole('radio', { name: 'Saldo a favor' })
      expect(saldo).not.toBeChecked()
      expect(screen.getByRole('button', { name: 'Devolver $600.00 y retirar 7 clases' })).toBeDisabled()
      await user.click(saldo)
      expect(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 7 clases' })).toBeEnabled()
    })

    it('efectivo por el mismo medio o por la gaveta: sin frase; tarjeta no de la terminal con saldo: «a saldo a favor»', () => {
      const { unmount } = render(
        <QueryClientProvider client={cliente()}>
          <PackRefundSheet venueId="v1" orderId="o1" orderItemId="oi-pack" estado={estado()} modo="devolver" open onOpenChange={vi.fn()} />
        </QueryClientProvider>,
      )
      expect(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' })).toBeInTheDocument()
      unmount()
      const { unmount: otra } = render(
        <QueryClientProvider client={cliente()}>
          <PackRefundSheet
            venueId="v1"
            orderId="o1"
            orderItemId="oi-pack"
            estado={estado({ paquetes: [paquete({ cobros: [MAQUINA] })] })}
            modo="devolver"
            open
            onOpenChange={vi.fn()}
          />
        </QueryClientProvider>,
      )
      expect(screen.getByRole('button', { name: 'Devolver $200.00 y retirar 7 clases' })).toBeInTheDocument()
      otra()
      montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...TARJETA, seDevuelveEnLaTerminal: false }] })] }))
      expect(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 7 clases' })).toBeInTheDocument()
    })

    it('transferencia devuelta en efectivo o en transferencia, y efectivo devuelto por transferencia', async () => {
      const aEfectivo = {
        ...TRANSFERENCIA,
        destinos: [
          { destino: 'MISMO_MEDIO' as const, permisoRequerido: 'payments:refund' as const },
          { destino: 'EFECTIVO_ESCOGIDO' as const, permisoRequerido: 'payments:refund' as const },
        ],
      }
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [aEfectivo] })] }))
      expect(screen.getByRole('button', { name: 'Devolver $300.00 y retirar 7 clases' })).toBeInTheDocument()
      await user.click(screen.getByRole('radio', { name: 'Efectivo' }))
      expect(screen.getByRole('button', { name: 'Devolver $300.00 en efectivo y retirar 7 clases' })).toBeInTheDocument()
    })

    it('efectivo devuelto por transferencia dice «por transferencia»; a una transferencia, su misma transferencia no lo dice', async () => {
      const aTransfer = {
        ...EFECTIVO,
        destinos: [
          { destino: 'MISMO_MEDIO' as const, permisoRequerido: 'payments:refund' as const },
          { destino: 'TRANSFERENCIA' as const, permisoRequerido: 'payments:refund' as const },
        ],
      }
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [aTransfer] })] }))
      await user.click(screen.getByRole('radio', { name: 'Transferencia' }))
      expect(screen.getByRole('button', { name: 'Devolver $700.00 por transferencia y retirar 7 clases' })).toBeInTheDocument()
    })

    it('«Devolver más» también lo dice, y en inglés', async () => {
      const user = montarRenglon(
        estado({
          paquetes: [
            retirado({
              devueltoCents: 60000,
              devolverMas: true,
              sugeridoCents: 40000,
              cobros: [{ ...TARJETA, seDevuelveEnLaTerminal: false, quedanVentaCents: 40000 }],
            }),
          ],
        }),
      )
      await user.click(await screen.findByRole('button', { name: 'Devolver más' }))
      expect(screen.getByRole('button', { name: 'Devolver $400.00 a saldo a favor' })).toBeInTheDocument()
    })
  })

  // Codex r6 #4: tras un rechazo que repinta, la hoja conserva el cobro y el destino que la persona escogió (si siguen ofrecidos).
  describe('al repintar tras un rechazo', () => {
    const CON_SALDO = {
      ...TARJETA,
      seDevuelveEnLaTerminal: false,
      destinos: [
        { destino: 'MISMO_MEDIO' as const, permisoRequerido: 'payments:refund' as const },
        { destino: 'SALDO_A_FAVOR' as const, permisoRequerido: 'payments:refund' as const },
      ],
    }
    const cambio = () => rechazo(409, { code: 'PACK_CLASSES_CHANGED', message: 'El cliente acaba de usar el paquete: revisa el importe.' })

    it('la tarjeta con «Saldo a favor» que escogió sigue escogida (y no el primer cobro con su destino de fábrica)', async () => {
      api.post.mockRejectedValueOnce(cambio()).mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: retirado() } })
      api.get.mockResolvedValue({ data: estado({ paquetes: [paquete({ cobros: [EFECTIVO, CON_SALDO] })] }) })
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [EFECTIVO, CON_SALDO] })] }))
      await user.click(screen.getByRole('radio', { name: /Tarjeta ···4242/ }))
      await user.click(screen.getByRole('radio', { name: 'Saldo a favor' }))
      await user.click(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 7 clases' }))
      expect(await screen.findByText('El cliente acaba de usar el paquete: revisa el importe.')).toBeInTheDocument()
      await waitFor(() => expect(api.get).toHaveBeenCalled())
      expect(await screen.findByRole('radio', { name: /Tarjeta ···4242/ })).toBeChecked()
      expect(screen.getByRole('radio', { name: 'Saldo a favor' })).toBeChecked()
      await user.click(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 7 clases' }))
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).toMatchObject({ paymentId: 'pay-card', destino: 'SALDO_A_FAVOR' })
    })

    it('si el destino que escogió ya no se ofrece, queda ninguno escogido y el botón apagado', async () => {
      api.post.mockRejectedValueOnce(cambio())
      const sinSaldo = { ...CON_SALDO, destinos: [CON_SALDO.destinos[0]] }
      api.get.mockResolvedValue({
        data: estado({
          paquetes: [
            paquete({
              cobros: [
                {
                  ...sinSaldo,
                  destinos: [...sinSaldo.destinos, { destino: 'TRANSFERENCIA' as const, permisoRequerido: 'payments:refund' as const }],
                },
              ],
            }),
          ],
        }),
      })
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [CON_SALDO] })] }))
      await user.click(screen.getByRole('radio', { name: 'Saldo a favor' }))
      await user.click(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 7 clases' }))
      await screen.findByText('El cliente acaba de usar el paquete: revisa el importe.')
      await waitFor(() => expect(screen.getByRole('radio', { name: 'Transferencia' })).toBeInTheDocument())
      expect(screen.getByRole('radio', { name: 'Transferencia' })).not.toBeChecked()
      expect(screen.getByRole('radio', { name: 'Por el mismo medio' })).not.toBeChecked()
      expect(screen.getByRole('button', { name: /^Devolver \$600\.00/ })).toBeDisabled()
    })
  })

  // Codex r7: tras el aviso, la hoja vuelve sin sorpresas.
  describe('al volver tras un aviso', () => {
    const CON_SALDO2 = {
      ...TARJETA,
      seDevuelveEnLaTerminal: false,
      destinos: [{ destino: 'SALDO_A_FAVOR' as const, permisoRequerido: 'payments:refund' as const }],
    }
    const cambio = () => rechazo(409, { code: 'PACK_CLASSES_CHANGED', message: 'El cliente acaba de usar el paquete: revisa el importe.' })

    it('si el cobro que escogió ya no está, no se escoge ninguno; el único que queda se escoge a mano y se puede seguir', async () => {
      api.post.mockRejectedValueOnce(cambio()).mockResolvedValueOnce({ data: { refundPaymentId: 'r1', paquete: retirado() } })
      api.get.mockResolvedValue({ data: estado({ paquetes: [paquete({ cobros: [EFECTIVO] })] }) })
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [EFECTIVO, CON_SALDO2] })] }))
      await user.click(screen.getByRole('radio', { name: /Tarjeta ···4242/ }))
      await user.click(screen.getByRole('button', { name: 'Devolver $600.00 a saldo a favor y retirar 7 clases' }))
      await screen.findByText('El cliente acaba de usar el paquete: revisa el importe.')
      const efectivo = await screen.findByRole('radio', { name: /^Efectivo · le quedan/ })
      expect(screen.getAllByRole('radio').filter(r => r.getAttribute('data-state') === 'checked')).toHaveLength(0)
      expect(screen.queryByRole('button', { name: /^Devolver \$/ })).not.toBeInTheDocument()
      await user.click(efectivo)
      // Un solo destino, y se pinta como opción (nunca como renglón fijo).
      expect(screen.getByRole('radio', { name: 'Efectivo' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Devolver $700.00 y retirar 7 clases' }))
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
      expect(cuerpo(1)).toMatchObject({ paymentId: 'pay-cash' })
    })

    it('el importe que tecleó a mano se conserva si todavía cabe; el sugerido es sólo para un campo que nadie tocó', async () => {
      api.post.mockRejectedValueOnce(cambio())
      const conTodo = estado({ paquetes: [paquete({ cobros: [CON_SALDO2] })] })
      api.get.mockResolvedValue({ data: conTodo })
      const { user } = montarHoja(conTodo)
      const importe = screen.getByLabelText('Importe a devolver')
      await user.clear(importe)
      await user.type(importe, '123.45')
      await user.click(screen.getByRole('button', { name: 'Devolver $123.45 a saldo a favor y retirar 7 clases' }))
      await screen.findByText('El cliente acaba de usar el paquete: revisa el importe.')
      await waitFor(() => expect(api.get).toHaveBeenCalled())
      expect(await screen.findByLabelText('Importe a devolver')).toHaveValue('123.45')
    })

    it('si lo tecleado ya no cabe, el campo queda vacío (no se rearma con el sugerido)', async () => {
      api.post.mockRejectedValueOnce(cambio())
      const menos = estado({ paquetes: [paquete({ cobros: [{ ...CON_SALDO2, quedanVentaCents: 10000 }] })] })
      api.get.mockResolvedValue({ data: menos })
      const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [CON_SALDO2] })] }))
      const importe = screen.getByLabelText('Importe a devolver')
      await user.clear(importe)
      await user.type(importe, '500')
      await user.click(screen.getByRole('button', { name: 'Devolver $500.00 a saldo a favor y retirar 7 clases' }))
      await screen.findByText('El cliente acaba de usar el paquete: revisa el importe.')
      await waitFor(() => expect(screen.getByText(/le quedan \$100\.00/)).toBeInTheDocument())
      expect(screen.getByLabelText('Importe a devolver')).toHaveValue('')
    })
  })

  it('tarjeta de la terminal con un solo destino sin escoger: dice «Elige a dónde se devuelve»', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...TARJETA, seDevuelveEnLaTerminal: true }] })] }))
    expect(screen.getByText('Elige a dónde se devuelve')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Saldo a favor' }))
    expect(screen.queryByText('Elige a dónde se devuelve')).not.toBeInTheDocument()
  })

  it('el importe sugerido también se dice en un paquete sin entregar y en uno ilimitado sin usar', () => {
    const { unmount } = render(
      <QueryClientProvider client={cliente()}>
        <PackRefundSheet
          venueId="v1"
          orderId="o1"
          orderItemId="oi-pack"
          estado={estado({ paquetes: [paquete({ estado: 'RETENIDO', compra: null, sugeridoCents: 100000 })] })}
          modo="devolver"
          open
          onOpenChange={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByText('sugerido: $1,000.00')).toBeInTheDocument()
    unmount()
    const ilimitado = paquete({
      compra: {
        ...paquete().compra!,
        ilimitado: true,
        clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: null, restantes: null }],
      },
      sugeridoCents: 100000,
    })
    montarHoja(estado({ paquetes: [ilimitado] }))
    expect(screen.getByText('sugerido: $1,000.00')).toBeInTheDocument()
  })

  // Dos cobros del mismo folio con la misma tarjeta se distinguen por su hora (y su importe, si aun así se leen igual).
  describe('cobros con la misma tarjeta', () => {
    const A = {
      ...TARJETA,
      paymentId: 'pay-a',
      at: '2026-12-14T18:41:00Z',
      totalCents: 13500,
      quedanVentaCents: 12000,
      quedanPropinaCents: 1500,
    }
    const B = {
      ...TARJETA,
      paymentId: 'pay-b',
      at: '2026-12-14T19:05:00Z',
      totalCents: 13500,
      quedanVentaCents: 12000,
      quedanPropinaCents: 1500,
    }
    beforeEach(() => {
      fechas.hora = d => String(d).slice(11, 16)
    })
    afterEach(() => {
      fechas.hora = () => '12:41'
    })

    it('en «Devolver paquete» se leen por su hora', () => {
      montarHoja(estado({ paquetes: [paquete({ cobros: [A, { ...B, quedanVentaCents: 9000 }] })] }))
      expect(screen.getByRole('radio', { name: 'Tarjeta ···4242 · 18:41 · le quedan $120.00' })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'Tarjeta ···4242 · 19:05 · le quedan $90.00' })).toBeInTheDocument()
    })

    it('si aun con la hora se leen igual, suma «cobro de $135.00»', () => {
      montarHoja(estado({ paquetes: [paquete({ cobros: [A, { ...B, at: A.at }] })] }))
      expect(screen.getAllByRole('radio', { name: 'Tarjeta ···4242 · 18:41 · cobro de $135.00 · le quedan $120.00' })).toHaveLength(2)
    })

    it('«¿De qué cobro con tarjeta?» los distingue por hora y dice la propina que queda', () => {
      montarHoja(estado({ paquetes: [paquete({ cobros: [A, B] })] }), 'porFuera')
      expect(
        screen.getByRole('button', { name: 'Tarjeta ···4242 · 18:41 · le quedan $120.00 de venta y $15.00 de propina' }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: 'Tarjeta ···4242 · 19:05 · le quedan $120.00 de venta y $15.00 de propina' }),
      ).toBeInTheDocument()
    })

    it('un solo cobro: con su hora, sin importe', () => {
      montarHoja(estado({ paquetes: [paquete({ cobros: [A] })] }))
      expect(screen.getByRole('radio', { name: 'Tarjeta ···4242 · 18:41 · le quedan $120.00' })).toBeInTheDocument()
    })

    it('si el cobro es de otro día que el folio, dice también la fecha', () => {
      montarHoja(
        estado({ paquetes: [paquete({ cobros: [{ ...A, at: '2026-12-15T18:41:00Z' }] })] }),
        'devolver',
        vi.fn(),
        '2026-12-14T17:00:00Z',
      )
      expect(screen.getByRole('radio', { name: 'Tarjeta ···4242 · el-2026-12-15 · 18:41 · le quedan $120.00' })).toBeInTheDocument()
    })

    it('sin `at` (servidor anterior), como siempre', () => {
      montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, { ...TARJETA, paymentId: 'pay-card-2' }] })] }))
      expect(screen.getAllByRole('radio', { name: 'Tarjeta ···4242 · le quedan $600.00' })).toHaveLength(2)
    })
  })

  it('1 · tarjeta de otra terminal con MISMO_MEDIO: ninguna guía de terminal', () => {
    const cobro = {
      ...TARJETA,
      seDevuelveEnLaTerminal: false,
      destinos: [{ destino: 'MISMO_MEDIO' as const, permisoRequerido: 'payments:refund' as const }],
    }
    montarHoja(estado({ paquetes: [paquete({ cobros: [cobro] })] }))
    expect(screen.queryByText(new RegExp(TEXTO_TERMINAL))).not.toBeInTheDocument()
    expect(screen.queryByText(new RegExp(OTRA_TERMINAL))).not.toBeInTheDocument()
  })

  const sinEntregar = () => paquete({ estado: 'RETENIDO', compra: null, sugeridoCents: 100000 })
  const TITULO_SIN_ENTREGAR = 'Paquete sin entregar'

  it('RETENIDO · el renglón avisa «Paquete sin entregar» con qué hacer', async () => {
    montarRenglon(estado({ paquetes: [sinEntregar()] }))
    expect(await screen.findByText(TITULO_SIN_ENTREGAR)).toBeInTheDocument()
    expect(
      screen.getByText(
        'Este paquete ya se pagó, pero algo del folio no cuadra (un descuento o dinero devuelto). Se vuelve a revisar solo cada noche. Si ya no se va a entregar, usa «Devolver paquete» o «Retirar el paquete».',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Devolver paquete' })).toBeInTheDocument()
  })

  it.each([
    ['ENTREGADO', paquete()],
    ['DEVUELTO', retirado()],
    ['SIN_PAGAR', paquete({ estado: 'SIN_PAGAR', compra: null })],
  ])('%s · no enseña «Paquete sin entregar»', async (_n, p) => {
    montarRenglon(estado({ paquetes: [p] }))
    expect(await screen.findByTestId('pack-line-oi-pack')).toBeInTheDocument()
    expect(screen.queryByText(TITULO_SIN_ENTREGAR)).not.toBeInTheDocument()
  })

  it('RETENIDO · la hoja no habla de clases usadas y el botón dice «Devolver $1,000.00 y retirar el paquete»', () => {
    montarHoja(estado({ paquetes: [sinEntregar()] }))
    expect(screen.queryByText(/Ya usó/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Importe a devolver')).toHaveValue('1000.00')
    expect(screen.getByRole('button', { name: 'Devolver $1,000.00 y retirar el paquete' })).toBeEnabled()
  })

  it('«Ya se devolvió por fuera» limita el número a 100 letras y la descripción a 500 (lo que acepta el servidor)', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA] })] }), 'porFuera')
    expect(screen.getByLabelText('Número de la devolución')).toHaveAttribute('maxlength', '100')
    await user.click(screen.getByRole('checkbox', { name: 'Este comprobante no trae número' }))
    expect(screen.getByLabelText('¿Quién la hizo y cuándo?')).toHaveAttribute('maxlength', '500')
  })

  it('8 · retirado sin devolver dinero dice sólo «Retirado»', async () => {
    montarRenglon(estado({ paquetes: [retirado({ devueltoCents: 0 })] }))
    expect(await screen.findByText('Retirado')).toBeInTheDocument()
    expect(screen.queryByText(/devuelto/)).not.toBeInTheDocument()
  })
})

describe('Pulidos del panel con paquetes (T27a) · en inglés', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'en',
      resources: { es: { orders: ordersEs, common: commonEs }, en: { orders: ordersEn } },
      interpolation: { escapeValue: false },
    })
  })
  beforeEach(async () => {
    api.get.mockReset()
    permisos.lista = ['payments:refund', 'payments:refund-to-cash', 'creditPacks:delete', 'payments:read']
    await i18next.changeLanguage('en')
  })
  afterEach(async () => {
    await i18next.changeLanguage('es')
  })

  it('un paquete de citas en inglés cuenta «credits»', async () => {
    const compra = { ...paquete().compra!, productTypes: ['APPOINTMENTS_SERVICE'] }
    const { user } = montarHoja(estado({ paquetes: [paquete({ compra, cobros: [{ ...TARJETA, seDevuelveEnLaTerminal: true }] })] }))
    expect(screen.getByText('Used 3 of 10 credits')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Store credit' }))
    expect(screen.getByRole('button', { name: 'Refund $600.00 to store credit and remove 7 credits' })).toBeInTheDocument()
  })

  it('4 · el botón en inglés dice a dónde va el dinero', async () => {
    const { user } = montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...TARJETA, seDevuelveEnLaTerminal: true }] })] }))
    await user.click(screen.getByRole('radio', { name: 'Store credit' }))
    expect(screen.getByRole('button', { name: 'Refund $600.00 to store credit and remove 7 classes' })).toBeInTheDocument()
  })

  it('9 · el origen de las devoluciones previas y la etiqueta del cobro salen en inglés; lo desconocido, tal cual', () => {
    const previas = ['Terminal', 'Panel', 'Por fuera', 'POS', 'Panel o POS', 'Caja del fondo'].map((origen, i) => ({
      refundPaymentId: `r${i}`,
      amountCents: 10000,
      quien: null,
      origen,
      at: '2026-12-14T18:41:00Z',
    }))
    montarHoja(estado({ paquetes: [paquete({ cobros: [{ ...TARJETA, devolucionesPrevias: previas }] })] }), 'porFuera')
    expect(screen.getByText('$100.00 · Terminal · 12:41', { selector: 'li' })).toBeInTheDocument()
    expect(screen.getByText('$100.00 · Panel or POS · 12:41')).toBeInTheDocument()
    expect(screen.getByText('$100.00 · Elsewhere · 12:41')).toBeInTheDocument()
    expect(screen.getByText('$100.00 · Caja del fondo · 12:41')).toBeInTheDocument()
    expect(screen.queryByText(/Por fuera|Panel o POS/)).not.toBeInTheDocument()
  })

  it('9 · la etiqueta «Tarjeta» sale «Card», «Efectivo» «Cash» y un nombre propio del negocio, tal cual', () => {
    const vales = { ...TRANSFERENCIA, etiqueta: 'Vales Sodexo' }
    montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, EFECTIVO, vales] })] }))
    expect(screen.getByLabelText('Card ···4242 · $600.00 left')).toBeInTheDocument()
    expect(screen.getByLabelText('Cash · $1,000.00 left')).toBeInTheDocument()
    expect(screen.getByLabelText('Vales Sodexo · $300.00 left')).toBeInTheDocument()
  })

  it('10 · el selector dice la propina que queda, en inglés', () => {
    const soloPropina = { ...TARJETA, paymentId: 'pay-card-tip', last4: '1111', quedanVentaCents: 0, quedanPropinaCents: 5000 }
    montarHoja(estado({ paquetes: [paquete({ cobros: [TARJETA, soloPropina] })] }), 'porFuera')
    expect(screen.getByRole('button', { name: 'Card ···1111 · $0.00 in sales and $50.00 in tips left' })).toBeInTheDocument()
  })

  it('2 · efectivo por el mismo medio dice «Cash»', () => {
    montarHoja(estado())
    expect(screen.getByText('Cash', { exact: true })).toBeInTheDocument()
  })

  it('7 · «Used 0 of 1 class» en singular', () => {
    const una = paquete({
      compra: { ...paquete().compra!, clases: [{ productId: 'cls-pilates', nombre: 'Pilates', total: 1, restantes: 1 }] },
    })
    montarHoja(estado({ paquetes: [una] }))
    expect(screen.getByText('Used 0 of 1 class')).toBeInTheDocument()
  })

  it('8 · retirado sin dinero dice «Removed» a secas', async () => {
    montarRenglon(estado({ paquetes: [retirado({ devueltoCents: 0 })] }))
    expect(await screen.findByText('Removed')).toBeInTheDocument()
  })

  it('RETENIDO · «Pack not delivered» en inglés', async () => {
    montarRenglon(estado({ paquetes: [paquete({ estado: 'RETENIDO', compra: null, sugeridoCents: 100000 })] }))
    expect(await screen.findByText('Pack not delivered')).toBeInTheDocument()
    expect(
      screen.getByText(/This pack is already paid, but something on the order doesn't add up \(a discount or money refunded\)/),
    ).toBeInTheDocument()
  })

  it('5 · sin payments:read, el permiso con su nombre en inglés', () => {
    permisos.lista = ['payments:refund', 'creditPacks:delete']
    montarHoja(estado({ paquetes: [paquete({ cobros: [] })] }))
    expect(screen.getByText(/You need the «View payments and transactions» permission/)).toBeInTheDocument()
  })
})

describe('textoDelRechazo · con el panel en inglés, los rechazos con datos', () => {
  beforeAll(async () => {
    await i18next.init({
      lng: 'en',
      resources: { es: { orders: ordersEs, common: commonEs }, en: { orders: ordersEn } },
      interpolation: { escapeValue: false },
    })
  })
  afterEach(async () => {
    await i18next.changeLanguage('es')
  })
  beforeEach(async () => {
    await i18next.changeLanguage('en')
  })
  const t = (k: string, o?: Record<string, unknown>) => i18next.getFixedT(null, 'orders')(k, o)

  it.each([
    [
      'PACK_OVER_LINE',
      400,
      { n: '600.00' },
      'A este paquete sólo le quedan $600.00 por devolver.',
      'This pack only has $600.00 left to refund.',
    ],
    [
      'PACK_EXTERNAL_DUPLICATE',
      409,
      { quién: 'Ana', 'hh:mm': '12:41' },
      'Esta devolución ya se registró · Ana · 12:41',
      'This refund was already recorded · Ana · 12:41',
    ],
    [
      'PACK_PURCHASE_IN_FOLIO',
      400,
      { folio: 'W7K3P' },
      'Esta compra se pagó en el folio W7K3P: devuélvela con «Devolver paquete».',
      'This purchase was paid in order W7K3P: refund it with «Refund pack».',
    ],
    [
      'PACK_OTHER_PACK_SHORT',
      409,
      { n: '400.00' },
      'Esta devolución le quitaría su dinero a otro paquete de este folio. Ahora puedes devolver hasta $400.00; para devolver más, retira antes el otro paquete.',
      'This refund would take the money from another pack on this order. You can refund up to $400.00 now; to refund more, remove the other pack first.',
    ],
    [
      'PACK_OTHER_PACK_SHORT',
      409,
      { n: '0.00' },
      'Esta devolución le quitaría su dinero a otro paquete de este folio. Ahora puedes devolver hasta $0.00; para devolver más, retira antes el otro paquete.',
      'This refund would take the money from another pack on this order. You can refund up to $0.00 now; to refund more, remove the other pack first.',
    ],
  ])('%s: con sus datos en `details`, en inglés; sin ellos, el texto del SERVIDOR', (code, status, details, mensaje, enIngles) => {
    expect(textoDelRechazo(rechazo(status, { code, message: mensaje, details }), t)).toBe(enIngles)
    // Envuelto a saldo a favor: los datos viajan junto a `originalCode`.
    expect(
      textoDelRechazo(rechazo(status, { code: 'STORE_CREDIT_REJECTED', message: mensaje, details: { ...details, originalCode: code } }), t),
    ).toBe(enIngles)
    expect(textoDelRechazo(rechazo(status, { code, message: mensaje }), t)).toBe(mensaje)
  })

  it('PERMISSION_DENIED: en inglés su texto, en español el del servidor y su llave', () => {
    const e = rechazo(403, { code: 'PERMISSION_DENIED', message: 'No tienes permiso para esto.' })
    expect(textoDelRechazo(e, t)).toBe("You don't have permission to do this. Ask whoever manages the business.")
    expect(ordersEs.pack.errors.codes.PERMISSION_DENIED).toBe('No tienes permiso para esto. Pídeselo a quien administra el negocio.')
  })

  it('PACK_OTHER_PACK_SHORT en español (llave del panel), con $0.00 también', () => {
    expect(ordersEs.pack.errors.codes.PACK_OTHER_PACK_SHORT).toBe(
      'Esta devolución le quitaría su dinero a otro paquete de este folio. Ahora puedes devolver hasta ${{n}}; para devolver más, retira antes el otro paquete.',
    )
  })

  it('en español, el texto del SERVIDOR tal cual', async () => {
    await i18next.changeLanguage('es')
    const mensaje = 'A este paquete sólo le quedan $600.00 por devolver.'
    expect(textoDelRechazo(rechazo(400, { code: 'PACK_OVER_LINE', message: mensaje, details: { n: '600.00' } }), t)).toBe(mensaje)
  })
})
