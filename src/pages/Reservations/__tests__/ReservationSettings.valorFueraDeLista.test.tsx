/**
 * hz:0ce0cab8:D13: un valor guardado que no está en la lista del selector (puesto con el asistente o por la API). Con el selector de
 * verdad: el sustituto de las demás pruebas nunca avisa «» solo, que era lo que lo volvía 0.
 */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import reservationService from '@/services/reservation.service'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }),
  Trans: () => null,
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { type: 'SPA', timezone: 'America/Mexico_City' }, fullBasePath: '/venues/x' }),
}))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, canAny: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/reservation.service', () => ({ default: { getSettings: vi.fn(), updateSettings: vi.fn() } }))
vi.mock('@/services/ecommerceMerchant.service', () => ({ ecommerceMerchantAPI: { listByVenue: async () => [] } }))
vi.mock('@/services/googleCalendar.service', () => ({ default: { listConnections: async () => ({ connections: [] }) } }))
vi.mock('@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard', () => ({ GoogleCalendarConnectionCard: () => null }))
vi.mock('../components/GoogleCalendarDeadLetterBanner', () => ({ GoogleCalendarDeadLetterBanner: () => null }))
vi.mock('../components/GoogleCalendarPrivacySection', () => ({ GoogleCalendarPrivacySection: () => null }))
vi.mock('../components/ReservationStaffConfiguration', () => ({ ReservationStaffConfiguration: () => null }))

vi.setConfig({ testTimeout: 20_000 })

it('se ve y se guarda tal cual al cambiar otra cosa', async () => {
  const base = savedSettings()
  const ajustes = {
    ...base,
    scheduling: { ...base.scheduling, minNoticeMin: 45, onlineCapacityPercent: 80 },
    deposits: { ...base.deposits, mode: 'deposit' as const, fixedAmount: null, percentageOfTotal: 35 },
  }
  vi.mocked(reservationService.getSettings).mockResolvedValue(ajustes)
  const guardar = vi.mocked(reservationService.updateSettings).mockResolvedValue(ajustes)
  renderSettings([`${SETTINGS_PATH}#general`])
  const user = userEvent.setup()

  const dice = async (nombre: string, valor: string) => {
    const campo = await screen.findByRole('combobox', { name: nombre })
    await waitFor(() => expect(campo).toHaveTextContent(valor))
  }
  await dice('settings.scheduling.minNotice', '45')
  await dice('settings.pacing.onlineCapacity', '80%')
  await dice('settings.deposits.percentage', '35%')

  await user.click(screen.getAllByRole('switch')[0])
  await user.click(screen.getByRole('button', { name: 'actions.saveChanges' }))
  await waitFor(() => expect(guardar).toHaveBeenCalledTimes(1))
  expect(guardar.mock.calls[0][1]).toMatchObject({
    scheduling: { minNoticeMin: 45, onlineCapacityPercent: 80 },
    deposits: { mode: 'deposit', percentageOfTotal: 35 },
  })
})
