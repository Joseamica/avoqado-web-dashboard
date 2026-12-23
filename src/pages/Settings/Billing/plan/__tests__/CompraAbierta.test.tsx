// Planes libres D3b (Codex d3b r1 #4): una compra que espera su pago se ve en «Tu plan» al volver, con «Retomar el pago» (la página de
// Stripe de ESA compra); una ya pagada dice que se está activando; lo que no espera nada no pinta nada.
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readHybridAttempt, saveHybridAttempt } from '@/lib/hybridIntent'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hybridBilling } from '@/services/hybridBilling.service'
import { CompraAbiertaDeTuPlan } from '../seguimientoDeCompra'
import { REFRESH } from '../usePlanOperations'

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

function pintaEnElAlta(alTerminar: () => void, compraDelAlta?: string) {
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

  // B4 (ensayo, H3): al entregarse la compra sólo se quitaba el recuadro y la página seguía en «Tu plan: Gratis» hasta recargar.
  const releidas = (espia: { mock: { calls: unknown[][] } }) =>
    espia.mock.calls.map(([filtro]) => (filtro as { queryKey: string[] }).queryKey.join('/'))
  const vuelveALaPestana = () => window.dispatchEvent(new Event('visibilitychange'))

  it('🔴 H3: cuando la compra deja de estar abierta, relee «Tu plan» una sola vez', async () => {
    vi.mocked(hybridBilling.current)
      .mockResolvedValueOnce(compra('PAYMENT_PENDING') as never)
      .mockResolvedValueOnce(compra('PAID') as never)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue(compra('PAYMENT_PENDING', 'q2', 'Pro') as never)
    pinta()
    await screen.findByText('Tienes una compra de Básico esperando el pago.')
    const espia = vi.spyOn(client, 'invalidateQueries')
    vuelveALaPestana()
    await screen.findByText('Tu compra de Básico ya se pagó; se está activando.')
    expect(espia).not.toHaveBeenCalled()
    vuelveALaPestana()
    await waitFor(() => expect(screen.queryByText(/Básico/)).not.toBeInTheDocument())
    expect(releidas(espia)).toEqual(REFRESH.map(key => `${key}/venue`))
    vuelveALaPestana()
    await waitFor(() => expect(hybridBilling.current).toHaveBeenCalledTimes(4))
    // Ni cuando después aparece una compra nueva: nada terminó.
    vuelveALaPestana()
    await screen.findByText('Tienes una compra de Pro esperando el pago.')
    expect(espia).toHaveBeenCalledTimes(REFRESH.length)
  })

  it('🔴 H3: si pasa a ser otra, también lo relee; una vez por compra', async () => {
    vi.mocked(hybridBilling.current)
      .mockResolvedValueOnce(compra('PAYMENT_PENDING') as never)
      .mockResolvedValueOnce(compra('PAYMENT_PENDING', 'q2', 'Pro') as never)
      .mockResolvedValue(null)
    pinta()
    await screen.findByText('Tienes una compra de Básico esperando el pago.')
    const espia = vi.spyOn(client, 'invalidateQueries')
    vuelveALaPestana()
    await screen.findByText('Tienes una compra de Pro esperando el pago.')
    expect(espia).toHaveBeenCalledTimes(REFRESH.length)
    vuelveALaPestana()
    await waitFor(() => expect(screen.queryByText(/Pro/)).not.toBeInTheDocument())
    expect(espia).toHaveBeenCalledTimes(2 * REFRESH.length)
  })

  it('H3: sin ninguna compra abierta al entrar, no relee nada', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(null)
    pinta()
    const espia = vi.spyOn(client, 'invalidateQueries')
    await waitFor(() => expect(client.isFetching()).toBe(0))
    vuelveALaPestana()
    await waitFor(() => expect(hybridBilling.current).toHaveBeenCalledTimes(2))
    expect(espia).not.toHaveBeenCalled()
  })

  // B10: el SERVIDOR deja la compra como estaba y su motivo en `lastIssue`; decía «esperando el pago» con «Retomar el pago».
  const EN_REVISION = ['HYBRID_DELIVERY_UNVERIFIED', 'HYBRID_PAYMENT_REVERSED', 'HYBRID_TRANSFER_REVERSED']
  const LA_REVISAMOS = 'Tu compra de Básico tuvo un problema y la estamos revisando. No la pagues otra vez.'
  it.each(EN_REVISION)(
    '🔴 B10: una pagada que no se pudo entregar (%s) ⇒ la revisamos, con WhatsApp y sin «Retomar el pago»',
    async lastIssue => {
      vi.mocked(hybridBilling.current).mockResolvedValue({ ...compra('PAYMENT_PENDING'), lastIssue } as never)
      pinta()
      expect(await screen.findByText(LA_REVISAMOS)).toBeInTheDocument()
      const hablar = screen.getByRole('link', { name: 'Habla con nosotros' }).getAttribute('href')!
      expect(hablar).toContain('https://wa.me/')
      expect(decodeURIComponent(hablar)).toContain('sobre mi plan Básico de Avoqado')
      expect(screen.queryByText(/esperando el pago/)).not.toBeInTheDocument()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    },
  )

  it('🔴 B10: también si ya la había retomado y lo supo el seguimiento: se quita la liga de pago', async () => {
    vi.mocked(hybridBilling.current).mockResolvedValue(compra('PAYMENT_PENDING') as never)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...compra('PAYMENT_PENDING'), lastIssue: EN_REVISION[0] } as never)
    pinta()
    await userEvent.click(await screen.findByRole('button', { name: 'Retomar el pago' }))
    expect(await screen.findByText(LA_REVISAMOS)).toBeInTheDocument()
    expect(screen.queryByText(/esperando el pago/)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Abrir la página de pago' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Habla con nosotros' })).toBeInTheDocument()
  })

  it.each(['HYBRID_PROVIDER_UNKNOWN', null])('B10: con un tropiezo pasajero (%s) sigue esperando su pago, como hoy', async lastIssue => {
    vi.mocked(hybridBilling.current).mockResolvedValue({ ...compra('PAYMENT_PENDING'), lastIssue } as never)
    pinta()
    expect(await screen.findByText('Tienes una compra de Básico esperando el pago.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retomar el pago' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('H3: en el alta nada cambia: al terminar avisa al alta y no relee «Tu plan»', async () => {
    vi.mocked(hybridBilling.current)
      .mockResolvedValueOnce(compra('PAID') as never)
      .mockResolvedValue(null)
    const alTerminar = vi.fn()
    pintaEnElAlta(alTerminar)
    await screen.findByText('Tu compra de Básico ya se pagó; se está activando.')
    const espia = vi.spyOn(client, 'invalidateQueries')
    vuelveALaPestana()
    await waitFor(() => expect(alTerminar).toHaveBeenCalled())
    expect(espia).not.toHaveBeenCalled()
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
