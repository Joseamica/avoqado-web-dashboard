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
// El editor es el MISMO de Clientes y tiene sus propias pruebas: aquí sólo importa que se abra con el negocio y qué pasa al cerrarlo.
// `sigueMontado` imita la animación de salida de Radix (300 ms en el navegador): el editor sigue en el DOM tras cerrarse.
const editor = { sigueMontado: false }
vi.mock('@/pages/Customers/components/PrivacyNoticeModal', () => ({
  PrivacyNoticeModal: ({ venueId, open, onClose }: { venueId: string; open: boolean; onClose: () => void }) =>
    open || editor.sigueMontado ? (
      <div role="dialog" aria-label="editor-del-aviso" data-venue-id={venueId}>
        <button type="button" onClick={onClose}>
          cerrar-editor
        </button>
      </div>
    ) : null,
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
const sinInterruptor = () => expect(screen.queryByRole('switch', { name: 'settings.alLlegar.label' })).toBeNull()

describe('SettingsTab · Recibir pedidos aunque no haya nadie en caja', () => {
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

  it('(a) «Mi equipo»: no hay interruptor; con prepareOnArrival guardado en true se dice, y con bloqueo se explica', async () => {
    getSettings.mockResolvedValue(base({ requiresAcceptance: true, prepareOnArrival: true, alLlegarBloqueo: 'NO_AL_LLEGAR_DEVICE' }))
    renderTab()
    await cargado()
    sinInterruptor()
    // La opción se nombra como se ve en pantalla («No, entran solos»), tomada de su misma llave.
    expect(screen.getByText('settings.alLlegar.guardadoEnMiEquipo|settings.confirm.noOne.label')).toBeInTheDocument()
    expect(esOnline.settings.alLlegar.guardadoEnMiEquipo).toContain('«{{opcion}}»')
    expect(enOnline.settings.alLlegar.guardadoEnMiEquipo).toContain('«{{opcion}}»')
    expect(screen.getByText('settings.alLlegar.blocked')).toBeInTheDocument()
  })

  it('(a) «Mi equipo» con prepareOnArrival apagado: ni interruptor ni línea', async () => {
    getSettings.mockResolvedValue(base({ requiresAcceptance: true, prepareOnArrival: false }))
    renderTab()
    await cargado()
    sinInterruptor()
    expect(screen.queryByText(/guardadoEnMiEquipo/)).toBeNull()
  })

  it('(a2) de «Mi equipo» con sólo tarjeta a «Nadie»: el interruptor se puede prender', async () => {
    getSettings.mockResolvedValue(
      base({ requiresAcceptance: true, acceptsPayAtPickup: false, acceptsCardOnline: true, prepareOnArrival: false }),
    )
    renderTab()
    await cargado()
    await userEvent.click(screen.getByRole('radio', { name: 'settings.confirm.noOne.label' }))
    expect(interruptor()).toBeEnabled()
  })

  it('(b) «Nadie» sin prepareOnArrival en la respuesta (servidor viejo): no se pinta', async () => {
    getSettings.mockResolvedValue(base({ requiresAcceptance: false }))
    renderTab()
    await cargado()
    sinInterruptor()
  })

  it('(c) «Nadie», apagado y con bloqueo: deshabilitado y explicado', async () => {
    getSettings.mockResolvedValue(nadie({ alLlegarBloqueo: 'NO_AL_LLEGAR_DEVICE' }))
    renderTab()
    await cargado()
    expect(interruptor()).toBeDisabled()
    expect(screen.getByText('settings.alLlegar.blocked')).toBeInTheDocument()
  })

  it('«Nadie», prendido y con bloqueo: se puede apagar y dice que hoy no se ofrece', async () => {
    getSettings.mockResolvedValue(nadie({ prepareOnArrival: true, alLlegarBloqueo: 'NO_AL_LLEGAR_DEVICE' }))
    renderTab()
    await cargado()
    expect(interruptor()).toBeChecked()
    expect(interruptor()).toBeEnabled()
    expect(screen.getByText('settings.alLlegar.offNow')).toBeInTheDocument()
  })

  it('(d) «Nadie», sin bloqueo: prender y guardar manda prepareOnArrival:true', async () => {
    getSettings.mockResolvedValue(nadie())
    updateSettings.mockResolvedValue(putToday({ prepareOnArrival: true }))
    renderTab()
    await cargado()
    await userEvent.click(interruptor())
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { prepareOnArrival: true }))
  })

  it('(e) 409 NO_AL_LLEGAR_DEVICE: vuelve a apagado y el texto va junto al interruptor, sin toast', async () => {
    getSettings.mockResolvedValue(nadie())
    updateSettings.mockRejectedValue({ response: { status: 409, data: { code: 'NO_AL_LLEGAR_DEVICE', message: 'x' } } })
    renderTab()
    await cargado()
    await userEvent.click(interruptor())
    expect(interruptor()).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(screen.getByText('settings.alLlegar.blocked')).toBeInTheDocument())
    expect(interruptor()).not.toBeChecked()
    expect(toast).not.toHaveBeenCalled()
  })

  it('(f) cajas viejas: un renglón por caja con su camino; «hay más» sólo con hayMas', async () => {
    const cajas = [
      { deviceKey: 'tpv:1', terminalId: 't1', nombre: 'Barra', app: 'TPV_PAX', version: '2.10.0', camino: 'AVISO_TPV' },
      { deviceKey: 'staff:9', terminalId: null, nombre: null, app: 'DESCONOCIDA', version: null, camino: 'ABRIR_APP_NUEVA' },
    ]
    getSettings.mockResolvedValue(nadie({ alLlegarCajasViejas: cajas, alLlegarCajasViejasHayMas: true }))
    renderTab()
    await cargado()
    expect(screen.getByText('settings.alLlegar.viejas.title')).toBeInTheDocument()
    expect(screen.getByText('Barra')).toBeInTheDocument()
    expect(screen.getByText('settings.alLlegar.app.DESCONOCIDA')).toBeInTheDocument()
    expect(screen.getByText('settings.alLlegar.camino.AVISO_TPV')).toBeInTheDocument()
    expect(screen.getByText('settings.alLlegar.camino.ABRIR_APP_NUEVA')).toBeInTheDocument()
    expect(screen.getByText('settings.alLlegar.viejas.hayMas')).toBeInTheDocument()
  })

  it('(f) sin cajas viejas no hay aviso', async () => {
    getSettings.mockResolvedValue(nadie({ alLlegarCajasViejas: [], alLlegarCajasViejasHayMas: false }))
    renderTab()
    await cargado()
    expect(screen.queryByText('settings.alLlegar.viejas.title')).toBeNull()
  })

  it('(g) guardar otro ajuste con el interruptor intacto no manda prepareOnArrival', async () => {
    getSettings.mockResolvedValue(nadie({ prepareOnArrival: true }))
    updateSettings.mockResolvedValue(putToday({ prepareOnArrival: true, minOrderAmount: 80 }))
    renderTab()
    await cargado()
    fireEvent.change(screen.getByLabelText('settings.minOrder'), { target: { value: '80' } })
    await userEvent.click(screen.getByRole('button', { name: 'settings.save' }))
    await waitFor(() => expect(updateSettings).toHaveBeenCalledWith('venue-1', { minOrderAmount: 80 }))
  })

  it('paridad es/en de las llaves nuevas', () => {
    const k = (o: any) => Object.keys(o.settings.alLlegar).sort()
    expect(k(enOnline)).toEqual(k(esOnline))
    expect(esOnline.settings.alLlegar.label).toBe('Recibir pedidos aunque no haya nadie en caja')
  })
})
