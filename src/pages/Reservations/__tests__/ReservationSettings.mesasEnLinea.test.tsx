/**
 * hz:dfe25992:D22: en línea ya no se reservan más mesas de las que hay, así que Ajustes dice cuál es el tope o por qué está apagado. Los datos de las mesas
 * vienen del SERVIDOR; el máximo, la capacidad y el profesionista, de lo que el dueño está eligiendo, sin guardar. Textos de verdad.
 */
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18next from 'i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import reservationsEs from '@/locales/es/reservations.json'
import reservationService from '@/services/reservation.service'
import type { ReservationSettings } from '@/types/reservation'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const red = vi.hoisted(() => ({ t: (k: string) => k, giro: 'RESTAURANT', venueId: 'v1' }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))
vi.mock('@/components/ui/select', () => import('./reservationSettingsSelectShim'))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: red.venueId, venue: { type: red.giro, timezone: 'America/Mexico_City' }, fullBasePath: '/venues/x' }),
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
  await act(async () => {}) // el texto sale un pintado antes que los valores del formulario
}
const fila = () => screen.queryByText('Reservas de mesa en línea')
const liga = () => screen.queryByRole('link', { name: 'Mesas y plano' })

beforeEach(() => {
  red.giro = 'RESTAURANT'
  red.venueId = 'v1'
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
  expect(screen.queryByText(/^Horario de tu negocio/)).toBeNull()
  await userEvent.setup().selectOptions(screen.getByRole('combobox', { name: 'Máximo por horario' }), '2')
  expect(await screen.findByText('El límite es «Máximo por horario»: todavía no das de alta tus mesas.')).toBeVisible()
})

it.each([
  [
    'tiene servicios o eventos',
    { ...TRES_MESAS, ofreceServicios: true },
    {},
    'Apagadas: tu página ofrece tus servicios y clases, no mesas.',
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

describe('Duración de la mesa', () => {
  const duracion = () => screen.queryByRole('combobox', { name: 'Duración de la mesa' })
  const guardar = async (user: ReturnType<typeof userEvent.setup>) => {
    vi.mocked(reservationService.updateSettings).mockClear()
    await user.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(reservationService.updateSettings).toHaveBeenCalled())
    return vi.mocked(reservationService.updateSettings).mock.calls[0][1].scheduling
  }

  it.each([
    ['de fábrica es automática y el dueño pone minutos fijos', null, '__none__', '150', 150],
    ['quien tiene minutos fijos puede regresar a automática', 90, '90', '__none__', null],
  ])('%s', async (_, guardada, seVe, elige, manda) => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: guardada } })
    const user = userEvent.setup()
    expect(duracion()).toHaveValue(seVe)
    await user.selectOptions(duracion()!, elige)
    expect(await guardar(user)).toMatchObject({ tableDurationMin: manda })
  })

  it('la ayuda dice cuánto es «automática», hasta qué hora se llega y que al equipo le cuenta igual', () => {
    const ayuda = reservationsEs.settings.tables.durationHelp
    expect(ayuda).toMatch(/2 horas hasta 4 personas, 2 horas y media hasta 6 y 3 horas de 7 en adelante/)
    expect(ayuda).toMatch(/hasta una hora antes de que cierres/)
    expect(ayuda).toMatch(/si la mesa dura menos/) // el asistente deja ponerle desde 15 minutos
    expect(ayuda).toMatch(/tu equipo/)
  })

  it('no sale, ni se manda, si no recibe mesas en línea o el SERVIDOR todavía no la conoce', async () => {
    await abrir({ ...TRES_MESAS, ofreceServicios: true })
    expect(duracion()).toBeNull()
  })
  // Otra persona pudo cambiarla mientras esta pantalla seguía abierta.
  it('si no la tocó, guardar otro ajuste no la manda', async () => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: 90 } })
    const user = userEvent.setup()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '60')
    expect(await guardar(user)).not.toHaveProperty('tableDurationMin')
  })
  // Los Ajustes se vuelven a leer después de guardar: con esa lectura lenta o fallida, regresar al valor de antes no era «un cambio».
  it('guarda 120 y, sin que la pantalla se haya vuelto a leer, regresa a 90: también se manda', async () => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: 90 } })
    vi.mocked(reservationService.getSettings).mockRejectedValue(new Error('sin red'))
    vi.mocked(reservationService.updateSettings).mockResolvedValue({} as never)
    const user = userEvent.setup()
    await user.selectOptions(duracion()!, '120')
    expect(await guardar(user)).toMatchObject({ tableDurationMin: 120 })
    await waitFor(() => expect(duracion()).toBeEnabled())
    await user.selectOptions(duracion()!, '90')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '60')
    expect(await guardar(user)).toMatchObject({ tableDurationMin: 90, minNoticeMin: 60 })
  })
  // La respuesta se perdió: el 120 pudo quedar guardado aunque la pantalla diga «Error».
  it.each([
    ['', false],
    [' junto con otro ajuste', true],
  ])('guardar 120 falla, regresa a 90 y guarda%s: manda el 90', async (_, conOtro) => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: 90 } })
    vi.mocked(reservationService.updateSettings)
      .mockRejectedValueOnce(new Error('sin respuesta'))
      .mockResolvedValue({} as never)
    const user = userEvent.setup()
    await user.selectOptions(duracion()!, '120')
    await user.click(screen.getByRole('button', { name: 'Guardar Cambios' }))
    await waitFor(() => expect(vi.mocked(reservationService.updateSettings).mock.settledResults[0]?.type).toBe('rejected'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeEnabled())
    await user.selectOptions(duracion()!, '90')
    if (conOtro) await user.selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '60')
    expect(await guardar(user)).toMatchObject({ tableDurationMin: 90 })
  })
  // Después de guardar, los Ajustes se vuelven a leer. Si esa lectura tarda, no pisa lo que el dueño ya está cambiando otra vez.
  it('guarda 120, elige 90 mientras se vuelve a leer, y llega la lectura: se queda 90, se puede guardar y se manda', async () => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: 90 } })
    const antes = await vi.mocked(reservationService.getSettings).mock.results[0].value
    let llega!: (s: ReservationSettings) => void
    vi.mocked(reservationService.getSettings).mockReturnValue(new Promise(r => (llega = r)))
    vi.mocked(reservationService.updateSettings).mockResolvedValue({} as never)
    const user = userEvent.setup()
    await user.selectOptions(duracion()!, '120')
    await guardar(user)
    await waitFor(() => expect(duracion()).toBeEnabled())
    await user.selectOptions(duracion()!, '90')
    // Mientras tanto, otra persona cambió el aviso mínimo: eso sí se ve.
    await act(async () => llega({ ...antes, scheduling: { ...antes.scheduling, tableDurationMin: 120, minNoticeMin: 60 } }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Aviso mínimo' })).toHaveValue('60'))
    expect(duracion()).toHaveValue('90')
    expect(await guardar(user)).toMatchObject({ tableDurationMin: 90, minNoticeMin: 60 })
  })
  // Se perdió la respuesta de los 120, vuelve a la pestaña (se lee otra vez) y mientras los regresa a los 90 de antes: 90 es lo que eligió.
  it('se perdió la respuesta de 120, la regresa a 90 mientras se lee otra vez, y llega 120: se queda 90 y se manda', async () => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: 90 } })
    const antes = await vi.mocked(reservationService.getSettings).mock.results[0].value
    vi.mocked(reservationService.updateSettings)
      .mockRejectedValueOnce(new Error('se perdió la respuesta'))
      .mockResolvedValue({} as never)
    const user = userEvent.setup()
    await user.selectOptions(duracion()!, '120')
    await guardar(user)
    await waitFor(() => expect(duracion()).toBeEnabled())
    let llega!: (s: ReservationSettings) => void
    vi.mocked(reservationService.getSettings).mockReturnValue(new Promise(r => (llega = r)))
    await act(async () => void window.dispatchEvent(new Event('visibilitychange')))
    await user.selectOptions(duracion()!, '90')
    await act(async () => llega({ ...antes, scheduling: { ...antes.scheduling, tableDurationMin: 120, noShowGraceMin: 45 } }))
    await waitFor(() => expect(vi.mocked(reservationService.getSettings).mock.calls.length).toBeGreaterThan(1))
    expect(duracion()).toHaveValue('90')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '60')
    expect(await guardar(user)).toMatchObject({ tableDurationMin: 90, minNoticeMin: 60, noShowGraceMin: 45 })
  })
  it('lo que estaba cambiando en un negocio no se pasa al otro al cambiar de sucursal', async () => {
    await abrir(TRES_MESAS, { scheduling: { tableDurationMin: 90 } })
    const user = userEvent.setup()
    await user.selectOptions(duracion()!, '120')
    red.venueId = 'v2'
    await user.selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '60') // vuelve a pintar, ya en la otra sucursal
    await waitFor(() => expect(reservationService.getSettings).toHaveBeenLastCalledWith('v2'))
    await waitFor(() => expect(duracion()).toHaveValue('90'))
    expect(screen.getByRole('button', { name: 'Guardar Cambios' })).toBeDisabled()
  })
  it('… con un SERVIDOR de antes, guardar no manda el campo', async () => {
    await abrir(undefined)
    const user = userEvent.setup()
    expect(duracion()).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '60')
    expect(await guardar(user)).not.toHaveProperty('tableDurationMin')
  })
})

it('enseña el horario del negocio, juntos los días iguales, y dónde se cambia', async () => {
  await abrir(TRES_MESAS)
  expect(screen.getByText('Horario de tu negocio: lunes a viernes 09:00–18:00 · sábado y domingo cerrado.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Cambiar horario' })).toHaveAttribute('href', '/venues/x/reservations/calendar')
})

it('avisa que la página sólo sabe de quien llega sin reservar si abren su cuenta, hasta que el aviso mínimo es de 2 horas', async () => {
  const aviso = () => screen.queryByText(/^Abre la cuenta de quien llega sin reservar/)
  await abrir(TRES_MESAS, { scheduling: { minNoticeMin: 60 } })
  expect(aviso()).toBeVisible()
  await userEvent.setup().selectOptions(screen.getByRole('combobox', { name: 'Aviso mínimo' }), '120')
  await waitFor(() => expect(aviso()).toBeNull())
})
