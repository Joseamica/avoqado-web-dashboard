// Planes libres D3b (T2): la tarjeta del plan. Antes de pedirla dice cuánto y cuándo; el SetupIntent se guarda ANTES de Stripe; un
// toque es una sola tarjeta; una recarga a media tarjeta le pregunta al SERVIDOR; Stripe que no carga deja un error legible.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readTarjetaPendiente, saveTarjetaPendiente } from '@/lib/hybridIntent'
import { planesLibres } from '@/services/planesLibres.service'
import { TarjetaDelPlan, TarjetaEnDuda, useTarjetaPendiente } from '../TarjetaDelPlan'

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
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (value: string) => value.slice(0, 10) }) }))
const stripe = vi.hoisted(() => ({ confirmCardSetup: vi.fn(), carga: { falla: false } }))
vi.mock('@stripe/stripe-js', () => ({
  loadStripe: vi.fn(() => (stripe.carga.falla ? Promise.reject(new Error('sin red')) : Promise.resolve(stripe))),
}))
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  CardElement: ({ onChange }: { onChange: (e: { complete: boolean }) => void }) => (
    <button type="button" onClick={() => onChange({ complete: true })}>
      tarjeta completa
    </button>
  ),
  useStripe: () => stripe,
  useElements: () => ({ getElement: () => ({}) }),
}))
vi.mock('@/services/planesLibres.service', async () => {
  const real = await vi.importActual<typeof import('@/services/planesLibres.service')>('@/services/planesLibres.service')
  return { ...real, planesLibres: { prepararTarjeta: vi.fn(), confirmarTarjeta: vi.fn() } }
})

const PREPARADA = { clientSecret: 'seti_123_secret_abc', importeCents: 57884, revisionDeTarjeta: 4, seCobraEl: '2027-01-15T06:00:00.000Z' }
const PLAN = { planId: 'BASICO_2', planName: 'Básico', intervalo: 'MONTHLY' as const }

function renderTarjeta(onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <TarjetaDelPlan venueId="venue" plan={PLAN} onClose={onClose} />
    </QueryClientProvider>,
  )
  return onClose
}

describe('TarjetaDelPlan (D3b)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stripe.carga.falla = false
    const data = new Map<string, string>()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
        removeItem: (key: string) => data.delete(key),
      },
    })
    vi.mocked(planesLibres.prepararTarjeta).mockResolvedValue(PREPARADA)
    vi.mocked(planesLibres.confirmarTarjeta).mockResolvedValue({ aplicada: true })
    stripe.confirmCardSetup.mockResolvedValue({ setupIntent: { status: 'succeeded' } })
  })

  it('antes de pedir la tarjeta dice cuánto, cuándo y cada cuánto; prepara una sola vez', async () => {
    renderTarjeta()
    expect(await screen.findByText('Se cobrará $578.84 el 2027-01-15 por Básico cada mes.')).toBeInTheDocument()
    expect(planesLibres.prepararTarjeta).toHaveBeenCalledTimes(1)
    expect(planesLibres.prepararTarjeta).toHaveBeenCalledWith('venue', { planId: 'BASICO_2', intervalo: 'MONTHLY' })
  })

  it('🔴 guarda el SetupIntent ANTES de Stripe, y dos toques hacen una sola tarjeta', async () => {
    let pendienteAlConfirmar: unknown = 'sin leer'
    let soltar!: (value: unknown) => void
    stripe.confirmCardSetup.mockImplementation(() => {
      pendienteAlConfirmar = readTarjetaPendiente('venue')
      return new Promise(resolve => (soltar = resolve))
    })
    const onClose = renderTarjeta()
    await userEvent.click(await screen.findByRole('button', { name: 'tarjeta completa' }))
    const guardar = screen.getByRole('button', { name: 'Guardar tarjeta' })
    await userEvent.click(guardar)
    await userEvent.click(screen.getByRole('button', { name: /Guardando/ }))
    expect(stripe.confirmCardSetup).toHaveBeenCalledTimes(1)
    expect(pendienteAlConfirmar).toEqual({ setupIntentId: 'seti_123' })
    await act(async () => soltar({ setupIntent: { status: 'succeeded' } }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(planesLibres.confirmarTarjeta).toHaveBeenCalledTimes(1)
    expect(planesLibres.confirmarTarjeta).toHaveBeenCalledWith('venue', 'seti_123')
    expect(readTarjetaPendiente('venue')).toBeNull()
    expect(toast).toHaveBeenCalledWith({ title: 'Tu tarjeta quedó guardada' })
  })

  it('«aplicada: false» enseña lo que dice el SERVIDOR y no cierra', async () => {
    vi.mocked(planesLibres.confirmarTarjeta).mockResolvedValue({ aplicada: false, mensaje: 'Tu plan cambió; vuelve a abrir la tarjeta' })
    const onClose = renderTarjeta()
    await userEvent.click(await screen.findByRole('button', { name: 'tarjeta completa' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar tarjeta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu plan cambió; vuelve a abrir la tarjeta')
    expect(onClose).not.toHaveBeenCalled()
    expect(readTarjetaPendiente('venue')).toBeNull()
  })

  it('una tarjeta rechazada se puede cambiar por otra (se borra el intento); un corte de red no lo borra', async () => {
    stripe.confirmCardSetup.mockResolvedValueOnce({ error: { type: 'card_error', message: 'Tu tarjeta fue rechazada.' } })
    renderTarjeta()
    await userEvent.click(await screen.findByRole('button', { name: 'tarjeta completa' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar tarjeta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Tu tarjeta fue rechazada.')
    expect(readTarjetaPendiente('venue')).toBeNull()
    stripe.confirmCardSetup.mockResolvedValueOnce({ error: { type: 'api_connection_error', message: 'Sin conexión' } })
    await userEvent.click(screen.getByRole('button', { name: 'Guardar tarjeta' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Sin conexión'))
    expect(readTarjetaPendiente('venue')).toEqual({ setupIntentId: 'seti_123' })
    expect(planesLibres.confirmarTarjeta).not.toHaveBeenCalled()
  })

  it('🔴 sin respuesta del SERVIDOR al confirmar: «Volver a revisar» pregunta otra vez por el MISMO SetupIntent (no otra tarjeta)', async () => {
    vi.mocked(planesLibres.confirmarTarjeta).mockRejectedValueOnce({ message: 'Network Error' }).mockResolvedValueOnce({ aplicada: true })
    const onClose = renderTarjeta()
    await userEvent.click(await screen.findByRole('button', { name: 'tarjeta completa' }))
    await userEvent.click(screen.getByRole('button', { name: 'Guardar tarjeta' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('No supimos si tu tarjeta quedó guardada')
    expect(readTarjetaPendiente('venue')).toEqual({ setupIntentId: 'seti_123' })
    await userEvent.click(screen.getByRole('button', { name: 'Volver a revisar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(planesLibres.confirmarTarjeta).toHaveBeenNthCalledWith(2, 'venue', 'seti_123')
    expect(stripe.confirmCardSetup).toHaveBeenCalledTimes(1)
    expect(readTarjetaPendiente('venue')).toBeNull()
  })

  it('un 409 al preparar dice su texto', async () => {
    vi.mocked(planesLibres.prepararTarjeta).mockRejectedValue({
      response: { status: 409, data: { code: 'CAMBIO_SE_COBRA_HOY', message: 'Este cambio se cobra hoy: usa «Pagar con tarjeta»' } },
    })
    renderTarjeta()
    expect(await screen.findByRole('alert')).toHaveTextContent('Este cambio se cobra hoy: usa «Pagar con tarjeta»')
  })

  it('Stripe que no carga deja un error legible con «Reintentar»', async () => {
    stripe.carga.falla = true
    // Stripe se guarda en el módulo una vez cargado: esta prueba empieza con el módulo sin cargar.
    vi.resetModules()
    const { TarjetaDelPlan: Fresca } = await import('../TarjetaDelPlan')
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <Fresca venueId="venue" plan={PLAN} onClose={vi.fn()} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/No pudimos cargar el formulario de la tarjeta/)).toBeInTheDocument()
    stripe.carga.falla = false
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByRole('button', { name: 'Guardar tarjeta' })).toBeInTheDocument()
  })

  it('🔴 si al volver no se pudo revisar la tarjeta a medias, «Tu plan» lo dice con «Volver a revisar» (el MISMO SetupIntent)', async () => {
    saveTarjetaPendiente('venue', { setupIntentId: 'seti_999' })
    vi.mocked(planesLibres.confirmarTarjeta).mockRejectedValueOnce({ message: 'Network Error' }).mockResolvedValueOnce({ aplicada: true })
    function Pagina() {
      return <TarjetaEnDuda {...useTarjetaPendiente('venue', true)} />
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Pagina />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('No pudimos revisar si tu tarjeta quedó guardada.')).toBeInTheDocument()
    expect(readTarjetaPendiente('venue')).toEqual({ setupIntentId: 'seti_999' })
    const boton = screen.getByRole('button', { name: 'Volver a revisar' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    await waitFor(() => expect(readTarjetaPendiente('venue')).toBeNull())
    expect(planesLibres.confirmarTarjeta).toHaveBeenCalledTimes(2)
    expect(planesLibres.confirmarTarjeta).toHaveBeenNthCalledWith(2, 'venue', 'seti_999', false)
    expect(screen.queryByText('No pudimos revisar si tu tarjeta quedó guardada.')).not.toBeInTheDocument()
  })

  it('Codex d3b r3 #3: si la tarjeta queda a medias y se cierra el formulario, «Tu plan» la revisa sin recargar', async () => {
    vi.mocked(planesLibres.confirmarTarjeta).mockRejectedValue({ message: 'Network Error' })
    let r!: ReturnType<typeof useTarjetaPendiente>
    function Pagina() {
      r = useTarjetaPendiente('venue', true)
      return <TarjetaEnDuda {...r} />
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Pagina />
      </QueryClientProvider>,
    )
    expect(planesLibres.confirmarTarjeta).not.toHaveBeenCalled()
    // El formulario guardó su SetupIntent y no supo si quedó; la dueña lo cierra.
    saveTarjetaPendiente('venue', { setupIntentId: 'seti_777' })
    await act(async () => r.buscar())
    expect(await screen.findByText('No pudimos revisar si tu tarjeta quedó guardada.')).toBeInTheDocument()
    expect(planesLibres.confirmarTarjeta).toHaveBeenCalledWith('venue', 'seti_777', true)
  })

  it('🔴 al volver con una tarjeta a medias le pregunta al SERVIDOR una vez y borra el intento', async () => {
    saveTarjetaPendiente('venue', { setupIntentId: 'seti_999' })
    const client = new QueryClient()
    function Pagina() {
      useTarjetaPendiente('venue', true)
      return null
    }
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <Pagina />
      </QueryClientProvider>,
    )
    rerender(
      <QueryClientProvider client={client}>
        <Pagina />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(readTarjetaPendiente('venue')).toBeNull())
    expect(planesLibres.confirmarTarjeta).toHaveBeenCalledTimes(1)
    expect(planesLibres.confirmarTarjeta).toHaveBeenCalledWith('venue', 'seti_999', true)
  })
})
