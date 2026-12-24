/** Qué lee el dueño de su pedido de terminal al volver al alta, con los textos reales en español (hz:7ec64f51:D8 y D9). */
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BuyTpvStep } from '../steps/BuyTpvStep'

const pedido = vi.hoisted(() => ({ actual: {} as Record<string, unknown> }))

vi.mock('react-i18next', () => import('./traduccionesDePrueba'))
vi.mock('@/pages/Tpv/components/purchase-wizard/TerminalPurchaseWizard', () => ({ TerminalPurchaseWizard: () => null }))
vi.mock('@/services/tpvOrder.service', () => ({ tpvOrderService: { getById: async () => pedido.actual } }))

async function pintar(estado: Record<string, unknown>) {
  pedido.actual = { id: 'o1', orderNumber: 'TO-1', items: [], totalCents: 100, paymentMethod: 'SPEI', fulfillmentStatus: 'NEW', ...estado }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BuyTpvStep onNext={vi.fn()} venueId="v1" tpvOrderId="o1" {...({} as any)} />
    </QueryClientProvider>,
  )
  await screen.findByText(/TO-1/)
}
const ofreceOtra = () => screen.queryByRole('button', { name: 'Intentar de nuevo' }) !== null

describe('estado del pedido de terminal en el alta', () => {
  beforeEach(() => {
    pedido.actual = {}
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

  it('comprobante rechazado sin motivo: no enseña un «Motivo:» vacío', async () => {
    await pintar({ paymentStatus: 'REJECTED', speiRejectionReason: null })
    expect(screen.getByText('Necesitamos otro comprobante')).toBeTruthy()
    expect(screen.queryByText(/Motivo:/)).toBeNull()
  })
})
