// Planes libres D3b (T4): comprar un plan desde «Tu plan». Quién se queda, lo que se deja, la cotización, y «Pagar» que guarda la compra
// ANTES de aceptarla: un doble toque o una recarga dan la misma compra; un precio que cambió pide confirmar otra vez.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readHybridAttempt, saveHybridAttempt } from '@/lib/hybridIntent'
import { getDowngradePreview } from '@/services/features.service'
import { hybridBilling } from '@/services/hybridBilling.service'
import { planesLibres } from '@/services/planesLibres.service'
import { ComprarPlan } from '../ComprarPlan'

vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/billing.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (key: string, params: Record<string, unknown> = {}) =>
        String(lookup(key) ?? params.defaultValue ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name])),
    }),
  }
})
vi.mock('@/services/planesLibres.service', () => ({ planesLibres: { cotizar: vi.fn(), aceptar: vi.fn() } }))
vi.mock('@/services/features.service', () => ({ getDowngradePreview: vi.fn() }))
vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: { purchase: vi.fn(), current: vi.fn(), resume: vi.fn(), cancel: vi.fn() },
}))
vi.mock('@/components/billing/HybridCheckout', () => ({
  HybridTermsSummary: ({ terms }: { terms: { price: number } }) => <p>términos {terms.price}</p>,
  safePaymentUrl: (value?: string | null) => (value?.startsWith('https://invoice.stripe.com/') ? value : null),
}))
vi.mock('@/components/billing/DowngradeReconcileDialog', () => ({
  DowngradeReconcileDialog: ({
    onConfirm,
    onSkip,
    textos,
  }: {
    onConfirm: (keep: string[]) => void
    onSkip?: () => void
    textos?: { titulo: string; cuerpo: string }
  }) => (
    <div>
      <p>quién se queda</p>
      <p>{textos?.titulo}</p>
      <button onClick={() => onConfirm(['sv-owner', 'sv-1'])}>quedarse con dos</button>
      <button onClick={onSkip}>sin elegir</button>
    </div>
  ),
}))

const PLAN = { planId: 'BASICO_2', planName: 'Básico', intervalo: 'MONTHLY' as const }
const LIBRE = { required: false, cap: 3, currentActive: 2, keepMax: 3, staff: [] }
const cotizacion = (over: Partial<{ id: string; dueNow: string; credit: string; dropped: string[] }> = {}) => ({
  id: over.id ?? 'compra1',
  status: 'QUOTED',
  quoteHash: 'a'.repeat(64),
  quoteExpiresAt: '2027-01-01T00:00:00.000Z',
  paymentExpiresAt: null,
  lastIssue: null,
  quote: {
    schemaVersion: 1 as const,
    lines: [
      {
        publicationId: 'pub1',
        name: 'Básico',
        kind: 'PLAN' as const,
        planId: 'BASICO_2',
        featureCodes: [],
        terms: {
          currency: 'MXN' as const,
          interval: 'MONTHLY' as const,
          price: 578.84,
          taxIncluded: true as const,
          promotionCycles: null,
          renewal: { kind: 'SAME_PRICE' as const },
        },
      },
    ],
    total: '578.84',
    credit: over.credit ?? '0.00',
    dueNow: over.dueNow ?? '578.84',
    creditBalanceAfter: '0.00',
    existingBalance: '0.00',
    replaces: [],
    droppedFeatureCodes: over.dropped ?? [],
    featureCodes: [],
  },
})

function abrir(onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ComprarPlan venueId="venue" plan={PLAN} onClose={onClose} />
    </QueryClientProvider>,
  )
  return onClose
}

describe('ComprarPlan (D3b)', () => {
  let data: Map<string, string>
  beforeEach(() => {
    vi.clearAllMocks()
    data = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
        removeItem: (key: string) => data.delete(key),
      },
    })
    vi.mocked(getDowngradePreview).mockResolvedValue(LIBRE)
    vi.mocked(planesLibres.cotizar).mockResolvedValue(cotizacion())
    vi.mocked(planesLibres.aceptar).mockResolvedValue({ purchaseId: 'compra1', status: 'ACTIVE' })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...cotizacion(), status: 'COMPLETED' } as never)
    vi.mocked(hybridBilling.current).mockResolvedValue(null)
  })

  it('cotiza el plan que se eligió y dice cuánto se cobra hoy, antes de pagar', async () => {
    abrir()
    expect(await screen.findByText('Hoy se cobra $578.84')).toBeInTheDocument()
    expect(getDowngradePreview).toHaveBeenCalledWith('venue', { planId: 'BASICO_2', intervalo: 'MONTHLY' })
    expect(planesLibres.cotizar).toHaveBeenCalledWith('venue', { planId: 'BASICO_2', intervalo: 'MONTHLY' })
    expect(screen.getByRole('button', { name: 'Pagar $578.84' })).toBeInTheDocument()
    expect(planesLibres.aceptar).not.toHaveBeenCalled()
  })

  const STRIPE = 'Al pagar te llevamos a la página segura de Stripe.'
  const HOY = 'Se cobra a tu tarjeta ••4242.'
  const DESPUES = 'Tus siguientes cobros van a tu tarjeta ••4242.'
  const paymentCard = { last4: '4242', brand: 'visa' }

  it('con $0 por cobrar y sin tarjeta no dice que te lleva a Stripe ni nombra una tarjeta: no hay nada que pagar', async () => {
    vi.mocked(planesLibres.cotizar).mockResolvedValue({ ...cotizacion({ dueNow: '0.00' }), aviso: 'Lo que ya pagaste lo cubre.' })
    abrir()
    expect(await screen.findByText('Hoy se cobra $0.00')).toBeInTheDocument()
    expect(screen.getByText('Lo que ya pagaste lo cubre.')).toBeInTheDocument()
    expect(screen.queryByText(STRIPE)).not.toBeInTheDocument()
    expect(screen.queryByText(/tarjeta/)).not.toBeInTheDocument()
  })

  // El saldo a favor que hoy lo cubre todo se acaba: la DUEÑA ve antes de confirmar a qué tarjeta se le cobrará después.
  it('con $0 por cobrar y tarjeta dice a cuál van los siguientes cobros, no que hoy se le cobra', async () => {
    vi.mocked(planesLibres.cotizar).mockResolvedValue({ ...cotizacion({ dueNow: '0.00' }), paymentCard })
    abrir()
    expect(await screen.findByText('Hoy se cobra $0.00')).toBeInTheDocument()
    expect(screen.getByText(DESPUES)).toBeInTheDocument()
    expect(screen.queryByText(HOY)).not.toBeInTheDocument()
  })

  it('con algo por cobrar y tarjeta dice que se cobra a ésa', async () => {
    vi.mocked(planesLibres.cotizar).mockResolvedValue({ ...cotizacion(), paymentCard })
    abrir()
    expect(await screen.findByText('Hoy se cobra $578.84')).toBeInTheDocument()
    expect(screen.getByText(HOY)).toBeInTheDocument()
    expect(screen.queryByText(DESPUES)).not.toBeInTheDocument()
  })

  it('con algo por cobrar y sin tarjeta sí lo dice', async () => {
    abrir()
    expect(await screen.findByText('Hoy se cobra $578.84')).toBeInTheDocument()
    expect(screen.getByText(STRIPE)).toBeInTheDocument()
  })

  it('🔴 «Pagar» guarda la compra ANTES de aceptarla, y dos toques son una sola compra', async () => {
    let guardadaAlAceptar: unknown = 'sin leer'
    let soltar!: (v: { purchaseId: string; status: string }) => void
    vi.mocked(planesLibres.aceptar).mockImplementation(() => {
      guardadaAlAceptar = readHybridAttempt('venue')
      return new Promise(resolve => (soltar = resolve))
    })
    abrir()
    const pagar = await screen.findByRole('button', { name: 'Pagar $578.84' })
    await userEvent.click(pagar)
    await userEvent.click(pagar)
    expect(planesLibres.aceptar).toHaveBeenCalledTimes(1)
    const [, id, cuerpo] = vi.mocked(planesLibres.aceptar).mock.calls[0]
    expect(id).toBe('compra1')
    expect(guardadaAlAceptar).toEqual({ id: 'compra1', clientKey: cuerpo.clientKey })
    expect(cuerpo.quoteHash).toBe('a'.repeat(64))
    await act(async () => soltar({ purchaseId: 'compra1', status: 'ACTIVE' }))
    expect(await screen.findByText('Listo: ya tienes Básico.')).toBeInTheDocument()
  })

  it('🔴 tras recargar, la misma compra se acepta con la MISMA llave', async () => {
    saveHybridAttempt('venue', { id: 'compra1', clientKey: 'llave-de-antes-1234' })
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pagar $578.84' }))
    expect(planesLibres.aceptar).toHaveBeenCalledWith('venue', 'compra1', { quoteHash: 'a'.repeat(64), clientKey: 'llave-de-antes-1234' })
  })

  it('con menos usuarios en el plan nuevo, primero elige quién se queda y eso viaja en la cotización', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue({ ...LIBRE, required: true, cap: 2, currentActive: 4, keepMax: 2 })
    abrir()
    // Codex d3b r4 #3 (de paso): la ventana dice el plan que se compra, no «Gratis».
    expect(await screen.findByText('El plan Básico permite 2 usuarios')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'quedarse con dos' }))
    await screen.findByText('Hoy se cobra $578.84')
    expect(planesLibres.cotizar).toHaveBeenCalledWith('venue', {
      planId: 'BASICO_2',
      intervalo: 'MONTHLY',
      keepStaffVenueIds: ['sv-owner', 'sv-1'],
    })
  })

  it('lo que el plan nuevo no trae se dice («Dejarás: …») y se cotiza otra vez dejándolo', async () => {
    vi.mocked(planesLibres.cotizar)
      .mockRejectedValueOnce({
        response: { status: 400, data: { code: 'HYBRID_PARTIAL_ABSORPTION', message: 'x', details: { featureCodes: ['RESERVATIONS'] } } },
      })
      .mockResolvedValueOnce(cotizacion({ dropped: ['RESERVATIONS'] }))
    abrir()
    expect(await screen.findByText('Dejarás: Reservas y citas')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Seguir' }))
    await screen.findByText('Hoy se cobra $578.84')
    expect(planesLibres.cotizar).toHaveBeenLastCalledWith('venue', {
      planId: 'BASICO_2',
      intervalo: 'MONTHLY',
      dropFeatureCodes: ['RESERVATIONS'],
    })
  })

  it('🔴 si el precio cambió al aceptar, cotiza otra vez y pide confirmar el importe nuevo (no paga solo)', async () => {
    vi.mocked(planesLibres.aceptar).mockRejectedValueOnce({ response: { status: 409, data: { code: 'HYBRID_QUOTE_STALE', message: 'x' } } })
    vi.mocked(planesLibres.cotizar)
      .mockResolvedValueOnce(cotizacion())
      .mockResolvedValueOnce(cotizacion({ id: 'compra2', dueNow: '600.00' }))
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pagar $578.84' }))
    expect(await screen.findByRole('button', { name: 'Pagar $600.00' })).toBeInTheDocument()
    expect(screen.getByText(/El precio cambió mientras lo revisabas/)).toBeInTheDocument()
    expect(planesLibres.aceptar).toHaveBeenCalledTimes(1)
  })

  it('🔴 cerrar mientras carga y abrir otro plan: la cotización vieja que llega tarde no se pinta bajo el plan nuevo', async () => {
    let soltarBasico!: (v: unknown) => void
    vi.mocked(planesLibres.cotizar)
      .mockReturnValueOnce(new Promise(r => (soltarBasico = r)) as never)
      .mockResolvedValueOnce(cotizacion({ id: 'compra-pro', dueNow: '999.00' }) as never)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const pinta = (plan: typeof PLAN | null) => (
      <QueryClientProvider client={client}>
        <ComprarPlan venueId="venue" plan={plan} onClose={vi.fn()} />
      </QueryClientProvider>
    )
    const vista = render(pinta(PLAN))
    await waitFor(() => expect(planesLibres.cotizar).toHaveBeenCalledTimes(1))
    vista.rerender(pinta(null))
    vista.rerender(pinta({ planId: 'PRO', planName: 'Pro', intervalo: 'MONTHLY' }))
    expect(await screen.findByText('Hoy se cobra $999.00')).toBeInTheDocument()
    await act(async () => soltarBasico(cotizacion({ id: 'compra-basico', dueNow: '578.84' })))
    expect(screen.getByText('Hoy se cobra $999.00')).toBeInTheDocument()
    expect(screen.queryByText('Hoy se cobra $578.84')).not.toBeInTheDocument()
  })

  it('un 409 de la cotización dice su texto', async () => {
    vi.mocked(planesLibres.cotizar).mockRejectedValue({
      response: { status: 409, data: { code: 'PLAN_PAGADO_VIGENTE', message: 'Ya tienes pagado Pro hasta el 15 de enero' } },
    })
    const releer = vi.spyOn(QueryClient.prototype, 'invalidateQueries')
    abrir()
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya tienes pagado Pro hasta el 15 de enero')
    expect(screen.queryByRole('button', { name: /Pagar/ })).not.toBeInTheDocument()
    // Algo cambió mientras tanto: «Tu plan» se vuelve a leer.
    expect(releer).toHaveBeenCalledWith({ queryKey: ['venuePlan', 'venue'] })
    releer.mockRestore()
  })

  it('sin tarjeta guardada: la página de pago de Stripe, sólo si es de Stripe', async () => {
    vi.mocked(planesLibres.aceptar).mockResolvedValue({
      purchaseId: 'compra1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/abc',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...cotizacion(), status: 'PAYMENT_PENDING' } as never)
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pagar $578.84' }))
    const enlace = await screen.findByRole('link', { name: 'Abrir la página de pago' })
    expect(enlace).toHaveAttribute('href', 'https://invoice.stripe.com/i/abc')
    expect(readHybridAttempt('venue')?.id).toBe('compra1')
  })

  it('🔴 si el navegador no deja guardar la compra, no se acepta', async () => {
    abrir()
    const pagar = await screen.findByRole('button', { name: 'Pagar $578.84' })
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: () => {
          throw new Error('QuotaExceededError')
        },
        removeItem: () => {},
      },
    })
    await userEvent.click(pagar)
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu navegador no nos dejó guardar el pago en curso')
    expect(planesLibres.aceptar).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pagar $578.84' })).toBeEnabled())
  })

  describe('🔴 con una compra que ya espera su pago (la dueña cerró la página de Stripe y volvió)', () => {
    const ABIERTA = {
      ...cotizacion({ id: 'compra-vieja' }),
      status: 'PAYMENT_PENDING',
      quote: { ...cotizacion().quote, lines: [{ ...cotizacion().quote.lines[0], name: 'Pro' }] },
    }

    it('no cotiza otra: enseña la que espera y «Retomar el pago» abre su página', async () => {
      vi.mocked(hybridBilling.current).mockResolvedValue(ABIERTA as never)
      vi.mocked(hybridBilling.resume).mockResolvedValue({
        purchaseId: 'compra-vieja',
        status: 'PAYMENT_PENDING',
        paymentUrl: 'https://invoice.stripe.com/i/vieja',
      })
      vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...ABIERTA } as never)
      abrir()
      expect(await screen.findByText('Ya tienes una compra esperando el pago')).toBeInTheDocument()
      expect(screen.getByText(/Pro/)).toBeInTheDocument()
      expect(planesLibres.cotizar).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('button', { name: 'Retomar el pago' }))
      expect(hybridBilling.resume).toHaveBeenCalledWith('venue', 'compra-vieja')
      expect(await screen.findByRole('link', { name: 'Abrir la página de pago' })).toHaveAttribute(
        'href',
        'https://invoice.stripe.com/i/vieja',
      )
      expect(planesLibres.cotizar).not.toHaveBeenCalled()
    })

    it('«Cancelarla» la cancela y entonces cotiza el plan que se eligió', async () => {
      vi.mocked(hybridBilling.current)
        .mockResolvedValueOnce(ABIERTA as never)
        .mockResolvedValue(null)
      vi.mocked(hybridBilling.cancel).mockResolvedValue({ purchaseId: 'compra-vieja', status: 'CANCELLED' })
      abrir()
      await userEvent.click(await screen.findByRole('button', { name: 'Cancelarla' }))
      expect(hybridBilling.cancel).toHaveBeenCalledWith('venue', 'compra-vieja')
      expect(await screen.findByText('Hoy se cobra $578.84')).toBeInTheDocument()
      expect(planesLibres.cotizar).toHaveBeenCalledTimes(1)
    })

    it('🔴 la retomada se nombra por SU plan: «Listo: ya tienes Pro», aunque se haya tocado «Elegir» en Básico', async () => {
      vi.mocked(hybridBilling.current).mockResolvedValue(ABIERTA as never)
      vi.mocked(hybridBilling.resume).mockResolvedValue({ purchaseId: 'compra-vieja', status: 'ACTIVE' })
      abrir()
      await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
      expect(await screen.findByText('Listo: ya tienes Pro.')).toBeInTheDocument()
      expect(screen.queryByText(/Básico/)).not.toBeInTheDocument()
    })

    it('🔴 dos toques en el mismo instante en «Retomar el pago» o «Cancelarla» mandan UNA petición', async () => {
      vi.mocked(hybridBilling.current).mockResolvedValue(ABIERTA as never)
      vi.mocked(hybridBilling.resume).mockReturnValue(new Promise(() => {}))
      abrir()
      const retomar = await screen.findByRole('button', { name: 'Retomar el pago' })
      const cancelar = screen.getByRole('button', { name: 'Cancelarla' })
      fireEvent.click(retomar)
      fireEvent.click(retomar)
      fireEvent.click(cancelar)
      await waitFor(() => expect(hybridBilling.resume).toHaveBeenCalled())
      await new Promise(r => setTimeout(r, 30))
      expect(hybridBilling.resume).toHaveBeenCalledTimes(1)
      expect(hybridBilling.cancel).not.toHaveBeenCalled()
    })

    it('🔴 una compra ya pagada que se está activando no ofrece «Cancelarla» ni «Retomar», y no cotiza otra', async () => {
      vi.mocked(hybridBilling.current).mockResolvedValue({ ...ABIERTA, status: 'PAID' } as never)
      abrir()
      expect(await screen.findByText('Tu compra de Pro ya se pagó; se está activando.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Cancelarla' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Retomar el pago' })).not.toBeInTheDocument()
      expect(planesLibres.cotizar).not.toHaveBeenCalled()
    })

    it('si no se pudo leer la compra abierta: lo dice con «Reintentar» y no cotiza a ciegas', async () => {
      vi.mocked(hybridBilling.current).mockRejectedValueOnce({ message: 'Network Error' }).mockResolvedValue(null)
      abrir()
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(planesLibres.cotizar).not.toHaveBeenCalled()
      await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(await screen.findByText('Hoy se cobra $578.84')).toBeInTheDocument()
    })

    it('mientras no se sabe si hay una abierta, no cotiza', async () => {
      vi.mocked(hybridBilling.current).mockReturnValue(new Promise(() => {}))
      abrir()
      await act(async () => {
        await new Promise(r => setTimeout(r, 50))
      })
      expect(planesLibres.cotizar).not.toHaveBeenCalled()
    })
  })

  // Planes libres D2-5 (el alta): la misma ventana compra el plan nuevo de la liga y avisa cuando quedó pagado, para cerrar el alta.
  describe('en el alta (D2-5)', () => {
    function abrirEnElAlta(props: { ligaToken?: string; onPagada?: (id: string) => Promise<boolean | void> }) {
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
          <ComprarPlan venueId="venue" plan={PLAN} onClose={vi.fn()} {...props} />
        </QueryClientProvider>,
      )
    }

    it('🔴 r1 #3: con la liga, la consulta de quién se queda y la cotización la llevan', async () => {
      abrirEnElAlta({ ligaToken: 'tok_liga_123' })
      expect(await screen.findByText('Hoy se cobra $578.84')).toBeInTheDocument()
      expect(getDowngradePreview).toHaveBeenCalledWith('venue', { planId: 'BASICO_2', intervalo: 'MONTHLY', liga: 'tok_liga_123' })
      expect(planesLibres.cotizar).toHaveBeenCalledWith('venue', { planId: 'BASICO_2', intervalo: 'MONTHLY', ligaToken: 'tok_liga_123' })
    })

    it('en el alta, la ventana dice «Contratar», no «Cambiar a» (todavía no tiene plan; full-testing D2, 21-dic)', async () => {
      abrirEnElAlta({ onPagada: vi.fn(async () => true) })
      expect(await screen.findByRole('heading', { name: `Contratar ${PLAN.planName}` })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: /^Cambiar a/ })).not.toBeInTheDocument()
    })

    it('🔴 r1 #2: cuando quedó pagada llama onPagada UNA vez', async () => {
      const onPagada = vi.fn(async () => true)
      abrirEnElAlta({ onPagada })
      await userEvent.click(await screen.findByRole('button', { name: 'Pagar $578.84' }))
      await waitFor(() => expect(onPagada).toHaveBeenCalledWith('compra1'))
      await act(() => new Promise(r => setTimeout(r, 30)))
      expect(onPagada).toHaveBeenCalledTimes(1)
    })

    it('🔴 r1 #2: si el cierre del alta falla, lo dice con «Reintentar», que lo vuelve a pedir', async () => {
      const onPagada = vi.fn<(id: string) => Promise<boolean | void>>().mockRejectedValueOnce(new Error('red')).mockResolvedValueOnce(true)
      abrirEnElAlta({ onPagada })
      await userEvent.click(await screen.findByRole('button', { name: 'Pagar $578.84' }))
      expect(await screen.findByText('Tu pago quedó, pero no pudimos terminar tu registro. Vuelve a intentarlo.')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      await waitFor(() => expect(onPagada).toHaveBeenCalledTimes(2))
      await waitFor(() =>
        expect(screen.queryByText('Tu pago quedó, pero no pudimos terminar tu registro. Vuelve a intentarlo.')).not.toBeInTheDocument(),
      )
    })

    it('si el cierre contesta que no, también ofrece «Reintentar»', async () => {
      abrirEnElAlta({ onPagada: vi.fn(async () => false) })
      await userEvent.click(await screen.findByRole('button', { name: 'Pagar $578.84' }))
      expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    })
  })
})
