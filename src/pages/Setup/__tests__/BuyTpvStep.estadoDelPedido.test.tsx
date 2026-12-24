/** Qué lee el dueño de su pedido de terminal al volver al alta, con los textos reales en español (hz:7ec64f51:D8 y D9). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BuyTpvStep } from '../steps/BuyTpvStep'

const pedido = vi.hoisted(() => ({
  actual: {} as Record<string, unknown>,
  leer: null as null | (() => Promise<unknown>),
  lista: null as null | (() => Promise<unknown[]>),
}))

vi.mock('react-i18next', () => import('./traduccionesDePrueba'))
vi.mock('@/pages/Tpv/components/purchase-wizard/TerminalPurchaseWizard', () => ({ TerminalPurchaseWizard: () => null }))
vi.mock('@/services/tpvOrder.service', () => ({
  tpvOrderService: {
    getById: async () => (pedido.leer ? pedido.leer() : pedido.actual),
    listForVenue: async () => (pedido.lista ? pedido.lista() : []),
  },
}))

const falla = (status: number) => Promise.reject({ response: { status } })

async function pintar(estado: Record<string, unknown>) {
  pedido.actual = { id: 'o1', orderNumber: 'TO-1', items: [], totalCents: 100, paymentMethod: 'SPEI', fulfillmentStatus: 'NEW', ...estado }
  pintarSinEsperar()
  await screen.findByText(/TO-1/)
}
function pintarSinEsperar() {
  const onNext = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BuyTpvStep onNext={onNext} venueId="v1" tpvOrderId="o1" {...({} as any)} />
    </QueryClientProvider>,
  )
  return onNext
}
const ofreceOtra = () => screen.queryByRole('button', { name: 'Intentar de nuevo' }) !== null

describe('estado del pedido de terminal en el alta', () => {
  beforeEach(() => {
    pedido.actual = {}
    pedido.leer = null
    pedido.lista = null
  })

  it.each([
    [
      'se regresó de pagar con tarjeta sin terminar',
      { paymentStatus: 'AWAITING_PAYMENT', paymentMethod: 'CARD_STRIPE' },
      'Esperando tu pago',
      /Si no terminaste de pagar, intenta de nuevo/,
      true,
    ],
    ['esperando comprobante', { paymentStatus: 'AWAITING_PROOF' }, 'Esperando comprobante SPEI', /Dispositivos → Pedidos/, false],
    [
      'comprobante en revisión',
      { paymentStatus: 'PROOF_UPLOADED' },
      'Comprobante recibido — revisando',
      /por correo cuando lo aprobemos/,
      false,
    ],
    [
      'vencido por SPEI',
      { paymentStatus: 'EXPIRED' },
      'Pedido vencido',
      'Si ya transferiste, no vuelvas a pagar: escríbenos a hola@avoqado.io con tu comprobante y el número de este pedido.',
      true,
    ],
    [
      'vencido con tarjeta',
      { paymentStatus: 'EXPIRED', paymentMethod: 'CARD_STRIPE' },
      'Pedido vencido',
      'Puedes intentar de nuevo o saltar este paso.',
      true,
    ],
    ['reembolsado', { paymentStatus: 'REFUNDED' }, 'Pedido cancelado', 'Puedes intentar de nuevo o saltar este paso.', true],
    [
      'cancelado',
      { paymentStatus: 'PAID', fulfillmentStatus: 'CANCELLED' },
      'Pedido cancelado',
      'Puedes intentar de nuevo o saltar este paso.',
      true,
    ],
    [
      'cancelado con el comprobante rechazado',
      { paymentStatus: 'REJECTED', fulfillmentStatus: 'CANCELLED' },
      'Pedido cancelado',
      'Puedes intentar de nuevo o saltar este paso.',
      true,
    ],
    [
      'pagado',
      { paymentStatus: 'PAID', fulfillmentStatus: 'AWAITING_SERIALS' },
      'Pago confirmado',
      'La enviamos en cuanto aprobemos tus documentos.',
      false,
    ],
    [
      'serie asignada',
      { paymentStatus: 'PAID', fulfillmentStatus: 'SERIALS_ASSIGNED' },
      'Estamos preparando tu terminal',
      'Cuando salga te mandamos el número de guía por correo.',
      false,
    ],
    ['enviado', { paymentStatus: 'PAID', fulfillmentStatus: 'SHIPPED' }, 'Tu terminal está en camino', /Dispositivos → Pedidos/, false],
    ['entregado', { paymentStatus: 'PAID', fulfillmentStatus: 'DELIVERED' }, 'Entregada', /Dispositivos/, false],
  ])('%s', async (_caso, estado, titulo, ayuda, otra) => {
    await pintar(estado)
    expect(screen.getByText(titulo)).toBeTruthy()
    expect(screen.getByText(ayuda)).toBeTruthy()
    expect(ofreceOtra()).toBe(otra)
  })

  it('comprobante rechazado: pide otro con su motivo, dice dónde subirlo y no ofrece comprar otra', async () => {
    await pintar({ paymentStatus: 'REJECTED', speiRejectionReason: 'No se lee la fecha.' })
    expect(screen.getByText('Necesitamos otro comprobante')).toBeTruthy()
    expect(screen.queryByText('Pedido cancelado')).toBeNull()
    const ayuda = screen.getByText(/no vuelvas a pagar/).textContent
    expect(ayuda).toContain('Motivo: No se lee la fecha.')
    expect(ayuda).toContain('Dispositivos → Pedidos')
    expect(ofreceOtra()).toBe(false)
  })

  it('🔴 una lectura que falla mientras espera el pago no cambia la pantalla por «Compra tu terminal»', async () => {
    await pintar({ paymentStatus: 'AWAITING_PAYMENT', paymentMethod: 'CARD_STRIPE' })
    let lecturas = 0
    pedido.leer = () => (++lecturas === 1 ? falla(503) : Promise.resolve({ ...pedido.actual, paymentStatus: 'PAID' }))
    await waitFor(() => expect(lecturas).toBe(1), { timeout: 5000 })
    expect(screen.getByText('Esperando tu pago')).toBeTruthy()
    expect(screen.queryByText(/Ver catálogo y comprar/)).toBeNull()
    expect(await screen.findByText('Pago confirmado', {}, { timeout: 5000 })).toBeTruthy()
  }, 15_000)

  it('🔴 si el pedido no se pudo leer, no ofrece comprar otro; deja reintentar y terminar', async () => {
    pedido.leer = () => falla(503)
    const onNext = pintarSinEsperar()
    fireEvent.click(await screen.findByRole('button', { name: /Terminar onboarding/ }))
    expect(screen.queryByText(/Ver catálogo y comprar/)).toBeNull()
    expect(onNext.mock.calls[0][0].tpvPurchase).toMatchObject({ tpvOrderId: 'o1', skipped: false })
  })

  it('un pedido que ya no existe sí deja comprar', async () => {
    pedido.leer = () => falla(404)
    pintarSinEsperar()
    expect(await screen.findByText(/Ver catálogo y comprar/)).toBeTruthy()
  })

  it('🔴 si compró, salió del paso y al volver falla la lectura, no usa el «no hay pedido» de antes', async () => {
    const paso = (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BuyTpvStep onNext={vi.fn()} venueId="v1" tpvOrderId={null} {...({} as any)} />
      </QueryClientProvider>
    )
    const { unmount } = render(paso)
    expect(await screen.findByText(/Ver catálogo y comprar/)).toBeTruthy()
    unmount()
    await new Promise(r => setTimeout(r, 10))
    pedido.lista = () => falla(503)
    render(paso)
    expect(await screen.findByRole('button', { name: /Terminar onboarding/ })).toBeTruthy()
    expect(screen.queryByText(/Ver catálogo y comprar/)).toBeNull()
  })

  it('comprobante rechazado sin motivo: no enseña un «Motivo:» vacío', async () => {
    await pintar({ paymentStatus: 'REJECTED', speiRejectionReason: null })
    expect(screen.getByText('Necesitamos otro comprobante')).toBeTruthy()
    expect(screen.queryByText(/Motivo:/)).toBeNull()
  })
})
