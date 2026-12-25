import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import TerminalOrderDetail from '../TerminalOrderDetail'

const acceso = vi.hoisted(() => ({ permisos: [] as string[], pedido: {} as Record<string, unknown> }))

vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    can: (p: string) => acceso.permisos.includes(p),
    canAny: () => false,
    canAll: () => false,
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: () => '' }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string | { defaultValue?: string }) =>
      typeof fallback === 'string' ? fallback : (fallback?.defaultValue ?? key),
  }),
}))
vi.mock('@/services/tpvOrder.service', () => ({
  tpvOrderService: {
    getById: async () => ({
      id: 'o1',
      venueId: 'venue-1',
      orderNumber: 'TO-1',
      paymentMethod: 'SPEI',
      paymentStatus: 'AWAITING_PROOF',
      fulfillmentStatus: 'PENDING',
      speiRecipient: { beneficiary: 'Avoqado', bank: 'BBVA', clabe: '012', amountCents: 100, concept: 'TO-1' },
      items: [],
      terminals: [],
      ...acceso.pedido,
    }),
    uploadProof: vi.fn(),
  },
}))

function pintar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/orders/o1']}>
        <Routes>
          <Route path="/orders/:id" element={<TerminalOrderDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('comprobante SPEI del pedido de terminal', () => {
  beforeEach(() => {
    acceso.permisos = []
    acceso.pedido = {}
  })

  it('sin tpv:create no muestra la zona de subida y sí el aviso', async () => {
    pintar()
    expect(await screen.findByText(/lo sube quien puede comprar terminales/i)).toBeTruthy()
    expect(screen.queryByText('Arrastra el comprobante aquí')).toBeNull()
  })

  it('con tpv:create muestra la zona de subida y no el aviso', async () => {
    acceso.permisos = ['tpv:create']
    pintar()
    expect(await screen.findByText('Arrastra el comprobante aquí')).toBeTruthy()
    expect(screen.queryByText(/lo sube quien puede comprar terminales/i)).toBeNull()
  })
})

// hz:7ec64f51:D8 — la guía se ve en el pedido aunque el correo no haya salido.
describe('guía del envío', () => {
  beforeEach(() => {
    acceso.permisos = []
  })

  it('enviado: enseña la paquetería y el número de guía', async () => {
    acceso.pedido = { paymentStatus: 'PAID', fulfillmentStatus: 'SHIPPED', carrier: 'DHL', trackingNumber: 'GUIA-77' }
    pintar()
    expect(await screen.findByText('GUIA-77')).toBeTruthy()
    expect(screen.getByText('Número de guía')).toBeTruthy()
    expect(screen.getByText('DHL')).toBeTruthy()
  })

  it('sin enviar (o con un SERVIDOR anterior): no enseña una guía vacía', async () => {
    acceso.pedido = { paymentStatus: 'PAID', fulfillmentStatus: 'SERIALS_ASSIGNED' }
    pintar()
    await screen.findByText(/TO-1/)
    expect(screen.queryByText('Número de guía')).toBeNull()
  })
})

// hz:7d798c6d:D1 — con serie + código se activa la terminal: sólo lo ve quien puede activarla.
describe('código de activación en el pedido', () => {
  const terminals = [{ id: 't1', name: 'Caja 1', serialNumber: 'AVQD-1', activationCode: 'K7P2QX', status: 'PENDING_ACTIVATION' }]

  it.each([
    ['con tpv:update lo enseña', ['tpv:update'], true],
    ['sólo con ver Dispositivos no aparece ni su letrero', ['tpv:read'], false],
  ])('%s; la terminal y su serie se ven siempre', async (_, permisos, seVe) => {
    acceso.permisos = permisos
    acceso.pedido = { paymentStatus: 'PAID', fulfillmentStatus: 'SHIPPED', terminals }
    pintar()
    expect(await screen.findByText('Serial: AVQD-1')).toBeTruthy()
    expect(!!screen.queryByText('K7P2QX')).toBe(seVe)
    expect(!!screen.queryByText('Código de activación')).toBe(seVe)
  })
})

// hz:7ec64f51:D9 — a quien ya transfirió no se le invita a transferir otra vez.
describe('ya transfirió y no debe pagar dos veces', () => {
  beforeEach(() => {
    acceso.permisos = ['tpv:create']
  })

  it('esperando comprobante: los datos del banco siguen a la vista', async () => {
    acceso.pedido = {}
    pintar()
    expect((await screen.findByText('CLABE')).closest('details')).toBeNull()
  })

  it('rechazado: dice que no vuelva a pagar, deja subir otro y pliega los datos del banco', async () => {
    acceso.pedido = { paymentStatus: 'REJECTED', speiRejectionReason: 'No se lee la fecha.' }
    pintar()
    expect(await screen.findByText('Si ya transferiste el total, no vuelvas a pagar: sólo sube otro comprobante.')).toBeTruthy()
    expect(screen.getByText('No se lee la fecha.')).toBeTruthy()
    expect(screen.getByText('Arrastra el comprobante aquí')).toBeTruthy()
    const plegado = screen.getByText('Ver datos para transferir').closest('details')
    expect(plegado?.open).toBe(false)
    expect(screen.getByText('CLABE').closest('details')).toBe(plegado)
  })

  it('vencido por SPEI: manda con el equipo, sin datos del banco ni zona de subida', async () => {
    acceso.pedido = { paymentStatus: 'EXPIRED' }
    pintar()
    expect(await screen.findByText('Si ya transferiste, no vuelvas a pagar: escríbenos a hola@avoqado.io con tu comprobante y el número de este pedido.')).toBeTruthy()
    expect(screen.queryByText('CLABE')).toBeNull()
    expect(screen.queryByText('Arrastra el comprobante aquí')).toBeNull()
  })

  it('vencido con tarjeta: no habla de transferencias', async () => {
    acceso.pedido = { paymentStatus: 'EXPIRED', paymentMethod: 'CARD_STRIPE', speiRecipient: null }
    pintar()
    await screen.findByText(/TO-1/)
    expect(screen.queryByText(/Si ya transferiste/)).toBeNull()
  })
})
