// Planes libres D3b (Codex d3b r1 #4): una compra que espera su pago se ve en «Tu plan» al volver, con «Retomar el pago» (la página de
// Stripe de ESA compra); una ya pagada dice que se está activando; lo que no espera nada no pinta nada.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readHybridAttempt, saveHybridAttempt } from '@/lib/hybridIntent'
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

const compra = (status: string, id = 'q1', name = 'Básico') => ({ id, status, quote: { lines: [{ name }] } })
let client: QueryClient
function pinta() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CompraAbiertaDeTuPlan venueId="venue" />
    </QueryClientProvider>,
  )
}

function pintaEnElAlta(alTerminar: () => unknown, compraDelAlta?: string) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CompraAbiertaDeTuPlan venueId="venue" alTerminar={alTerminar} compraDelAlta={compraDelAlta} />
    </QueryClientProvider>,
  )
}

describe('CompraAbiertaDeTuPlan (D3b)', () => {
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
  })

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

  it('🔴 si la compra retomada termina y aparece OTRA esperando su pago, el recuadro es de la nueva (no arrastra la anterior)', async () => {
    vi.mocked(hybridBilling.current)
      .mockResolvedValueOnce(compra('PAYMENT_PENDING') as never)
      .mockResolvedValue(compra('PAYMENT_PENDING', 'q2', 'Pro') as never)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue(compra('CANCELLED') as never)
    pinta()
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
    expect(await screen.findByText('Tienes una compra de Pro esperando el pago.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retomar el pago' })).toBeInTheDocument()
    expect(screen.queryByText(/se canceló o venció/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('un 409 al retomar vuelve a leer «Tu plan»', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    vi.mocked(hybridBilling.resume).mockRejectedValue({ response: { status: 409, data: { code: 'X', message: 'Esa compra ya cambió' } } })
    pinta()
    const releer = vi.spyOn(client, 'invalidateQueries')
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Esa compra ya cambió')
    expect(releer).toHaveBeenCalledWith({ queryKey: ['venuePlan', 'venue'] })
  })

  it('🔴 lo guardado de una compra que ya terminó (se pagó estando fuera) se borra al volver', async () => {
    saveHybridAttempt('venue', { id: 'q-vieja', clientKey: 'llave-12345' })
    vi.mocked(hybridBilling.current).mockResolvedValue(null)
    vi.mocked(hybridBilling.purchase).mockResolvedValue(compra('COMPLETED', 'q-vieja') as never)
    pinta()
    await waitFor(() => expect(readHybridAttempt('venue')).toBeNull())
    expect(hybridBilling.purchase).toHaveBeenCalledWith('venue', 'q-vieja')
  })

  it('lo guardado de la compra que sigue esperando su pago NO se borra', async () => {
    saveHybridAttempt('venue', { id: 'q1', clientKey: 'llave-12345' })
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    pinta()
    await screen.findByText('Tienes una compra de Básico esperando el pago.')
    expect(readHybridAttempt('venue')).toEqual({ id: 'q1', clientKey: 'llave-12345' })
  })

  it('Codex d3b r3 #2: retomada y ya pagada, el recuadro no sigue diciendo «esperando el pago»', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue(compra('PAID') as never)
    pinta()
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
    await waitFor(() => expect(screen.queryByText('Tienes una compra de Básico esperando el pago.')).not.toBeInTheDocument())
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('Codex d3b r4 #2: al terminar la compra retomada, mientras se relee no vuelve «esperando el pago»', async () => {
    vi.mocked(hybridBilling.current)
      .mockResolvedValueOnce(compra('PAYMENT_PENDING') as never)
      .mockReturnValue(new Promise(() => {}) as never)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue(compra('COMPLETED') as never)
    pinta()
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
    await waitFor(() => expect(hybridBilling.current).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('Tienes una compra de Básico esperando el pago.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retomar el pago' })).not.toBeInTheDocument()
  })

  it('full-testing d3b: retomada y todavía sin pagar, el recuadro sigue diciendo de qué es la compra junto a la liga', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    pinta()
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
    expect(await screen.findByRole('link', { name: 'Abrir la página de pago' })).toBeInTheDocument()
    expect(screen.getByText('Tienes una compra de Básico esperando el pago.')).toBeInTheDocument()
  })

  // Codex D2 código r1 #2: en el alta, una compra pagada en otro aparato que se está activando se vuelve a leer sola; al terminar, el alta
  // relee su progreso UNA vez y pasa a «Todo listo» sin que la dueña recargue.
  it('🔴 en el alta, la compra que se activa se vuelve a leer sola y al terminar avisa al alta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(hybridBilling.current)
        .mockResolvedValueOnce(compra('PAID') as never)
        .mockResolvedValue(compra('COMPLETED') as never)
      const alTerminar = vi.fn()
      pintaEnElAlta(alTerminar)
      expect(await screen.findByText('Tu compra de Básico ya se pagó; se está activando.')).toBeInTheDocument()
      expect(alTerminar).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(5_000)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(1))
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex D2 código r2 #3: el progreso dijo «abierta» pero ya terminó antes de la primera lectura; y si releer el progreso falla, se
  // vuelve a pedir en la siguiente vuelta (el alta desmonta este recuadro en cuanto su progreso ya no tiene la compra abierta).
  it('🔴 en el alta, una compra que ya terminó en la primera lectura avisa, y vuelve a avisar mientras el alta la siga enseñando', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(hybridBilling.current).mockResolvedValue(null as never)
      const alTerminar = vi.fn()
      pintaEnElAlta(alTerminar)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(5_000)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex D2 código r4 #5: la compra del alta terminó y otro aparato abrió otra; el recuadro relee el progreso (que dice si el alta ya
  // terminó o cuál compra espera), y con la del alta todavía abierta no lo pide.
  it('🔴 en el alta, si la compra abierta ya no es la del alta, relee el progreso', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING', 'q2') as never)
    const alTerminar = vi.fn()
    pintaEnElAlta(alTerminar, 'q1')
    await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(1))
  })

  // Codex D2 código r5 #3: un progreso que tarda más que la vuelta de 5 s no se vuelve a pedir encima (se cancelaría a sí mismo).
  it('🔴 en el alta, mientras la relectura del progreso no contesta, no se pide otra', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(hybridBilling.current).mockResolvedValue(null as never)
      let contestar!: () => void
      const alTerminar = vi.fn(() => new Promise<void>(r => (contestar = r)))
      pintaEnElAlta(alTerminar)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(5_000)
      await vi.advanceTimersByTimeAsync(5_000)
      expect(alTerminar).toHaveBeenCalledTimes(1)
      await act(async () => contestar())
      await vi.advanceTimersByTimeAsync(5_000)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  // Codex D2 código r6 #3: una relectura que nunca contesta (sin tiempo límite) no deja el recuadro sin volver a pedir.
  it('🔴 en el alta, una relectura colgada se suelta a los 30 s y se vuelve a pedir', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(hybridBilling.current).mockResolvedValue(null as never)
      const alTerminar = vi.fn(() => new Promise<void>(() => {}))
      pintaEnElAlta(alTerminar)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(25_000)
      expect(alTerminar).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(10_000)
      await waitFor(() => expect(alTerminar).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it('en el alta, con la compra del alta todavía abierta no relee el progreso', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING', 'q1') as never)
    const alTerminar = vi.fn()
    pintaEnElAlta(alTerminar, 'q1')
    expect(await screen.findByText(/Básico/)).toBeInTheDocument()
    expect(alTerminar).not.toHaveBeenCalled()
  })

  it('en «Tu plan» (sin el alta) no se vuelve a leer sola', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAID') as never)
      pinta()
      expect(await screen.findByText('Tu compra de Básico ya se pagó; se está activando.')).toBeInTheDocument()
      await vi.advanceTimersByTimeAsync(12_000)
      expect(hybridBilling.current).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
