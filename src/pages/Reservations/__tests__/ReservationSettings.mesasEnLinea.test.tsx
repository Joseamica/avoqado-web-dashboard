/**
 * hz:dfe25992:D22: en línea ya no se reservan más mesas de las que hay, así que Ajustes dice cuál es el tope o por qué está apagado. Los datos de las mesas
 * vienen del SERVIDOR; el máximo, la capacidad y el profesionista, de lo que el dueño está eligiendo, sin guardar. Textos de verdad.
 */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { beforeEach, expect, it, vi } from 'vitest'
import reservationsEs from '@/locales/es/reservations.json'
import reservationService from '@/services/reservation.service'
import type { ReservationSettings } from '@/types/reservation'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const red = vi.hoisted(() => ({ t: (k: string) => k, giro: 'RESTAURANT' }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))
vi.mock('@/components/ui/select', () => import('./reservationSettingsSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venue: { type: red.giro, timezone: 'America/Mexico_City' }, fullBasePath: '/venues/x' }),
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

const TRES_MESAS = { mesas: 3, lugares: 12, sinPersonas: 0, ofreceServicios: false }
/** Abre Ajustes de un restaurante sin profesionistas ni máximo, y regresa el texto de la fila (o null si no sale). */
async function abrir(
  mesasEnLinea: ReservationSettings['mesasEnLinea'],
  { scheduling = {}, publicBooking = {} }: { scheduling?: object; publicBooking?: object } = {},
) {
  const base = savedSettings()
  vi.mocked(reservationService.getSettings).mockResolvedValue({
    ...base,
    scheduling: { ...base.scheduling, capacityMode: 'pacing', pacingMaxPerSlot: null, ...scheduling },
    publicBooking: { ...base.publicBooking, showStaffPicker: false, ...publicBooking },
    mesasEnLinea,
  })
  renderSettings([`${SETTINGS_PATH}#general`])
  await screen.findByText('Máximo por horario')
}
const fila = () => screen.queryByText('Reservas de mesa en línea')
const liga = () => screen.queryByRole('link', { name: 'Mesas y plano' })

beforeEach(() => {
  red.giro = 'RESTAURANT'
})

it('con mesas: dice cuántas son, cuántos lugares suman y dónde se cambian', async () => {
  await abrir(TRES_MESAS)
  expect(fila()).toBeVisible()
  expect(screen.getByText('El límite son tus 3 mesas (12 lugares).')).toBeVisible()
  expect(liga()).toHaveAttribute('href', '/venues/x/settings/floor-plan')
})

it('con mesas y un máximo nombra los dos: la hora se cierra con lo que se llene primero', async () => {
  await abrir(TRES_MESAS)
  expect(screen.queryByText(/^Y tu «Máximo por horario»/)).toBeNull()
  await userEvent.setup().selectOptions(screen.getByRole('combobox', { name: 'Máximo por horario' }), '2')
  expect(await screen.findByText('Y tu «Máximo por horario», que es 2: cada hora se cierra con lo que se llene primero.')).toBeVisible()
  expect(screen.getByText('El límite son tus 3 mesas (12 lugares).')).toBeVisible()
})

it('avisa de las mesas que no dicen para cuántas personas son', async () => {
  await abrir({ ...TRES_MESAS, mesas: 1, lugares: 4, sinPersonas: 2 })
  expect(screen.getByText('El límite es tu única mesa (4 lugares).')).toBeVisible()
  expect(screen.getByText('2 mesas no dicen para cuántas personas son: no cuentan.')).toBeVisible()
})

it('sin mesas está apagado, y al poner un máximo lo dice sin guardar', async () => {
  await abrir({ ...TRES_MESAS, mesas: 0, lugares: 0 })
  expect(screen.getByText('Apagadas: da de alta tus mesas o pon un «Máximo por horario».')).toBeVisible()
  expect(liga()).toBeVisible()
  await userEvent.setup().selectOptions(screen.getByRole('combobox', { name: 'Máximo por horario' }), '2')
  expect(await screen.findByText('El límite es «Máximo por horario»: todavía no das de alta tus mesas.')).toBeVisible()
})

it.each([
  [
    'tiene servicios o eventos',
    { ...TRES_MESAS, ofreceServicios: true },
    {},
    'Apagadas: tu página ofrece tus servicios y eventos, no mesas.',
  ],
  [
    'va por personal',
    TRES_MESAS,
    { scheduling: { capacityMode: 'per_staff' } },
    'Apagadas: en la pestaña Citas elegiste reservar por profesionista.',
  ],
  [
    'el cliente elige profesionista',
    TRES_MESAS,
    { publicBooking: { showStaffPicker: true } },
    'Apagadas: en la pestaña Citas elegiste reservar por profesionista.',
  ],
])('si %s, dice por qué no se reservan mesas', async (_, datos, ajustes, texto) => {
  await abrir(datos, ajustes)
  expect(screen.getByText(texto)).toBeVisible()
  expect(liga()).toBeNull()
})

it('no sale en otro giro o con un SERVIDOR que no manda el dato, ni con la reserva en línea apagada', async () => {
  await abrir(undefined)
  expect(fila()).toBeNull()
})
it('no sale con la reserva en línea apagada', async () => {
  await abrir(TRES_MESAS, { publicBooking: { enabled: false } })
  await waitFor(() => expect(fila()).toBeNull())
})

it('la ayuda de «Capacidad online» aclara que no cambia las mesas, sólo en comida', () => {
  expect(reservationsEs.settings.pacing.onlineCapacityHelpTables).toMatch(/ni cuántas mesas se pueden reservar\.$/)
  expect(reservationsEs.settings.pacing.onlineCapacityHelp).not.toMatch(/mesa/)
})
