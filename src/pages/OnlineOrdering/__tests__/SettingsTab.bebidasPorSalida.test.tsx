import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, string>) => (o ? `${key}|${Object.values(o).join(',')}` : key) }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue-1', venueSlug: 'taqueria', fullBasePath: '/venues/taqueria' }),
}))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: (d: string) => `T(${d})`, formatDateTime: (d: string) => `DT(${d})` }),
}))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
// El editor real tiene sus propias pruebas. Aquí sólo dice a qué hora abre el lunes y deja cambiarla a las 10:00 (Codex p2v5-r3 #3).
vi.mock('@/pages/Reservations/components/OperatingHoursEditor', () => ({
  OperatingHoursEditor: ({
    value,
    onChange,
  }: {
    value: Record<string, { enabled: boolean; ranges: { open: string; close: string }[] }> | null
    onChange: (next: unknown) => void
  }) => (
    <div data-testid="hours-editor" data-open={value?.monday?.ranges[0]?.open}>
      <button type="button" onClick={() => onChange({ ...value, monday: { enabled: true, ranges: [{ open: '10:00', close: '21:00' }] } })}>
        abrir-a-las-10
      </button>
    </div>
  ),
}))
vi.mock('qrcode.react', () => ({ QRCodeCanvas: ({ value }: { value: string }) => <canvas data-testid="qr" data-value={value} /> }))
const access = { denied: [] as string[], role: 'ADMIN' }
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => !access.denied.includes(p), canAny: () => true, canAll: () => true, role: access.role }),
}))
const getSettings = vi.fn()
const updateSettings = vi.fn()
const getToPay = vi.fn()
const pauseOrdering = vi.fn()
vi.mock('@/services/onlineOrdering.service', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/onlineOrdering.service')>()
  return {
    ...actual,
    getSettings: (...a: unknown[]) => getSettings(...a),
    updateSettings: (...a: unknown[]) => updateSettings(...a),
    getToPay: (...a: unknown[]) => getToPay(...a),
    pauseOrdering: (...a: unknown[]) => pauseOrdering(...a),
  }
})

import enOnline from '@/locales/en/onlineOrdering.json'
import esOnline from '@/locales/es/onlineOrdering.json'

import { SettingsTab } from '../components/SettingsTab'

const base = (over: Record<string, unknown> = {}) => ({
  enabled: false,
  minOrderAmount: 50,
  defaultPrepMinutes: 20,
  acceptsPayAtPickup: true,
  acceptsCardOnline: false,
  card: { enabled: false, merchantStatus: 'NOT_CONNECTED' },
  manualPause: false,
  pausedUntil: null,
  hours: null,
  lastInboxPollAt: null,
  store: { status: 'DISABLED', reason: 'NOT_ENABLED', pausedUntil: null, manualPause: false },
  requirements: { address: true, phone: true, privacyNotice: true },
  ...over,
})
const nadie = (over: Record<string, unknown> = {}) => base({ requiresAcceptance: false, prepareOnArrival: false, ...over })
const putToday = (over: Record<string, unknown> = {}) => {
  const { store: _s, requirements: _r, ...rest } = nadie(over)
  return rest
}

const renderTab = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SettingsTab />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const cargado = () => waitFor(() => expect(screen.getByLabelText('settings.minOrder')).not.toHaveValue(null))
const interruptor = () => screen.getByRole('switch', { name: 'settings.alLlegar.label' })

const activo = (over: Record<string, unknown> = {}) => nadie({ prepareOnArrival: true, bebidasPorSalida: 6, ...over })
const campo = () => screen.getByLabelText('settings.bebidasPorSalida.label')
const sinCampo = () => expect(screen.queryByLabelText('settings.bebidasPorSalida.label')).toBeNull()
const guardar = () => userEvent.click(screen.getByRole('button', { name: 'settings.save' }))

describe('SettingsTab · Bebidas por salida', () => {
  beforeEach(() => {
    getSettings.mockReset()
    updateSettings.mockReset()
    getToPay.mockReset()
    getToPay.mockResolvedValue({
      counts: { toPay: 0, toDeliver: 0 },
      toPay: [],
      toDeliver: [],
      nextCursors: { toPay: null, toDeliver: null },
    })
    toast.mockReset()
    access.denied = []
    access.role = 'ADMIN'
  })
  afterEach(() => vi.unstubAllGlobals())

  it('sale con «Recibir pedidos…» prendido y si el servidor manda bebidasPorSalida; con su ayuda', async () => {
    getSettings.mockResolvedValue(activo())
    renderTab()
    await cargado()
    expect(campo()).toHaveValue(6)
    expect(screen.getByText('settings.bebidasPorSalida.help')).toBeInTheDocument()
  })

  it('no sale con «Recibir pedidos…» apagado, y sale al prenderlo', async () => {
    getSettings.mockResolvedValue(nadie({ prepareOnArrival: false, bebidasPorSalida: 6 }))
    renderTab()
    await cargado()
    sinCampo()
    await userEvent.click(interruptor())
    expect(campo()).toHaveValue(6)
  })

  it('un servidor viejo (sin bebidasPorSalida): no sale y guardar otra cosa no lo manda', async () => {
    getSettings.mockResolvedValue(nadie({ prepareOnArrival: true }))
    updateSettings.mockResolvedValue(putToday({ prepareOnArrival: true, minOrderAmount: 80 }))
    renderTab()
    await cargado()
    sinCampo()
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
  })

  it('guarda 10', async () => {
    getSettings.mockResolvedValue(activo())
    updateSettings.mockResolvedValue(putToday({ prepareOnArrival: true, bebidasPorSalida: 10 }))
    renderTab()
    await cargado()
    fireEvent.change(campo(), { target: { value: '10' } })
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { bebidasPorSalida: 10 }))
    expect(campo()).not.toHaveFocus()
  })

  it.each([['0'], [''], ['2.5'], ['101']])('«%s»: error en el campo, el foco va ahí y no manda nada', async valor => {
    getSettings.mockResolvedValue(activo())
    renderTab()
    await cargado()
    fireEvent.change(campo(), { target: { value: valor } })
    await guardar()
    expect(await screen.findByText('settings.bebidasPorSalida.error')).toBeInTheDocument()
    await waitFor(() => expect(campo()).toHaveFocus())
    expect(campo()).toHaveAccessibleDescription('settings.bebidasPorSalida.error')
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('un valor malo en un campo que ya no se ve no frena otro guardado ni se manda', async () => {
    getSettings.mockResolvedValue(activo())
    updateSettings.mockResolvedValue(putToday({ prepareOnArrival: false, bebidasPorSalida: 6 }))
    renderTab()
    await cargado()
    fireEvent.change(campo(), { target: { value: '0' } })
    await userEvent.click(interruptor())
    sinCampo()
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { prepareOnArrival: false }))
  })

  it('con «Mi equipo» y prepareOnArrival guardado en true: el campo no sale y guardar no manda bebidasPorSalida', async () => {
    getSettings.mockResolvedValue(base({ requiresAcceptance: true, prepareOnArrival: true, bebidasPorSalida: 6 }))
    updateSettings.mockResolvedValue(
      putToday({ requiresAcceptance: true, prepareOnArrival: true, bebidasPorSalida: 6, minOrderAmount: 80 }),
    )
    renderTab()
    await cargado()
    sinCampo()
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    await guardar()
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
  })

  it('al cambiar de «Mi equipo» a «Nadie» con el interruptor prendido: aparece con su valor guardado', async () => {
    getSettings.mockResolvedValue(base({ requiresAcceptance: true, prepareOnArrival: true, bebidasPorSalida: 6 }))
    renderTab()
    await cargado()
    sinCampo()
    await userEvent.click(screen.getByRole('radio', { name: 'settings.confirm.noOne.label' }))
    expect(campo()).toHaveValue(6)
  })

  it('la ayuda y el error van ligados al campo (aria-describedby) y aria-invalid sólo con error', async () => {
    getSettings.mockResolvedValue(activo())
    renderTab()
    await cargado()
    expect(campo()).toHaveAttribute('aria-invalid', 'false')
    expect(campo()).toHaveAccessibleDescription('settings.bebidasPorSalida.help')
    fireEvent.change(campo(), { target: { value: '0' } })
    await guardar()
    await screen.findByText('settings.bebidasPorSalida.error')
    expect(campo()).toHaveAttribute('aria-invalid', 'true')
    expect(campo()).toHaveAccessibleDescription('settings.bebidasPorSalida.error')
  })

  it('el texto en español y la paridad es/en', () => {
    expect(esOnline.settings.bebidasPorSalida.help).toBe(
      'Cuántas bebidas o alimentos aceptas para clases que terminan en los mismos 15 minutos.',
    )
    expect(Object.keys(enOnline.settings.bebidasPorSalida).sort()).toEqual(Object.keys(esOnline.settings.bebidasPorSalida).sort())
  })
})
