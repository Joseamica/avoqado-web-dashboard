/**
 * Spec «pantalla del cliente» §13: el guardado por sucursal ENTREGA su respuesta a la pantalla y la pantalla dice a cuántas
 * terminales llegó. Los hijos pesados se simulan; lo que se prueba es el cableado real `mutationFn → onSuccess → toast`.
 */
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tpvSettingsService, type VenueTpvSettings } from '@/services/tpv-settings.service'
import { AUTH_STATUS_QUERY_KEY } from '@/services/auth.service'
import { TpvConfiguration } from '../TpvConfiguration'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && ('count' in o || 'updated' in o) ? `${k} ${JSON.stringify(o)}` : k),
    i18n: { language: 'es' },
  }),
}))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
// Las mismas referencias en cada pintada, como las da AuthContext: un objeto nuevo por pintada reiniciaría el formulario.
const auth = vi.hoisted(() => ({ activeVenue: { id: 'v1', name: 'Tienda', slug: 'tienda' }, user: { role: 'OWNER' } }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
const acceso = vi.hoisted(() => ({ denegados: [] as string[] }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => !acceso.denegados.includes(p) }) }))
vi.mock('@/hooks/useStoresAnalysis', () => ({ useStoresStorePerformance: () => ({ data: undefined }) }))
vi.mock('@/services/stockDashboard.service', () => ({ getItemCategories: async () => ({}) }))
vi.mock('@/services/tpv-messages.service', () => ({ getTpvMessages: async () => ({}) }))
const putApi = vi.hoisted(() => vi.fn(async (_url: string, _body: unknown) => ({ data: {} })))
vi.mock('@/api', () => ({
  default: {
    get: async () => ({ data: {} }),
    post: async () => ({ data: {} }),
    put: putApi,
    patch: async () => ({ data: {} }),
  },
}))
vi.mock('@/components/address-autocomplete', () => ({ AddressAutocomplete: () => null }))
vi.mock('@/components/timezone-combobox', () => ({
  TimezoneCombobox: ({ onValueChange, disabled }: { onValueChange: (v: string) => void; disabled?: boolean }) => (
    <>
      <button type="button" disabled={disabled} onClick={() => onValueChange('America/Tijuana')}>
        zona-tijuana
      </button>
      <button type="button" disabled={disabled} onClick={() => onValueChange('America/Mexico_City')}>
        zona-cdmx
      </button>
    </>
  ),
}))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: () => null }))
vi.mock('@/pages/playtelecom/Supervisor/CreateStoreGoalDialog', () => ({ default: () => null }))
vi.mock('../components/OrgCategoryConfigSection', () => ({ default: () => null }))
vi.mock('../components', () => ({
  ModuleToggles: ({ onChange }: { onChange: (k: string, v: boolean) => void }) => (
    <button type="button" onClick={() => onChange('enableCashPayments', false)}>
      cambiar-modulo
    </button>
  ),
  CategoryEditor: () => null,
  PhonePreview: () => null,
  TerminalManagement: () => null,
  MessagesSection: () => null,
  OrgMessagesSection: () => null,
}))
vi.mock('@/services/tpv-settings.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/tpv-settings.service')>()
  return { ...real, tpvSettingsService: { ...real.tpvSettingsService, getVenueSettings: vi.fn(), updateVenueSettings: vi.fn() } }
})

const BASE: VenueTpvSettings = {
  attendanceTracking: false,
  trackPromoterLocation: false,
  enableCashPayments: true,
  enableCardPayments: true,
  enableBarcodeScanner: true,
  requireDepositPhoto: false,
  requireFacadePhoto: false,
  expectedCheckInTime: null,
  latenessThresholdMinutes: null,
  geofenceRadiusMeters: null,
  enableSerializedInventory: false,
}

async function guardarYResponder(conteos: { terminalsUpdated?: number; terminalsOmitted?: number }) {
  vi.mocked(tpvSettingsService.updateVenueSettings).mockResolvedValue({ ...BASE, ...conteos })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/wl/venues/tienda/tpv-config#tpv']}>
        <TpvConfiguration />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await user.click(await screen.findByRole('button', { name: 'cambiar-modulo' }))
  await user.click(screen.getByRole('button', { name: 'playtelecom:tpvConfig.saveSync' }))
}

beforeEach(() => {
  toast.mockClear()
  acceso.denegados = []
  vi.mocked(tpvSettingsService.getVenueSettings).mockResolvedValue({ ...BASE })
})

describe('TpvConfiguration — a cuántas terminales llegó el guardado', () => {
  it('🔴 si NINGUNA terminal recibió el cambio, lo dice fuerte (no «guardado» a secas)', async () => {
    await guardarYResponder({ terminalsUpdated: 0, terminalsOmitted: 2 })
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        variant: 'destructive',
        title: 'playtelecom:tpvConfig.saveResult.noneTitle',
        description: 'playtelecom:tpvConfig.saveResult.none {"count":2}',
      }),
    )
  })
  it('si llegó a todas, dice a cuántas', async () => {
    await guardarYResponder({ terminalsUpdated: 4, terminalsOmitted: 0 })
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: 'playtelecom:tpvConfig.saveResult.title',
        description: 'playtelecom:tpvConfig.saveResult.all {"count":4}',
      }),
    )
  })
})

describe('TpvConfiguration — datos de la tienda (D5)', () => {
  const recargar = vi.fn()
  const ubicacionReal = window.location
  beforeEach(() => {
    recargar.mockReset()
    Object.defineProperty(window, 'location', { configurable: true, value: { ...ubicacionReal, reload: recargar } })
  })
  afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: ubicacionReal }))

  function abrir() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/wl/venues/tienda/tpv-config#general']}>
          <TpvConfiguration />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    return invalidar
  }
  const avisoDeRecarga = expect.objectContaining({
    title: 'playtelecom:tpvConfig.timezoneReloadPending',
    duration: Infinity,
    action: expect.anything(),
  })

  it('con otra zona: avisa «guardado», pide /status y ofrece recargar (no recarga sola: la pantalla tiene pestañas y ajustes)', async () => {
    const invalidar = abrir()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'zona-tijuana' }))
    await user.click(screen.getByRole('button', { name: 'common:saveChanges' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith(avisoDeRecarga))
    expect(toast).toHaveBeenCalledWith({ title: 'playtelecom:tpvConfig.venueInfoSaved' })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: AUTH_STATUS_QUERY_KEY })
    expect(recargar).not.toHaveBeenCalled()
  })

  it('compara la zona que se ENVIÓ: si la regresas a la de antes mientras guarda, igual ofrece recargar', async () => {
    let responder!: () => void
    putApi.mockImplementationOnce(() => new Promise(r => (responder = () => r({ data: {} }))))
    abrir()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'zona-tijuana' }))
    await user.click(screen.getByRole('button', { name: 'common:saveChanges' }))
    await waitFor(() => expect(putApi).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ timezone: 'America/Tijuana' })))
    await user.click(screen.getByRole('button', { name: 'zona-cdmx' }))
    await act(async () => responder())

    await waitFor(() => expect(toast).toHaveBeenCalledWith(avisoDeRecarga))
  })

  it('si sólo cambió el nombre (misma zona), no ofrece recargar', async () => {
    abrir()
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Nombre de la tienda'), ' Centro')
    await user.click(screen.getByRole('button', { name: 'common:saveChanges' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'playtelecom:tpvConfig.venueInfoSaved' }))
    expect(toast).not.toHaveBeenCalledWith(avisoDeRecarga)
  })

  // hz:a3cf9914:D31 (parada tras Codex r14): «Información de la tienda» manda sólo lo que la persona puede editar. Un GERENTE con «Editar datos de la sucursal» no manda la zona horaria (le daba 403 si otra persona la había cambiado).
  it('🔴 un GERENTE sin venues:manage guarda el nombre y no manda la zona horaria', async () => {
    acceso.denegados = ['venues:manage']
    putApi.mockClear()
    abrir()
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Nombre de la tienda'), ' Centro')
    await user.click(screen.getByRole('button', { name: 'common:saveChanges' }))
    await waitFor(() => expect(putApi).toHaveBeenCalled())
    expect(putApi.mock.calls[0][1]).toMatchObject({ name: 'Tienda Centro' })
    expect(putApi.mock.calls[0][1]).not.toHaveProperty('timezone')
  })

  // hz:25800c00:D2: manda lo que la persona tocó. Con la ficha completa, un dato que nadie tocó podía escribirse con su valor de antes.
  it('un ADMIN o DUEÑO que sólo cambia el nombre manda sólo el nombre', async () => {
    putApi.mockClear()
    abrir()
    const user = userEvent.setup()
    await user.type(await screen.findByPlaceholderText('Nombre de la tienda'), ' Norte')
    await user.click(screen.getByRole('button', { name: 'common:saveChanges' }))
    await waitFor(() => expect(putApi).toHaveBeenCalledTimes(1))
    expect(putApi.mock.calls[0][1]).toEqual({ name: 'Tienda Norte' })
  })

  // Codex r16 #3: si la zona no viajó (le quitaron venues:manage con la ficha abierta), no sale «Guardaste otra zona horaria».
  it('🔴 la zona que ya no puede cambiar no viaja ni dispara el aviso de recargar', async () => {
    putApi.mockClear()
    abrir()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'zona-tijuana' }))
    acceso.denegados = ['venues:manage']
    await user.type(screen.getByPlaceholderText('Nombre de la tienda'), ' Sur')
    await user.click(screen.getByRole('button', { name: 'common:saveChanges' }))
    await waitFor(() => expect(putApi).toHaveBeenCalled())
    expect(putApi.mock.calls[0][1]).not.toHaveProperty('timezone')
    await waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ duration: Infinity }))
  })

  it('🔴 sin venues:manage (un GERENTE con la casilla): la zona horaria va apagada; el nombre sí se edita', async () => {
    acceso.denegados = ['venues:manage']
    abrir()
    expect(await screen.findByRole('button', { name: 'zona-tijuana' })).toBeDisabled()
    expect(screen.getByPlaceholderText('Nombre de la tienda')).not.toBeDisabled()
  })

  it('sin «Editar datos de la sucursal»: el nombre va apagado y dice qué permiso pedir', async () => {
    acceso.denegados = ['venues:edit-info']
    abrir()
    expect(await screen.findByPlaceholderText('Nombre de la tienda')).toBeDisabled()
    expect(screen.getByText('venue:edit.needDataPermission')).toBeInTheDocument()
  })
})

describe('TpvConfiguration — sin leer los ajustes no se ofrecen los módulos (D4)', () => {
  let qc: QueryClient
  const abrir = () => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/wl/venues/tienda/tpv-config#tpv']}>
          <TpvConfiguration />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }
  const moduloYGuardar = async () => {
    const user = userEvent.setup()
    const modulo = screen.queryByRole('button', { name: 'cambiar-modulo' })
    if (modulo) await user.click(modulo)
    await user.click(screen.getByRole('button', { name: 'playtelecom:tpvConfig.saveSync' }))
  }
  afterEach(() => onlineManager.setOnline(true))

  it('🔴 con la lectura caída avisa y no manda los módulos de fábrica a todas las terminales', async () => {
    vi.mocked(tpvSettingsService.getVenueSettings).mockRejectedValue(new Error('500'))
    abrir()
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    await moduloYGuardar()
    expect(tpvSettingsService.updateVenueSettings).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'playtelecom:tpvConfig.saveSync' })).toBeDisabled()
  })

  it('sin internet tampoco: al volver la red no sale nada', async () => {
    onlineManager.setOnline(false)
    abrir()
    expect(await screen.findByText('loadFailure.empty')).toBeInTheDocument()
    await moduloYGuardar()
    act(() => onlineManager.setOnline(true))
    await act(async () => {
      await new Promise(r => setTimeout(r, 30))
    })
    expect(tpvSettingsService.updateVenueSettings).not.toHaveBeenCalled()
  })

  it('mientras la lectura no llega no deja guardar', async () => {
    vi.mocked(tpvSettingsService.getVenueSettings).mockReturnValue(new Promise(() => {}))
    abrir()
    await moduloYGuardar()
    expect(tpvSettingsService.updateVenueSettings).not.toHaveBeenCalled()
    expect(screen.queryByText('loadFailure.empty')).toBeNull()
  })

  it('si falla la recarga con datos reales, conserva lo real, avisa y deja guardar', async () => {
    vi.mocked(tpvSettingsService.getVenueSettings).mockResolvedValue({ ...BASE, enableBarcodeScanner: false })
    vi.mocked(tpvSettingsService.updateVenueSettings).mockResolvedValue({ ...BASE })
    abrir()
    await screen.findByRole('button', { name: 'cambiar-modulo' })
    vi.mocked(tpvSettingsService.getVenueSettings).mockRejectedValue(new Error('500'))
    await act(async () => {
      await qc.refetchQueries({ queryKey: ['venue', 'v1', 'tpv-settings'] })
    })
    expect(await screen.findByText('loadFailure.partial')).toBeInTheDocument()
    await moduloYGuardar()
    await waitFor(() => expect(tpvSettingsService.updateVenueSettings).toHaveBeenCalledTimes(1))
    expect(vi.mocked(tpvSettingsService.updateVenueSettings).mock.calls[0][1]).toMatchObject({
      enableBarcodeScanner: false,
      enableCashPayments: false,
    })
  })
})
