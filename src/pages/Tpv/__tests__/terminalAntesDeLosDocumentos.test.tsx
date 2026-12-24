/** La terminal se paga desde el día 1 y se envía al aprobar los documentos: qué ve el dueño antes de pagar y después (hz:7ec64f51:D2). */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const estado = vi.hoisted(() => ({
  kycStatus: 'NOT_SUBMITTED',
  rol: 'OWNER',
  espera: true,
  pedido: {} as Record<string, unknown>,
  crear: vi.fn(),
}))

const DATOS = vi.hoisted(() => ({
  name: 'Mi negocio',
  email: 'a@b.mx',
  phone: '5550000000',
  address: 'Calle 1',
  city: 'CDMX',
  state: 'CDMX',
  zipCode: '01000',
  country: 'México',
}))

vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true, canAll: () => true }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'v1',
    fullBasePath: '/venues/mi-negocio',
    venue: Object.assign(DATOS, { kycStatus: estado.kycStatus, status: 'ACTIVE' }),
  }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: estado.rol } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: () => '' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: string | { defaultValue?: string }) => (typeof o === 'string' ? o : (o?.defaultValue ?? key)),
  }),
}))
vi.mock('@/services/tpvOrder.service', () => ({
  tpvOrderService: {
    waitsForDocuments: async () => estado.espera,
    create: (...a: unknown[]) => estado.crear(...a),
    getById: async () => ({
      id: 'o1',
      orderNumber: 'AVO-1',
      paymentMethod: 'CARD_STRIPE',
      paymentStatus: 'PAID',
      fulfillmentStatus: 'AWAITING_SERIALS',
      items: [],
      terminals: [],
      ...estado.pedido,
    }),
  },
}))

import TerminalOrderDetail from '../TerminalOrderDetail'
import { TerminalPurchaseWizard } from '../components/purchase-wizard/TerminalPurchaseWizard'

const pintar = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/orders/o1']}>
        <Routes>
          <Route path="/orders/:id" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  estado.kycStatus = 'NOT_SUBMITTED'
  estado.rol = 'OWNER'
  estado.espera = true
  estado.pedido = {}
  estado.crear.mockReset()
  window.location.hash = ''
})

describe('antes de pagar', () => {
  const aviso = /La enviamos en cuanto aprobemos tus documentos; si no los aprobamos, te devolvemos todo tu dinero/

  it('sin documentos aprobados el asistente lo dice desde el primer paso', async () => {
    pintar(<TerminalPurchaseWizard open onOpenChange={() => {}} />)
    expect(await screen.findByText(aviso)).toBeInTheDocument()
  })

  it('con documentos aprobados no aparece', async () => {
    estado.kycStatus = 'VERIFIED'
    pintar(<TerminalPurchaseWizard open onOpenChange={() => {}} />)
    await screen.findByText('purchaseWizard.step1.title')
    expect(screen.queryByText(aviso)).not.toBeInTheDocument()
  })

  it('sin documentos aprobados pero ya con cuenta de cobro (lo dice el SERVIDOR): tampoco', async () => {
    estado.espera = false
    pintar(<TerminalPurchaseWizard open onOpenChange={() => {}} />)
    await waitFor(() => expect(screen.queryByText(aviso)).not.toBeInTheDocument())
  })
})

describe('al confirmar', () => {
  const cerrar = vi.fn()
  const llegarAConfirmar = async () => {
    cerrar.mockClear()
    pintar(<TerminalPurchaseWizard open onOpenChange={cerrar} />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'purchaseWizard.step1.catalog.add' }))[0])
    for (const paso of [2, 3, 4]) {
      fireEvent.click(screen.getByRole('button', { name: 'next' }))
      await screen.findByText(`purchaseWizard.step${paso}.title`)
    }
    fireEvent.click(screen.getByRole('checkbox'))
    return screen.getByRole('button', { name: 'purchaseWizard.step4.placeOrder' })
  }

  it('dos toques seguidos hacen UN pedido', async () => {
    estado.crear.mockReturnValue(new Promise(() => {}))
    const confirmar = await llegarAConfirmar()
    fireEvent.click(confirmar)
    fireEvent.click(confirmar)
    await waitFor(() => expect(confirmar).toBeDisabled())
    expect(estado.crear).toHaveBeenCalledTimes(1)
    // Ni cerrarlo a medio envío: al reabrirlo saldría otro.
    expect(screen.getByRole('button', { name: 'common:close' })).toBeDisabled()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(cerrar).not.toHaveBeenCalled()
  })

  it('con tarjeta sigue apagado mientras abre la página de pago', async () => {
    estado.crear.mockResolvedValue({ orderId: 'o1', redirectUrl: '#pago' })
    const confirmar = await llegarAConfirmar()
    fireEvent.click(confirmar)
    await waitFor(() => expect(window.location.hash).toBe('#pago'))
    expect(confirmar).toBeDisabled()
  })

  it('si falla, se puede volver a tocar', async () => {
    estado.crear.mockRejectedValueOnce(new Error('sin red')).mockReturnValue(new Promise(() => {}))
    const confirmar = await llegarAConfirmar()
    fireEvent.click(confirmar)
    await waitFor(() => expect(estado.crear).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(confirmar).toBeEnabled())
    expect(screen.getByRole('button', { name: 'common:close' })).toBeEnabled()
    fireEvent.click(confirmar)
    await waitFor(() => expect(estado.crear).toHaveBeenCalledTimes(2))
  })
})

describe('después de pagar, en el pedido', () => {
  it('a una gerente le dice a quién pedírselo: «Activar mis cobros» no le abre', async () => {
    estado.rol = 'MANAGER'
    pintar(<TerminalOrderDetail />)
    expect(await screen.findByText(/Pídele al dueño o a un administrador/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Activar mis cobros' })).not.toBeInTheDocument()
  })

  it('sin mandar documentos: dice qué falta y lleva a mandarlos', async () => {
    pintar(<TerminalOrderDetail />)
    expect(await screen.findByText('Para enviarla faltan tus documentos')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Activar mis cobros' })).toHaveAttribute('href', '/venues/mi-negocio/activar-cobros')
  })

  it('ya mandados: dice que los revisamos, sin pedirle nada', async () => {
    estado.kycStatus = 'PENDING_REVIEW'
    pintar(<TerminalOrderDetail />)
    expect(await screen.findByText('Estamos revisando tus documentos')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Activar mis cobros' })).not.toBeInTheDocument()
  })

  it.each([
    ['pagado', { paymentStatus: 'PAID' }],
    ['con el comprobante arriba', { paymentStatus: 'PROOF_UPLOADED', fulfillmentStatus: 'NEW' }],
    ['vencido', { paymentStatus: 'EXPIRED', fulfillmentStatus: 'NEW' }],
  ])('🔴 SPEI %s ya no enseña «haz la transferencia»: pagaría dos veces', async (_n, pedido) => {
    const speiRecipient = { beneficiary: 'Avoqado', bank: 'BBVA', clabe: '012', rfc: 'X', amountCents: 100, concept: 'AVO-1' }
    estado.pedido = { paymentMethod: 'SPEI', speiRecipient, ...pedido }
    pintar(<TerminalOrderDetail />)
    await screen.findByText(/AVO-1/)
    expect(screen.queryByText('Datos para tu transferencia SPEI')).not.toBeInTheDocument()
  })

  it.each([
    ['documentos aprobados', 'VERIFIED', {}],
    ['ya con cuenta de cobro', 'NOT_SUBMITTED', { waitsForDocuments: false }],
    ['todavía sin pagar', 'NOT_SUBMITTED', { paymentStatus: 'AWAITING_PAYMENT', fulfillmentStatus: 'NEW' }],
    ['reembolsado', 'REJECTED', { paymentStatus: 'REFUNDED', fulfillmentStatus: 'CANCELLED' }],
  ])('%s: sin aviso', async (_n, kycStatus, pedido) => {
    estado.kycStatus = kycStatus
    estado.pedido = pedido
    pintar(<TerminalOrderDetail />)
    await screen.findByText(/AVO-1/)
    expect(screen.queryByText(/te devolvemos todo tu dinero/)).not.toBeInTheDocument()
  })
})
