/**
 * hz:433063d4:D18 · El cableado del drawer con un paquete: sólo en una venta con renglón de paquete se lee el folio; su `topeSinPaqueteCents`
 * (centavos) llega a la hoja en pesos, junto con la cuenta (para releerlo tras reembolsar) y, mientras no se sabe (o si falla), `topeSinLeer`.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  sheetProps: null as any,
  folio: vi.fn(),
  pago: vi.fn(),
  reembolsos: vi.fn(),
  items: [] as any[],
  sinOrdersRead: false,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { defaultValue?: string }) => opts?.defaultValue ?? key, i18n: { language: 'es' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { name: 'Estudio' }, fullBasePath: '/venues/e' }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !(p === 'orders:read' && m.sinOrdersRead), isLoading: false }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('../IssueRefundSheet', () => ({
  IssueRefundSheet: (props: any) => {
    m.sheetProps = props
    return null
  },
}))
vi.mock('../RefundCreditNotePanel', () => ({ RefundCreditNotePanel: () => null }))
vi.mock('../CustomerSheets', () => ({ AddCustomerSheet: () => null, CustomerFormSheet: () => null }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => {
      if (url.endsWith('/orders/o1/credit-packs')) return m.folio()
      if (url.endsWith('/payments/p1')) {
        await m.pago() // una prueba lo deja pendiente o lo rechaza; sin nada, sigue
        return {
          data: {
            id: 'p1',
            amount: '1785.00',
            tipAmount: '0',
            method: 'CASH',
            source: 'POS',
            createdAt: '2026-10-09T18:00:00Z',
            order: { id: 'o1', items: m.items },
          },
        }
      }
      if (url.endsWith('/payments/p1/refunds')) {
        await m.reembolsos()
        return { data: { success: true, data: [] } }
      }
      if (url.endsWith('/payments/p1/receipts')) return { data: [] }
      throw new Error(`GET inesperado: ${url}`)
    },
    post: async () => ({ data: {} }),
    put: async () => ({ data: {} }),
  },
}))

import { PaymentDrawerContent } from '../PaymentDrawerContent'

const PAQUETE = {
  id: 'oi-pack',
  productId: null,
  productName: 'Paquete',
  quantity: 1,
  unitPrice: '1700',
  total: '1700.00',
  creditPackId: 'cp1',
}
const SHAKE = { id: 'oi-shake', productId: 'p1', productName: 'Shake', quantity: 1, unitPrice: '85', total: '85.00' }

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PaymentDrawerContent paymentId="p1" onClose={() => {}} venueTimezone="America/Mexico_City" />
    </QueryClientProvider>,
  )
  return client
}

describe('PaymentDrawerContent → IssueRefundSheet · el tope del paquete', () => {
  beforeEach(() => {
    m.sheetProps = null
    m.folio.mockReset()
    m.pago.mockReset()
    m.reembolsos.mockReset()
    m.sinOrdersRead = false
  })

  it('una venta sin paquete no pregunta por el folio y la hoja no recibe nada del tope', async () => {
    m.items = [SHAKE]
    montar()
    await waitFor(() => expect(m.sheetProps?.orderItems?.length).toBe(1))
    expect(m.folio).not.toHaveBeenCalled()
    expect(m.sheetProps.topeSinPaquete).toBeUndefined()
    expect(m.sheetProps.topeSinLeer).toBeUndefined()
  })

  it('con paquete: el tope llega en pesos (centavos ÷ 100), con la cuenta para releerlo', async () => {
    m.items = [PAQUETE, SHAKE]
    m.folio.mockResolvedValue({
      data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [], topeSinPaqueteCents: 8500 },
    })
    montar()
    await waitFor(() => expect(m.sheetProps?.topeSinPaquete).toBe(85))
    expect(m.sheetProps.orderId).toBe('o1')
    expect(m.sheetProps.topeSinLeer).toBeUndefined()
  })

  it('mientras el folio se lee, «cargando»; si falla, «fallo», y «Reintentar» lo vuelve a pedir', async () => {
    m.items = [PAQUETE, SHAKE]
    m.folio
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValue({ data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [], topeSinPaqueteCents: 0 } })
    montar()
    await waitFor(() => expect(m.sheetProps?.orderItems?.length).toBe(2))
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBe('fallo'))
    expect(m.sheetProps.topeSinPaquete).toBeUndefined()
    m.sheetProps.onReintentarTope()
    await waitFor(() => expect(m.sheetProps.topeSinPaquete).toBe(0))
    expect(m.sheetProps.topeSinLeer).toBeUndefined()
    expect(m.folio).toHaveBeenCalledTimes(2)
  })

  it('la liga a la venta (orderHref) sólo se pasa con orders:read: sin él, la hoja no recibe ninguna', async () => {
    m.items = [PAQUETE, SHAKE]
    m.folio.mockResolvedValue(FOLIO_85)
    montar()
    await waitFor(() => expect(m.sheetProps.orderHref).toBe('/venues/e/orders/o1'))
    m.sinOrdersRead = true
    m.sheetProps = null
    montar()
    await waitFor(() => expect(m.sheetProps?.orderItems?.length).toBe(2))
    expect(m.sheetProps.orderHref).toBeUndefined()
  })

  it('un 403 al leer el folio (sin orders:read) es «no hay tope conocido»: el máximo de siempre, sin error', async () => {
    m.items = [PAQUETE]
    m.folio.mockRejectedValue(Object.assign(new Error('403'), { response: { status: 403 } }))
    montar()
    await waitFor(() => expect(m.folio).toHaveBeenCalled())
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBeUndefined())
    expect(m.sheetProps.topeSinPaquete).toBeUndefined()
  })

  it('una relectura (tras un aviso) dice «cargando»; si ésa falla, «fallo»: nunca el tope viejo', async () => {
    m.items = [PAQUETE]
    m.folio.mockResolvedValueOnce({
      data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [], topeSinPaqueteCents: 8500 },
    })
    const client = montar()
    await waitFor(() => expect(m.sheetProps.topeSinPaquete).toBe(85))
    let soltar: (e: unknown) => void = () => {}
    m.folio.mockReturnValueOnce(new Promise((_r, rechazar) => (soltar = rechazar)))
    void client.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBe('cargando'))
    soltar(new Error('Network Error'))
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBe('fallo'))
  })

  // Codex r8: el máximo también usa los saldos del pago y de sus reembolsos.
  const FOLIO_85 = { data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [], topeSinPaqueteCents: 8500 } }

  it('mientras el pago o sus reembolsos se releen, «cargando»; si uno falla, «fallo», y «Reintentar» relee el que falló', async () => {
    m.items = [PAQUETE]
    m.folio.mockResolvedValue(FOLIO_85)
    const client = montar()
    await waitFor(() => expect(m.sheetProps.topeSinPaquete).toBe(85))
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBeUndefined())
    let fallar: (e: unknown) => void = () => {}
    m.reembolsos.mockReturnValueOnce(new Promise((_r, rechazar) => (fallar = rechazar)))
    void client.invalidateQueries({ queryKey: ['refunds', 'p1'] })
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBe('cargando'))
    m.reembolsos.mockRejectedValueOnce(new Error('Network Error')) // también el reintento
    fallar(new Error('Network Error'))
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBe('fallo'), { timeout: 3000 })
    m.reembolsos.mockClear()
    m.sheetProps.onReintentarTope()
    await waitFor(() => expect(m.reembolsos).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBeUndefined())
  })

  it('una venta sin paquete sigue como siempre: un pago que se relee no dice nada', async () => {
    m.items = [SHAKE]
    const client = montar()
    await waitFor(() => expect(m.sheetProps?.orderItems?.length).toBe(1))
    let soltar: (v: unknown) => void = () => {}
    m.pago.mockReturnValueOnce(new Promise(r => (soltar = r)))
    void client.invalidateQueries({ queryKey: ['payment', 'p1'] })
    await waitFor(() => expect(m.pago).toHaveBeenCalled())
    expect(m.sheetProps.topeSinLeer).toBeUndefined()
    soltar(undefined)
  })

  it('con un 403 en la relectura del folio no se pasa el tope viejo que se guardó', async () => {
    m.items = [PAQUETE]
    m.folio.mockResolvedValueOnce(FOLIO_85)
    const client = montar()
    await waitFor(() => expect(m.sheetProps.topeSinPaquete).toBe(85))
    m.folio.mockRejectedValue(Object.assign(new Error('403'), { response: { status: 403 } }))
    void client.invalidateQueries({ queryKey: ['creditPackFolio', 'v1', 'o1'] })
    await waitFor(() => expect(m.sheetProps.topeSinPaquete).toBeUndefined())
    expect(m.sheetProps.topeSinLeer).toBeUndefined()
  })

  it('el servidor sin `topeSinPaqueteCents` (sin payments:read o anterior): sin tope y sin «sin leer»', async () => {
    m.items = [PAQUETE]
    m.folio.mockResolvedValue({ data: { puede: {}, caso: null, avisos: [], devolucionesDelFolio: [], paquetes: [] } })
    montar()
    await waitFor(() => expect(m.folio).toHaveBeenCalled())
    await waitFor(() => expect(m.sheetProps.topeSinLeer).toBeUndefined())
    expect(m.sheetProps.topeSinPaquete).toBeUndefined()
  })
})
