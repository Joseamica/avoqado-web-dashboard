/**
 * hz:0e9fdf20:D25: el gerente ya abre Configuración, pero Integraciones sigue siendo de administrador y dueño. En vez de un botón que lo
 * regresa al inicio, lee a quién pedírselo.
 */
import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import reservationService from '@/services/reservation.service'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const acceso = vi.hoisted(() => ({ role: 'MANAGER' }))
const comercios = vi.hoisted(() => vi.fn(async () => []))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('@/components/ui/select', () => import('./reservationSettingsSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'venue-1', fullBasePath: '/venues/test' }) }))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (p: string) => p !== 'venues:manage' || acceso.role !== 'MANAGER', role: acceso.role, isLoading: false }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/reservation.service', () => ({ default: { getSettings: vi.fn(), updateSettings: vi.fn() } }))
vi.mock('@/services/ecommerceMerchant.service', () => ({ ecommerceMerchantAPI: { listByVenue: comercios } }))
vi.mock('@/services/googleCalendar.service', () => ({ default: { listConnections: async () => ({ connections: [] }) } }))
vi.mock('@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard', () => ({ GoogleCalendarConnectionCard: () => null }))
vi.mock('../components/GoogleCalendarDeadLetterBanner', () => ({ GoogleCalendarDeadLetterBanner: () => null }))
vi.mock('../components/GoogleCalendarPrivacySection', () => ({ GoogleCalendarPrivacySection: () => null }))
vi.mock('../components/ReservationStaffConfiguration', () => ({ ReservationStaffConfiguration: () => null }))
vi.setConfig({ testTimeout: 20_000 })

const abrir = async (role: string, pestana: string, canChargeOnline = false) => {
  acceso.role = role
  comercios.mockClear()
  vi.mocked(reservationService.getSettings).mockResolvedValue({
    ...savedSettings({ canChargeOnline }),
    payments: { appointmentUpfrontDefault: 'required', classUpfrontDefault: 'at_venue' },
  } as never)
  renderSettings([`${SETTINGS_PATH}${pestana}`])
  await screen.findByText('settings.title')
}

describe('Configuración de Reservaciones para el gerente', () => {
  it.each(['#general', '#clases', '#citas'])('🔴 sin Stripe, en %s lee a quién pedírselo y no hay botón que lo saque', async pestana => {
    await abrir('MANAGER', pestana)
    expect(screen.getAllByText('settings.onlineCharge.askAdmin').some(e => !e.closest('[hidden]'))).toBe(true)
    expect(screen.queryAllByText('settings.onlineCharge.connect')).toEqual([])
    expect(comercios).not.toHaveBeenCalled()
  })

  it('🔴 con Stripe activo tampoco le sale «Administrar»', async () => {
    await abrir('MANAGER', '#citas', true)
    expect(screen.getAllByText('settings.onlineCharge.active')).not.toEqual([])
    expect(screen.queryAllByText('settings.onlineCharge.manage')).toEqual([])
  })

  it.each(['ADMIN', 'OWNER', 'SUPERADMIN'])('%s conserva el botón', async role => {
    await abrir(role, '#general')
    expect(screen.getByRole('link', { name: 'settings.onlineCharge.connect' })).toHaveAttribute(
      'href',
      '/venues/test/settings/integrations',
    )
    expect(screen.queryByText('settings.onlineCharge.askAdmin')).toBeNull()
  })
})
