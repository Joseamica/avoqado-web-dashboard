/**
 * Configuración de Reservaciones no promete lo que no pasa (hz:0ce0cab8):
 * - D12: la lista de espera la lleva el equipo; nadie manda el aviso solo.
 * - D13: SMS todavía no se manda y «0 %» no se puede guardar.
 * - D14: un depósito sin monto ni porcentaje no cobra nada, así que no se deja prender así.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import reservationService from '@/services/reservation.service'
import en from '@/locales/en/reservations.json'
import es from '@/locales/es/reservations.json'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const venue = vi.hoisted(() => ({ fullBasePath: '/venues/test' }))
const grants = vi.hoisted(() => ({ list: [] as string[] }))
const avisar = vi.hoisted(() => vi.fn())

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
}))
vi.mock('@/components/ui/select', () => import('./reservationSettingsSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue-1', fullBasePath: venue.fullBasePath }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({ can: (permission: string) => grants.list.includes(permission), isLoading: false }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: avisar }) }))
vi.mock('@/services/reservation.service', () => ({ default: { getSettings: vi.fn(), updateSettings: vi.fn() } }))
vi.mock('@/services/ecommerceMerchant.service', () => ({ ecommerceMerchantAPI: { listByVenue: async () => [] } }))
vi.mock('@/services/googleCalendar.service', () => ({ default: { listConnections: async () => ({ connections: [] }) } }))
vi.mock('@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard', () => ({ GoogleCalendarConnectionCard: () => null }))
vi.mock('../components/GoogleCalendarDeadLetterBanner', () => ({ GoogleCalendarDeadLetterBanner: () => null }))
vi.mock('../components/GoogleCalendarPrivacySection', () => ({ GoogleCalendarPrivacySection: () => null }))
vi.mock('../components/ReservationStaffConfiguration', () => ({ ReservationStaffConfiguration: () => null }))

const getSettings = vi.mocked(reservationService.getSettings)
const updateSettings = vi.mocked(reservationService.updateSettings)
const select = (label: string) => screen.getByRole('combobox', { name: label })
const canal = (nombre: RegExp) =>
  within(screen.getByRole('group', { name: 'settings.reminders.channels' })).getByRole('button', { name: nombre })
const guardar = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'actions.saveChanges' }))
const abrir = async (ajustes = savedSettings(), pestana = '#general') => {
  getSettings.mockResolvedValue(ajustes)
  updateSettings.mockResolvedValue(ajustes)
  renderSettings([`${SETTINGS_PATH}${pestana}`])
  await screen.findByText('settings.title')
  return userEvent.setup()
}

beforeEach(() => {
  grants.list = ['menu:read', 'creditPacks:read']
})

// Pinta la pantalla entera: con la máquina ocupada pasaba de los 5 s de fábrica.
vi.setConfig({ testTimeout: 20_000 })

describe('depósito sin monto ni porcentaje (D14)', () => {
  const apagado = { mode: 'none' as const, fixedAmount: null, percentageOfTotal: null }

  it('no guarda, lleva a General y lo dice junto al campo; con un porcentaje ya guarda', async () => {
    const user = await abrir(savedSettings({ deposits: apagado }))
    await user.selectOptions(select('settings.deposits.mode'), 'prepaid')
    await guardar(user)

    await waitFor(() => expect(avisar).toHaveBeenCalledWith(expect.objectContaining({ description: 'settings.deposits.amountRequired' })))
    expect(updateSettings).not.toHaveBeenCalled()
    expect(within(select('settings.deposits.fixedAmount').parentElement!).getByText('settings.deposits.amountRequired')).toBeVisible()

    await user.selectOptions(select('settings.deposits.percentage'), '100')
    expect(screen.queryByText('settings.deposits.amountRequired')).toBeNull()
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(updateSettings.mock.calls[0][1].deposits).toMatchObject({ mode: 'prepaid', percentageOfTotal: 100 })
  })

  it('quien ya lo tenía así ve el aviso y puede guardar otra cosa', async () => {
    const user = await abrir(savedSettings({ deposits: { ...apagado, mode: 'prepaid' } }))
    expect(screen.getByText('settings.deposits.amountRequired')).toBeVisible()
    await user.selectOptions(select('settings.scheduling.minNotice'), '240')
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
  })
})

describe('recordatorios y cupo en línea (D13)', () => {
  it('SMS se ve como «muy pronto» y no se puede prender', async () => {
    await abrir()
    expect(canal(/SMS \(muy pronto\)/)).toBeDisabled()
    expect(canal(/WhatsApp/)).toBeEnabled()
  })

  it('quien sólo tenía SMS ve que no se manda y lo puede quitar', async () => {
    const user = await abrir(savedSettings({ reminders: { channels: ['SMS'] } }))
    expect(screen.getByText('settings.reminders.smsNotSent')).toBeVisible()
    await user.click(canal(/Email/))
    expect(screen.queryByText('settings.reminders.smsNotSent')).toBeNull()
    await user.click(canal(/SMS/))
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(updateSettings.mock.calls[0][1].reminders?.channels).toEqual(['EMAIL'])
  })

  it('el cupo en línea ya no ofrece 0 %', async () => {
    await abrir()
    const opciones = within(select('settings.pacing.onlineCapacity')).getAllByRole('option')
    expect(opciones.map(o => o.textContent)).not.toContain('0%')
  })
})

describe('lista de espera (D12)', () => {
  it('no enseña cuánto tiempo tiene el cliente para responder', async () => {
    await abrir()
    expect(select('settings.waitlist.maxSize')).toBeVisible()
    expect(screen.queryByText('settings.waitlist.notifyWindow')).toBeNull()
  })

  it('los textos dicen que avisa el equipo', () => {
    for (const idioma of [es, en]) {
      const textos = [...Object.values(idioma.settings.waitlist), idioma.settings.settingsTour.waitlist.description].join(' ')
      expect(textos).not.toMatch(/serán notificados|se les notifica|para responder|be notified|get notified|to respond/i)
    }
    expect(es.settings.waitlist.enabledTooltip).toContain('tu equipo le avisa')
  })
})

it('un recordatorio guardado que no es de los de siempre se ve y se puede quitar', async () => {
  const user = await abrir(savedSettings({ reminders: { enabled: true, channels: ['EMAIL'], minutesBefore: [4320, 1440] } }))
  await user.click(screen.getByRole('button', { name: '3 días antes', pressed: true }))
  await guardar(user)
  await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
  expect(updateSettings.mock.calls[0][1].reminders).toMatchObject({ minutesBefore: [1440] })
})
