/** hz:d3f49dab:D1: «Calendario en la caja» es de la sucursal. Se manda sólo si el dueño lo movió: si no, quedaría «decidido» sin que nadie lo decidiera. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { beforeEach, expect, it, vi } from 'vitest'
import reservationsEs from '@/locales/es/reservations.json'
import reservationService from '@/services/reservation.service'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const red = vi.hoisted(() => ({ t: (k: string) => k }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))
vi.mock('@/components/ui/select', () => import('./reservationSettingsSelectShim'))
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

const textos = i18next.createInstance()
void textos.init({
  lng: 'es',
  initAsync: false,
  interpolation: { escapeValue: false },
  resources: { es: { reservations: reservationsEs } },
})
red.t = textos.getFixedT('es', 'reservations') as typeof red.t

const FILA = 'Calendario en la caja'

async function abrir(calendarInPos: boolean | undefined) {
  vi.mocked(reservationService.getSettings).mockResolvedValue({ ...savedSettings(), calendarInPos })
  vi.mocked(reservationService.updateSettings).mockResolvedValue(undefined as never)
  renderSettings([`${SETTINGS_PATH}#general`])
  await screen.findByText('Confirmar automáticamente')
}
const interruptor = (nombre: string) => {
  let fila: HTMLElement | null = screen.getByText(nombre)
  while (fila && !within(fila).queryByRole('switch')) fila = fila.parentElement
  return within(fila!).getByRole('switch')
}
const guardar = async () => {
  await userEvent.click(screen.getByRole('button', { name: /guardar/i }))
  await waitFor(() => expect(reservationService.updateSettings).toHaveBeenCalled())
  return vi.mocked(reservationService.updateSettings).mock.calls[0][1]
}

beforeEach(() => vi.clearAllMocks())

it('enseña lo que hoy ven las cajas y manda lo que el dueño elige', async () => {
  await abrir(true)
  expect(interruptor(FILA)).toBeChecked()
  await userEvent.click(interruptor(FILA))
  expect(await guardar()).toMatchObject({ calendarInPos: false })
})

it('si cambió otra cosa, el Calendario no viaja', async () => {
  await abrir(true)
  await userEvent.click(interruptor('Confirmar automáticamente'))
  expect(await guardar()).not.toHaveProperty('calendarInPos')
})

it('con un SERVIDOR de antes no sale un interruptor que no haría nada', async () => {
  await abrir(undefined)
  expect(screen.queryByText(FILA)).toBeNull()
})
