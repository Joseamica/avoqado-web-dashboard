/**
 * hz:15ec4b14:D14: quien ya recibía citas no podía prender «Personal disponible»: el SERVIDOR pedía asignar las que venían y el panel no tenía
 * con qué. Ahora la ficha de la cita deja poner o cambiar a quien la atiende, y Ajustes enseña lo que falta y lo resuelve ahí mismo.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import reservationService from '@/services/reservation.service'
import { PersonaDeLaCita } from '../components/PersonaDeLaCita'
import { ReservationStaffConfiguration } from '../components/ReservationStaffConfiguration'
import { panel, renderSettings, savedSettings, SETTINGS_PATH } from './reservationSettingsHarness'

const m = vi.hoisted(() => ({ toast: vi.fn(), permisos: new Set<string>() }))
// Los textos reales: aquí importa lo que lee la dueña.
vi.mock('react-i18next', async () => {
  const [reservas, comun] = await Promise.all([import('@/locales/es/reservations.json'), import('@/locales/es/common.json')])
  const busca = (textos: unknown, k: string) =>
    k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown> | undefined)?.[p], textos) as string | undefined
  const arma =
    (textos: unknown) =>
    (k: string, o: Record<string, unknown> = {}) => {
      const v = busca(textos, 'count' in o ? `${k}_${o.count === 1 ? 'one' : 'other'}` : k) ?? busca(textos, k)
      return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, x) => String(o[x])) : k
    }
  const porEspacio = { reservations: arma(reservas.default), comun: arma(comun.default) }
  return {
    useTranslation: (ns?: string) => ({ t: ns === 'reservations' ? porEspacio.reservations : porEspacio.comun, i18n: { language: 'es' } }),
  }
})
vi.mock('@/components/ui/select', () => import('./reservationSettingsSelectShim'))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/test' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => m.permisos.has(p), role: 'OWNER', isLoading: false }) }))
vi.mock('@/utils/datetime', async importOriginal => ({
  ...(await importOriginal<typeof import('@/utils/datetime')>()),
  useVenueDateTime: () => ({ formatDate: (d: string) => d.slice(0, 10), formatTime: (d: string) => d.slice(11, 16), venueTimezone: 'UTC' }),
}))
vi.mock('@/services/reservation.service', () => ({
  default: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    updateReservation: vi.fn(),
    getProductStaff: vi.fn(),
    replaceProductStaff: vi.fn(),
    getStaffSchedule: vi.fn(),
  },
}))
vi.mock('@/services/team.service', () => {
  const persona = (id: string, firstName: string) => ({
    id: `sv-${id}`,
    staffId: id,
    firstName,
    lastName: 'Ruiz',
    email: `${id}@x.test`,
    active: true,
  })
  const api = { getTeamMembers: vi.fn(async () => ({ data: [persona('ana', 'Ana'), persona('bea', 'Bea')] })) }
  return { default: api, teamService: api }
})
vi.mock('@/services/menu.service', () => ({
  getProducts: vi.fn(async () => [{ id: 'masaje', name: 'Masaje', active: true, type: 'APPOINTMENTS_SERVICE' }]),
}))
vi.mock('@/services/ecommerceMerchant.service', () => ({ ecommerceMerchantAPI: { listByVenue: vi.fn(async () => []) } }))
vi.mock('@/services/googleCalendar.service', () => ({ default: { listConnections: async () => ({ connections: [] }) } }))
vi.mock('@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard', () => ({ GoogleCalendarConnectionCard: () => null }))
vi.mock('../components/GoogleCalendarDeadLetterBanner', () => ({ GoogleCalendarDeadLetterBanner: () => null }))
vi.mock('../components/GoogleCalendarPrivacySection', () => ({ GoogleCalendarPrivacySection: () => null }))
vi.setConfig({ testTimeout: 20_000 })

const api = vi.mocked(reservationService)
const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    {children}
  </QueryClientProvider>
)
const mapa = (...ids: string[]) => ({
  productId: 'masaje',
  staffVenueIds: ids.map(id => `sv-${id}`),
  staff: ids.map(id => ({ staffId: id, staffVenueId: `sv-${id}` })),
  explicit: ids.length > 0,
})
const ajustes = (capacityMode: 'pacing' | 'per_staff', extra: object = {}) => {
  const s = savedSettings()
  return {
    ...s,
    scheduling: { ...s.scheduling, capacityMode },
    publicBooking: { ...s.publicBooking, showStaffPicker: false },
    ...extra,
  } as never
}
const rechazo = (status: number, data: object) => Object.assign(new Error('x'), { response: { status, data } })
const elegir = (quien: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Personal asignado' }), { target: { value: quien } })

beforeEach(() => {
  vi.clearAllMocks()
  m.permisos = new Set(['reservations:configure', 'reservations:update', 'teams:read', 'menu:read', 'menu:update'])
  api.getSettings.mockResolvedValue(ajustes('pacing'))
  api.getProductStaff.mockResolvedValue(mapa('ana'))
  api.updateReservation.mockResolvedValue({} as never)
})

describe('la ficha de la cita', () => {
  const pintar = (extra: Partial<Parameters<typeof PersonaDeLaCita>[0]> = {}) =>
    render(
      <PersonaDeLaCita venueId="v1" cita={{ id: 'r1', productId: 'masaje' }} cliente="Laura" persona={null} puedeCambiar {...extra} />,
      {
        wrapper: envolver,
      },
    )
  const abrir = async (boton = 'Asignar quién atiende a Laura') => {
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await screen.findByRole('combobox', { name: 'Personal asignado' })
  }

  it('🔴 sin nadie lo dice y deja ponerlo: manda sólo a la persona, sin tocar la hora', async () => {
    pintar()
    expect(screen.getByText('Sin asignar')).toBeVisible()
    await abrir()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    elegir('bea') // por cupo, como al crear la cita, puede cualquiera
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: Bea Ruiz atiende a Laura' }))
    expect(api.updateReservation.mock.calls).toEqual([['v1', 'r1', { assignedStaffId: 'bea' }]])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('🔴 dos toques seguidos mandan uno', async () => {
    pintar()
    await abrir()
    elegir('ana')
    const guardar = screen.getByRole('button', { name: 'Guardar' })
    guardar.click()
    guardar.click()
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(api.updateReservation).toHaveBeenCalledTimes(1)
  })

  it('🔴 agendando por profesionista, quien no hace el servicio sale apagado', async () => {
    api.getSettings.mockResolvedValue(ajustes('per_staff'))
    pintar({ persona: { id: 'bea', nombre: 'Bea Ruiz' } })
    await abrir('Cambiar quién atiende a Laura')
    expect(await screen.findByRole('option', { name: 'bea' })).toBeDisabled()
    expect(screen.getByRole('option', { name: 'ana' })).toBeEnabled()
  })

  it('🔴 si ya tiene otra cita dice por qué y sigue abierta para elegir a otra; si no se supo, no afirma nada', async () => {
    pintar()
    await abrir()
    elegir('ana')
    api.updateReservation.mockRejectedValueOnce(rechazo(409, { message: 'Esa persona ya tiene otra cita a esa hora: RES-1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(m.toast.mock.calls[0]?.[0].title).toBe('Esa persona ya tiene otra cita a esa hora: RES-1'))
    expect(screen.getByRole('dialog')).toBeVisible()
    api.updateReservation.mockRejectedValueOnce(new Error('Network Error'))
    elegir('bea')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(m.toast.mock.calls[1]?.[0].title).toMatch(/^No supimos si el cambio quedó/))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sin permiso se ve quién la atiende, sin botón', () => {
    pintar({ puedeCambiar: false, persona: { id: 'ana', nombre: 'Ana Ruiz' } })
    expect(screen.getByText('Ana Ruiz')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('Ajustes › Citas', () => {
  const cita = (id: string, extra: object = {}) => ({
    id,
    confirmationCode: `RES-${id}`,
    status: 'CONFIRMED',
    startsAt: '2027-01-04T16:00:00.000Z',
    productId: 'masaje',
    serviceName: 'Masaje',
    customerName: `Clienta ${id}`,
    ...extra,
  })
  const prender = async () => {
    renderSettings([`${SETTINGS_PATH}#citas`])
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(within(panel('citas')).getAllByRole('combobox')[0], { target: { value: 'per_staff' } })
  }
  const guardar = () => fireEvent.click(screen.getAllByRole('button', { name: /^Guardar cambios$/i })[0])

  it('🔴 al elegir «Personal disponible» dice, antes de guardar, qué servicios no atiende nadie; por cupo no', async () => {
    api.getSettings.mockResolvedValue(ajustes('pacing', { servicesWithoutStaff: [{ id: 'facial', name: 'Facial' }] }))
    renderSettings([`${SETTINGS_PATH}#citas`])
    await screen.findByText('Profesionistas por servicio')
    expect(screen.queryByText(/Falta decir quién atiende/)).toBeNull()
    fireEvent.change(within(panel('citas')).getAllByRole('combobox')[0], { target: { value: 'per_staff' } })
    expect(screen.getByText(/^Falta decir quién atiende: Facial\. /)).toBeVisible()
  })

  it('🔴 las citas que frenan salen en lista, se asignan ahí mismo y se vuelve a guardar sin perder lo elegido', async () => {
    api.updateSettings.mockRejectedValueOnce(
      rechazo(409, {
        code: 'APPOINTMENTS_WITHOUT_STAFF',
        message: 'Hay 2 citas próximas sin nadie asignado.',
        details: { total: 2, reservations: [cita('A'), cita('B', { status: 'CHECKED_IN' })] },
      }),
    )
    await prender()
    guardar()
    const aviso = await screen.findByText('Falta decir quién atiende 2 citas próximas. Asígnalas aquí y vuelve a guardar.')
    const lista = aviso.closest('[role="alert"]') as HTMLElement
    expect(within(lista).getByText('2027-01-04 16:00 · Clienta A · Masaje')).toBeVisible()
    expect(within(lista).getByText('Ya llegó: podrás guardar cuando termine su cita.')).toBeVisible()
    fireEvent.click(within(lista).getByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
    await screen.findByRole('combobox', { name: 'Personal asignado' })
    expect(await screen.findByRole('option', { name: 'bea' })).toBeDisabled()
    elegir('ana')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    expect(await within(lista).findByText('Ana Ruiz')).toBeVisible()
    expect(within(lista).getByText(/quién atiende 1 cita próxima/)).toBeVisible()

    api.updateSettings.mockResolvedValueOnce({} as never)
    guardar()
    await waitFor(() => expect(api.updateSettings).toHaveBeenCalledTimes(2))
    expect(api.updateSettings.mock.calls[1][1]).toMatchObject({ scheduling: { capacityMode: 'per_staff' } })
    await waitFor(() => expect(screen.queryByText(/quién atiende 1 cita próxima/)).toBeNull())
  })

  it('🔴 un servicio que no atiende nadie se abre con la lista y nadie marcado, y no se puede guardar así', async () => {
    api.getProductStaff.mockResolvedValue(mapa())
    api.replaceProductStaff.mockResolvedValue(mapa('ana') as never)
    render(<ReservationStaffConfiguration venueId="v1" venueHours={null} />, { wrapper: envolver })
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    const ana = await screen.findByRole('checkbox', { name: 'Ana Ruiz' })
    expect(ana).not.toBeChecked()
    expect(screen.queryByText(/Lo atiende todo tu equipo/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Guardar asignación' })).toBeDisabled()
    fireEvent.click(ana)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar asignación' }))
    await waitFor(() => expect(api.replaceProductStaff).toHaveBeenCalledWith('v1', 'masaje', ['sv-ana']))
  })
})
