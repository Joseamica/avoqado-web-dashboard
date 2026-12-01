/**
 * Pestaña «Seguridad» de la ficha del POS: el bloqueo de pantalla con PIN (hz:5e806e4b). Sólo POS de ANDROID y de WINDOWS;
 * la cambian OWNER/ADMIN/SUPERADMIN; avisa si la app del aparato es vieja; un 403 o un 409 regresan el interruptor.
 * Con i18next REAL para ver los textos en cada idioma; la ruta HTTP es la única frontera fingida.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import commonEn from '@/locales/en/common.json'
import commonEs from '@/locales/es/common.json'
import tpvEn from '@/locales/en/tpv.json'
import tpvEs from '@/locales/es/tpv.json'
import { SCREEN_LOCK_MIN_VERSION } from '../screenLock'
import TpvId from '../TpvId'

const { apiGet, apiPut, toast, sesion } = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPut: vi.fn(),
  toast: vi.fn(),
  sesion: { role: 'OWNER' as string },
}))

vi.mock('@/api', () => ({
  default: { get: apiGet, post: vi.fn(), put: apiPut, patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { role: sesion.role } }) }))
vi.mock('@/context/BreadcrumbContext', () => ({
  useBreadcrumb: () => ({ setCustomSegment: () => {}, clearCustomSegment: () => {} }),
}))
vi.mock('@/context/SocketContext', () => ({
  useSocket: () => ({ socket: null, joinVenueRoom: () => {}, leaveVenueRoom: () => {} }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ role: sesion.role, can: () => true, canAny: () => true, canAll: () => true }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'venue-1',
    venueSlug: 'test-venue',
    venue: { timezone: 'America/Mexico_City' },
    fullBasePath: '/venues/test-venue',
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('../components/CommandHistoryTable', () => ({ CommandHistoryTable: () => <div /> }))
vi.mock('../components/DisplayModeRequestControl', () => ({
  DisplayModeRequestControl: () => <div />,
  getDisplayModeRefetchInterval: () => false,
}))
vi.mock('../components/MessagesTab', () => ({ MessagesTab: () => <div /> }))
vi.mock('../components/RemoteCommandPanel', () => ({ RemoteCommandPanel: () => <div /> }))
vi.mock('@/pages/Settings/components/TpvSettingsForm', () => ({ TpvSettingsForm: () => <div /> }))
vi.mock('../customer-display/CustomerDisplaySection', () => ({ CustomerDisplaySection: () => <div /> }))
vi.mock('../components/DeviceSetupBlock', () => ({ DeviceSetupBlock: () => <div /> }))

const DEVICE_PATH = '/api/v1/dashboard/venues/venue-1/tpv/device-1'
const SETTINGS_PATH = '/api/v1/dashboard/tpv/device-1/settings'

const POS = {
  id: 'device-1',
  name: 'Caja 1',
  serialNumber: null,
  type: 'POS_ANDROID',
  status: 'ACTIVE',
  venueId: 'venue-1',
  osVersion: 'Android 14',
  version: '2.25.64',
  customerDisplayInverted: false,
}

const MINIMOS_DE_FABRICA = { ...SCREEN_LOCK_MIN_VERSION }

let aparato: Record<string, unknown>
let ajustes: Record<string, unknown>

async function pintar(datos: Record<string, unknown> = {}, lng: 'es' | 'en' = 'es') {
  aparato = { ...POS, ...datos }
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({
    lng,
    ns: ['tpv', 'common'],
    defaultNS: 'tpv',
    resources: { es: { tpv: tpvEs, common: commonEs }, en: { tpv: tpvEn, common: commonEn } },
    interpolation: { escapeValue: false },
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/venues/test-venue/devices/device-1']}>
          <Routes>
            <Route path="/venues/:slug/devices/:tpvId" element={<TpvId />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  await screen.findByRole('heading', { name: 'Caja 1' })
}

async function abrirSeguridad(nombre = 'Seguridad') {
  fireEvent.click(await screen.findByRole('button', { name: nombre }))
  return screen.findByRole('switch', { name: nombre === 'Seguridad' ? 'Bloqueo de pantalla con PIN' : 'Screen lock with PIN' })
}

describe('ficha del POS — pestaña «Seguridad» (bloqueo de pantalla con PIN)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/')
    sesion.role = 'OWNER'
    ajustes = { screenLockEnabled: false, screenLockMinutes: 2 }
    apiGet.mockReset()
    apiPut.mockReset()
    toast.mockReset()
    apiGet.mockImplementation(async (path: string) =>
      path === DEVICE_PATH ? { data: aparato } : path === SETTINGS_PATH ? { data: ajustes } : { data: { data: [] } },
    )
  })
  afterEach(() => {
    Object.assign(SCREEN_LOCK_MIN_VERSION, MINIMOS_DE_FABRICA)
  })

  it('con OWNER se ve y se prende; manda sólo su llave por la ruta de ajustes del aparato', async () => {
    apiPut.mockImplementation(async () => {
      ajustes = { ...ajustes, screenLockEnabled: true }
      return { data: ajustes }
    })
    await pintar()
    const interruptor = await abrirSeguridad()

    expect(
      screen.getByText('Se tapa sólo la pantalla del POS, sea la chica o la grande. La del cliente y el kiosco nunca se tapan.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Se activa cuando quien usa el aparato escribe su PIN una vez.')).toBeInTheDocument()
    expect(screen.getByText('Quién lo puede cambiar')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Se bloquea después de' })).toHaveTextContent('2 minutos')
    expect(screen.queryByText('Sólo un administrador o propietario puede cambiarlo.')).not.toBeInTheDocument()
    expect(interruptor).toBeEnabled()

    fireEvent.click(interruptor)
    await waitFor(() => expect(apiPut).toHaveBeenCalledWith(SETTINGS_PATH, { screenLockEnabled: true }))
    await waitFor(() => expect(interruptor).toBeChecked())
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Bloqueo de pantalla prendido' }))
  })

  it.each(['ADMIN', 'SUPERADMIN'])('%s también lo puede cambiar', async role => {
    sesion.role = role
    await pintar()
    expect(await abrirSeguridad()).toBeEnabled()
  })

  it.each(['MANAGER', 'CASHIER'])('%s lo ve en gris con quién sí puede', async role => {
    sesion.role = role
    ajustes = { screenLockEnabled: true, screenLockMinutes: 5 }
    await pintar()
    const interruptor = await abrirSeguridad()

    expect(interruptor).toBeDisabled()
    expect(interruptor).toBeChecked()
    expect(screen.getByRole('combobox', { name: 'Se bloquea después de' })).toBeDisabled()
    expect(screen.getByText('Sólo un administrador o propietario puede cambiarlo.')).toBeInTheDocument()
  })

  it('un 403 dice el mensaje del servidor y el interruptor regresa', async () => {
    const mensaje = 'Sólo un administrador o propietario puede cambiar el bloqueo de pantalla'
    apiPut.mockRejectedValue({ response: { status: 403, data: { message: mensaje } } })
    await pintar()
    const interruptor = await abrirSeguridad()

    fireEvent.click(interruptor)
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: mensaje })))
    expect(interruptor).not.toBeChecked()
  })

  it('un 409 pide recargar porque el aparato cambió de sucursal', async () => {
    apiPut.mockRejectedValue({ response: { status: 409, data: { message: 'conflict' } } })
    await pintar()
    const interruptor = await abrirSeguridad()

    fireEvent.click(interruptor)
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'destructive', description: 'Este aparato cambió de sucursal: recarga la página.' }),
      ),
    )
    expect(interruptor).not.toBeChecked()
  })

  it('avisa que la app de ANDROID es vieja y calla con la versión que lo trae', async () => {
    SCREEN_LOCK_MIN_VERSION.android = '2.25.65'
    await pintar({ version: '2.25.64' })
    await abrirSeguridad()
    expect(screen.getByText('Este aparato necesita actualizar la app para bloquearse.')).toBeInTheDocument()
  })

  it('con la versión de ANDROID que lo trae no avisa', async () => {
    SCREEN_LOCK_MIN_VERSION.android = '2.25.65'
    await pintar({ version: '2.25.65' })
    await abrirSeguridad()
    expect(screen.queryByText('Este aparato necesita actualizar la app para bloquearse.')).not.toBeInTheDocument()
  })

  it('WINDOWS («-escritorio») se mide con su propio mínimo aunque la ficha diga POS_ANDROID', async () => {
    SCREEN_LOCK_MIN_VERSION.android = '2.25.65'
    SCREEN_LOCK_MIN_VERSION.windows = '2.25.70'
    await pintar({ version: '2.25.66-escritorio' })
    await abrirSeguridad()
    expect(screen.getByText('Este aparato necesita actualizar la app para bloquearse.')).toBeInTheDocument()
  })

  it('el POS de WINDOWS (POS_DESKTOP) también la tiene', async () => {
    SCREEN_LOCK_MIN_VERSION.windows = '2.25.70'
    await pintar({ type: 'POS_DESKTOP', version: '2.25.70-escritorio' })
    await abrirSeguridad()
    expect(screen.queryByText('Este aparato necesita actualizar la app para bloquearse.')).not.toBeInTheDocument()
  })

  it('dice el último cambio de la bitácora: cuándo (hora del negocio), quién y desde dónde', async () => {
    await pintar({ screenLock: { lastChange: { at: '2026-12-01T03:15:00.000Z', by: 'Ana Prueba', source: 'POS' } } })
    await abrirSeguridad()
    const linea = screen.getByText(/^Último cambio:/)
    // 03:15 UTC del 1-dic = 9:15 p. m. del 30-nov en la Ciudad de México.
    expect(linea.textContent).toMatch(/^Último cambio: 30 nov 2026,? 9:15\sp\.\s?m\. · Ana Prueba · desde el POS$/)
  })

  it.each([
    ['DASHBOARD', 'desde el panel'],
    ['MCP', 'desde el asistente de IA'],
  ])('el cambio hecho desde %s se nombra en llano', async (source, texto) => {
    await pintar({ screenLock: { lastChange: { at: '2026-12-01T03:15:00.000Z', by: 'Ana Prueba', source } } })
    await abrirSeguridad()
    expect(screen.getByText(/^Último cambio:/).textContent).toContain(`· ${texto}`)
  })

  it('sin quién ni procedencia, sólo dice cuándo', async () => {
    await pintar({ screenLock: { lastChange: { at: '2026-12-01T03:15:00.000Z', by: null, source: null } } })
    await abrirSeguridad()
    expect(screen.getByText(/^Último cambio:/).textContent).not.toContain('·')
  })

  it.each([
    ['sin cambios todavía', { screenLock: { lastChange: null } }],
    ['un SERVIDOR que no manda el campo', {}],
  ])('%s: no dice nada del último cambio', async (_caso, extra) => {
    await pintar(extra)
    await abrirSeguridad()
    expect(screen.queryByText(/Último cambio/)).not.toBeInTheDocument()
  })

  it.each([
    ['ANDROID con la 2.25.66', { version: '2.25.66' }],
    ['WINDOWS con la 2.25.66-escritorio', { type: 'POS_DESKTOP', version: '2.25.66-escritorio' }],
    ['un aparato que no reporta versión', { version: null }],
  ])('con los mínimos de verdad, %s no ve el aviso', async (_caso, datos) => {
    await pintar(datos)
    await abrirSeguridad()
    expect(screen.queryByText('Este aparato necesita actualizar la app para bloquearse.')).not.toBeInTheDocument()
  })

  it('con los mínimos de verdad, WINDOWS con la 2.25.65-escritorio (salió sin el bloqueo) sí ve el aviso', async () => {
    await pintar({ type: 'POS_DESKTOP', version: '2.25.65-escritorio' })
    await abrirSeguridad()
    expect(screen.getByText('Este aparato necesita actualizar la app para bloquearse.')).toBeInTheDocument()
  })

  it.each(['POS_IOS', 'TPV_ANDROID'])('%s no ve la pestaña', async type => {
    await pintar({ type })
    expect(screen.queryByRole('button', { name: 'Seguridad' })).not.toBeInTheDocument()
  })

  it('un SERVIDOR que todavía no manda el campo no ofrece un interruptor que no haría nada', async () => {
    ajustes = { showTipScreen: true }
    await pintar()
    expect(await abrirSeguridad()).toBeDisabled()
    expect(screen.getByText('Muy pronto')).toBeInTheDocument()
  })

  it('en inglés dice lo mismo', async () => {
    sesion.role = 'MANAGER'
    await pintar({}, 'en')
    await abrirSeguridad('Security')

    expect(screen.getByRole('combobox', { name: 'Locks after' })).toHaveTextContent('2 minutes')
    expect(
      screen.getByText(
        'Only the POS screen is covered, whether it is the small or the large one. The customer screen and the kiosk are never covered.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('It turns on once the person using the device types their PIN.')).toBeInTheDocument()
    expect(screen.getByText('Only an administrator or owner can change it.')).toBeInTheDocument()
    expect(screen.getByText('This device needs to update the app to lock.')).toBeInTheDocument()
  })

  it('en inglés el último cambio también se lee en llano', async () => {
    await pintar({ screenLock: { lastChange: { at: '2026-12-01T03:15:00.000Z', by: 'Ana Prueba', source: 'POS' } } }, 'en')
    await abrirSeguridad('Security')
    expect(screen.getByText(/^Last change:/).textContent).toMatch(/^Last change: Nov 30, 2026,? 9:15\sPM · Ana Prueba · from the POS$/)
  })
})
