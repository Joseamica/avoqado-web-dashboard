/**
 * Configuración de Reservaciones no promete lo que no pasa (hz:0ce0cab8):
 * - D12: la lista de espera la lleva el equipo; nadie manda el aviso solo.
 * - D13: SMS todavía no se manda y «0 %» no se puede guardar.
 * - D14: un depósito sin monto ni porcentaje no cobra nada, así que no se deja prender así.
 * - hz:0adff0ce:D10: sin canal o sin tiempo no sale ningún recordatorio; la pantalla enseña lo guardado y lo dice.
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
  useAccess: () => ({
    can: (permission: string) => permission === 'reservations:configure' || grants.list.includes(permission),
    isLoading: false,
  }),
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
  // El título sale un instante antes de que el formulario se llene: 75 es lo guardado y 100 lo de fábrica (hz:8095744c:D11).
  await waitFor(() => expect(select('settings.pacing.onlineCapacity')).toHaveValue('75'))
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
    expect(await screen.findByText('settings.deposits.amountRequired')).toBeVisible() // el formulario se llena un instante después del título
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

describe('recordatorios sin canal o sin tiempo (hz:0adff0ce:D10)', () => {
  const CANALES = 'settings.reminders.channels'
  const TIEMPOS = 'settings.reminders.whenToSend'
  const FALTA_CANAL = 'settings.reminders.channelRequired'
  const FALTA_TIEMPO = 'settings.reminders.timeRequired'
  const grupo = (nombre: string) => screen.getByRole('group', { name: nombre })
  const prendidos = (nombre: string) =>
    within(grupo(nombre))
      .queryAllByRole('button', { pressed: true })
      .map(b => b.textContent)
  const avisoDe = (nombre: string) => within(grupo(nombre).parentElement!).queryByRole('alert')?.textContent ?? null
  const interruptor = () => within(document.querySelector<HTMLElement>('[data-tour=reservation-settings-reminders]')!).getByRole('switch')
  const mandado = () => updateSettings.mock.calls[0][1].reminders
  const fabrica = { enabled: true, channels: ['EMAIL'], minutesBefore: [1440, 120] }

  it.each([
    { falta: 'canales', reminders: { ...fabrica, channels: [] }, vacio: CANALES, lleno: TIEMPOS, aviso: FALTA_CANAL },
    { falta: 'tiempos', reminders: { ...fabrica, minutesBefore: [] }, vacio: TIEMPOS, lleno: CANALES, aviso: FALTA_TIEMPO },
  ])('sin $falta guardados: ningún botón prendido, lo dice, y deja guardar otra cosa sin cambiarlos', async caso => {
    const user = await abrir(savedSettings({ reminders: caso.reminders }))
    expect(prendidos(caso.vacio)).toEqual([])
    expect(avisoDe(caso.vacio)).toBe(caso.aviso)
    expect(prendidos(caso.lleno)).not.toEqual([])
    expect(avisoDe(caso.lleno)).toBeNull()

    await user.selectOptions(select('settings.scheduling.minNotice'), '240')
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(mandado()).toEqual(caso.reminders)
  })

  it.each([
    { campo: 'canales', grupoVaciado: CANALES, aviso: FALTA_CANAL },
    { campo: 'tiempos', grupoVaciado: TIEMPOS, aviso: FALTA_TIEMPO },
  ])('el dueño quita todos los $campo: no guarda, lleva a General y lo dice; al elegir uno ya guarda', async caso => {
    const user = await abrir(savedSettings({ reminders: fabrica }))
    for (const boton of within(grupo(caso.grupoVaciado)).getAllByRole('button', { pressed: true })) await user.click(boton)
    await user.click(screen.getByRole('tab', { name: /settings.tabs.classes/ }))
    await guardar(user)

    await waitFor(() => expect(avisar).toHaveBeenCalledWith(expect.objectContaining({ description: caso.aviso })))
    expect(updateSettings).not.toHaveBeenCalled()
    expect(screen.getByTestId('location')).toHaveTextContent('#general')
    expect(avisoDe(caso.grupoVaciado)).toBe(caso.aviso)

    // El último (WhatsApp, 1 semana antes): volver a lo guardado deja «Guardar» apagado.
    const botones = within(grupo(caso.grupoVaciado)).getAllByRole('button')
    await user.click(botones[botones.length - 1])
    expect(avisoDe(caso.grupoVaciado)).toBeNull()
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
  })

  it('quien ya no tenía canal tampoco puede quitar los tiempos sin que se le diga', async () => {
    const user = await abrir(savedSettings({ reminders: { ...fabrica, channels: [], minutesBefore: [120] } }))
    await user.click(within(grupo(TIEMPOS)).getByRole('button', { pressed: true }))
    await guardar(user)
    await waitFor(() => expect(avisar).toHaveBeenCalledWith(expect.objectContaining({ description: FALTA_TIEMPO })))
    expect(updateSettings).not.toHaveBeenCalled()
  })

  it('al apagarlos guarda y conserva lo elegido', async () => {
    const user = await abrir(savedSettings({ reminders: { enabled: true, channels: ['WHATSAPP'], minutesBefore: [4320, 60] } }))
    await user.click(interruptor())
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(mandado()).toEqual({ enabled: false, channels: ['WHATSAPP'], minutesBefore: [4320, 60] })
  })

  it('apagados y vacíos: no estorba al guardar otra cosa; al prenderlos pide elegir', async () => {
    const user = await abrir(savedSettings({ reminders: { enabled: false, channels: [], minutesBefore: [] } }))
    expect(screen.queryByText(FALTA_CANAL)).toBeNull()
    await user.selectOptions(select('settings.scheduling.minNotice'), '240')
    await guardar(user)
    await waitFor(() => expect(updateSettings).toHaveBeenCalledTimes(1))
    expect(mandado()).toEqual({ enabled: false, channels: [], minutesBefore: [] })

    await user.click(interruptor())
    expect([avisoDe(CANALES), avisoDe(TIEMPOS)]).toEqual([FALTA_CANAL, FALTA_TIEMPO])
    await guardar(user)
    await waitFor(() => expect(avisar).toHaveBeenCalledWith(expect.objectContaining({ description: FALTA_CANAL })))
    expect(updateSettings).toHaveBeenCalledTimes(1)
  })
})
