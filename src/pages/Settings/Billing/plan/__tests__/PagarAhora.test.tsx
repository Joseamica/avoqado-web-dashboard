// Planes libres D3b (T5): «Pagar ahora». La llave se guarda ANTES de la red y se reusa; la factura sólo se abre si es de Stripe; la
// compra se acepta con la misma llave; lo que el SERVIDOR ya cerró borra la llave.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readHybridAttempt, readPagoAhora, savePagoAhora } from '@/lib/hybridIntent'
import { hybridBilling } from '@/services/hybridBilling.service'
import { planesLibres } from '@/services/planesLibres.service'
import { PagarAhora } from '../PagarAhora'

vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/billing.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (key: string, params: Record<string, unknown> = {}) =>
        String(lookup(key) ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name])),
    }),
  }
})
vi.mock('@/services/planesLibres.service', () => ({ planesLibres: { pagarAhora: vi.fn(), aceptar: vi.fn() } }))
vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { purchase: vi.fn() } }))
vi.mock('@/components/billing/HybridCheckout', () => ({
  safePaymentUrl: (value?: string | null) => (value?.startsWith('https://invoice.stripe.com/') ? value : null),
}))

const DEUDA = { planName: 'Básico' }

function abrir() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <PagarAhora venueId="venue" deuda={DEUDA} onClose={vi.fn()} />
    </QueryClientProvider>,
  )
}

describe('PagarAhora (D3b)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const data = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
        removeItem: (key: string) => data.delete(key),
      },
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ id: 'q1', status: 'COMPLETED' } as never)
  })

  it('dice cuánto y de qué plan; la factura de Stripe se abre en su página y la llave se borra', async () => {
    let guardadaAlPedir: unknown
    vi.mocked(planesLibres.pagarAhora).mockImplementation(async () => {
      guardadaAlPedir = readPagoAhora('venue')
      return { tipo: 'FACTURA', url: 'https://invoice.stripe.com/i/abc' }
    })
    abrir()
    // Codex d3b r2 #3: ningún importe antes del toque (el exacto lo enseña Stripe antes de pagar).
    expect(
      screen.getByText('Pagarás lo que quedó pendiente de Básico. Stripe te enseña el importe exacto antes de pagar.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    const pagar = await screen.findByRole('link', { name: 'Abrir la página de pago' })
    expect(pagar).toHaveAttribute('href', 'https://invoice.stripe.com/i/abc')
    // El botón que importa es el del pago: «Cerrar» no compite con él.
    expect(pagar).toHaveClass('bg-primary')
    expect(screen.getByRole('button', { name: 'Cerrar' })).not.toHaveClass('bg-primary')
    // Codex d3b r2 #5: la factura no se sigue sola; no promete lo que no hace.
    expect(screen.queryByText('Cuando pagues, esta pantalla se actualiza sola.')).not.toBeInTheDocument()
    expect(screen.getByText('Cuando la pagues, cierra esta ventana: «Tu plan» se vuelve a leer.')).toBeInTheDocument()
    expect(guardadaAlPedir).toEqual({ clientKey: expect.stringMatching(/^[A-Za-z0-9_-]{8,120}$/) })
    expect(readPagoAhora('venue')).toBeNull()
  })

  it('🔴 una liga que no es de Stripe no se abre', async () => {
    vi.mocked(planesLibres.pagarAhora).mockResolvedValue({ tipo: 'FACTURA', url: 'https://otro.sitio/pagar' })
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos completar la operación')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('🔴 COMPRA: se acepta con la MISMA llave, guardada antes; dos toques son un solo cobro', async () => {
    let soltar!: (v: { tipo: 'COMPRA'; quoteId: string; quoteHash: string }) => void
    vi.mocked(planesLibres.pagarAhora).mockImplementation(() => new Promise(resolve => (soltar = resolve)))
    vi.mocked(planesLibres.aceptar).mockResolvedValue({ purchaseId: 'q1', status: 'ACTIVE' })
    abrir()
    const boton = screen.getByRole('button', { name: 'Pagar ahora' })
    await userEvent.click(boton)
    await userEvent.click(boton)
    expect(planesLibres.pagarAhora).toHaveBeenCalledTimes(1)
    const llave = vi.mocked(planesLibres.pagarAhora).mock.calls[0][1]
    soltar({ tipo: 'COMPRA', quoteId: 'q1', quoteHash: 'b'.repeat(64) })
    await waitFor(() => expect(planesLibres.aceptar).toHaveBeenCalledWith('venue', 'q1', { quoteHash: 'b'.repeat(64), clientKey: llave }))
    expect(await screen.findByText('Listo: ya tienes Básico.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cerrar' })).toHaveClass('bg-primary')
    expect(readHybridAttempt('venue')).toBeNull()
    expect(readPagoAhora('venue')).toBeNull()
  })

  it('🔴 tras recargar, el botón retoma con la llave guardada', async () => {
    savePagoAhora('venue', { clientKey: 'llave-de-antes-1234', purchaseId: 'q1' })
    vi.mocked(planesLibres.pagarAhora).mockResolvedValue({ tipo: 'COMPRA', quoteId: 'q1', quoteHash: 'b'.repeat(64) })
    vi.mocked(planesLibres.aceptar).mockResolvedValue({ purchaseId: 'q1', status: 'ACTIVE' })
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    await waitFor(() => expect(planesLibres.pagarAhora).toHaveBeenCalledWith('venue', 'llave-de-antes-1234'))
    expect(planesLibres.aceptar).toHaveBeenCalledWith('venue', 'q1', { quoteHash: 'b'.repeat(64), clientKey: 'llave-de-antes-1234' })
  })

  it('lo que el SERVIDOR ya cerró se dice y borra la llave; un cobro en curso no', async () => {
    savePagoAhora('venue', { clientKey: 'llave-de-antes-1234' })
    vi.mocked(planesLibres.pagarAhora).mockRejectedValueOnce({
      response: { status: 409, data: { code: 'COBRO_EN_CURSO', message: 'Ya estamos cobrando tu tarjeta' } },
    })
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya estamos cobrando tu tarjeta')
    expect(readPagoAhora('venue')).toEqual({ clientKey: 'llave-de-antes-1234' })
    vi.mocked(planesLibres.pagarAhora).mockRejectedValueOnce({
      response: { status: 409, data: { code: 'SIN_COBRO_PENDIENTE', message: 'Ya no hay nada pendiente' } },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ya no hay nada pendiente'))
    expect(readPagoAhora('venue')).toBeNull()
  })

  it('🔴 una compra que se canceló o venció no dice «Falta pagar» ni deja el enlace', async () => {
    vi.mocked(planesLibres.pagarAhora).mockResolvedValue({ tipo: 'COMPRA', quoteId: 'q1', quoteHash: 'b'.repeat(64) })
    vi.mocked(planesLibres.aceptar).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ id: 'q1', status: 'EXPIRED' } as never)
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    expect(
      await screen.findByText('Esta compra se canceló o venció. Puedes empezar otra; si ya la habías pagado, escríbenos antes.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('🔴 COMPRA que se paga en la página de Stripe: «Cerrar» tampoco compite con esa liga', async () => {
    vi.mocked(planesLibres.pagarAhora).mockResolvedValue({ tipo: 'COMPRA', quoteId: 'q1', quoteHash: 'b'.repeat(64) })
    vi.mocked(planesLibres.aceptar).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ id: 'q1', status: 'PAYMENT_PENDING' } as never)
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    expect(await screen.findByRole('link', { name: 'Abrir la página de pago' })).toHaveClass('bg-primary')
    expect(screen.getByRole('button', { name: 'Cerrar' })).not.toHaveClass('bg-primary')
  })

  it('🔴 la pagó y no se pudo entregar: la estamos revisando, y la única liga es la de WhatsApp', async () => {
    vi.mocked(planesLibres.pagarAhora).mockResolvedValue({ tipo: 'COMPRA', quoteId: 'q1', quoteHash: 'b'.repeat(64) })
    vi.mocked(planesLibres.aceptar).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({
      id: 'q1',
      status: 'PAYMENT_PENDING',
      lastIssue: 'HYBRID_DELIVERY_UNVERIFIED',
    } as never)
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    expect(
      await screen.findByText('Tu compra de Básico tuvo un problema y la estamos revisando. No la pagues otra vez.'),
    ).toBeInTheDocument()
    const hablar = screen.getByRole('link').getAttribute('href')!
    expect(hablar).toContain('https://wa.me/')
    expect(decodeURIComponent(hablar)).toContain('sobre mi plan Básico de Avoqado')
  })

  it('un 409 vuelve a leer «Tu plan»', async () => {
    const releer = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    vi.mocked(planesLibres.pagarAhora).mockRejectedValue({
      response: { status: 409, data: { code: 'COBRO_EN_CURSO', message: 'Ya estamos cobrando tu tarjeta' } },
    })
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Pagar ahora' }))
    await screen.findByRole('alert')
    expect(releer).toHaveBeenCalledWith({ queryKey: ['venuePlan', 'venue'] })
    releer.mockRestore()
  })
})
