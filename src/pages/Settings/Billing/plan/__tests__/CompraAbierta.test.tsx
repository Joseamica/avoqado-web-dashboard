// Planes libres D3b (Codex d3b r1 #4): una compra que espera su pago se ve en «Tu plan» al volver, con «Retomar el pago» (la página de
// Stripe de ESA compra); una ya pagada dice que se está activando; lo que no espera nada no pinta nada.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hybridBilling } from '@/services/hybridBilling.service'
import { CompraAbiertaDeTuPlan } from '../seguimientoDeCompra'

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
vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { current: vi.fn(), resume: vi.fn(), purchase: vi.fn() } }))
vi.mock('@/components/billing/HybridCheckout', () => ({
  safePaymentUrl: (value?: string | null) => (value?.startsWith('https://invoice.stripe.com/') ? value : null),
}))

const compra = (status: string) => ({ id: 'q1', status, quote: { lines: [{ name: 'Básico' }] } })
function pinta() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <CompraAbiertaDeTuPlan venueId="venue" />
    </QueryClientProvider>,
  )
}

describe('CompraAbiertaDeTuPlan (D3b)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sin compra abierta, o con una cotización suelta, no pinta nada', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(null)
    const vista = pinta()
    await new Promise(r => setTimeout(r, 20))
    expect(vista.container).toBeEmptyDOMElement()
    vista.unmount()
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('QUOTED') as never)
    const otra = pinta()
    await new Promise(r => setTimeout(r, 20))
    expect(otra.container).toBeEmptyDOMElement()
  })

  it('🔴 una compra esperando su pago se ve y «Retomar el pago» trae la página de ESA compra', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    pinta()
    expect(await screen.findByText('Tienes una compra de Básico esperando el pago.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retomar el pago' }))
    expect(hybridBilling.resume).toHaveBeenCalledWith('venue', 'q1')
    expect(await screen.findByRole('link', { name: 'Abrir la página de pago' })).toHaveAttribute('href', 'https://invoice.stripe.com/i/q1')
  })

  it('🔴 dos toques en el mismo instante en «Retomar el pago» mandan UNA petición', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    vi.mocked(hybridBilling.resume).mockReturnValue(new Promise(() => {}))
    pinta()
    const boton = await screen.findByRole('button', { name: 'Retomar el pago' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    await waitFor(() => expect(hybridBilling.resume).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 30))
    expect(hybridBilling.resume).toHaveBeenCalledTimes(1)
  })

  it('una ya pagada dice que se está activando, sin botón de pago', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAID') as never)
    pinta()
    expect(await screen.findByText('Tu compra de Básico ya se pagó; se está activando.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
