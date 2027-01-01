/**
 * hz:15ec4b14:D14: quien ya recibía citas no podía prender «Personal disponible»: el SERVIDOR pedía asignar las que venían y el panel no tenía
 * con qué. Ahora la ficha de la cita deja poner o cambiar a quien la atiende, y Ajustes enseña lo que falta y lo resuelve ahí mismo.
 */
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getProducts } from '@/services/menu.service'
import reservationService from '@/services/reservation.service'
import { PersonaDeLaCita, puedeAsignarPersona, usePuedeAsignarPersona } from '../components/PersonaDeLaCita'
import { ReservationStaffConfiguration } from '../components/ReservationStaffConfiguration'
import { createDefaultWeeklySchedule } from '../staff-schedule-editor-model'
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
    getReservation: vi.fn(),
    updateReservation: vi.fn(),
    getProductStaff: vi.fn(),
    replaceProductStaff: vi.fn(),
    getStaffSchedule: vi.fn(),
    replaceStaffSchedule: vi.fn(),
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
  // Bea viene en la segunda página: el SERVIDOR da 100 por página.
  const api = {
    getTeamMembers: vi.fn(async (_v: string, page: number) => ({
      data: page === 1 ? [persona('ana', 'Ana')] : [persona('bea', 'Bea')],
      meta: { totalPages: 2 },
    })),
  }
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
/** Quién hace el servicio, en el SERVIDOR: guardar lo cambia y leer lo devuelve, como él. */
const enElServidor = (...ids: string[]) => {
  let queda = mapa(...ids)
  api.getProductStaff.mockImplementation(async () => queda as never)
  api.replaceProductStaff.mockImplementation(async (_v, _p, x) => (queda = mapa(...x.map(id => id.slice(3)))) as never)
}
const ajustes = (capacityMode: 'pacing' | 'per_staff', extra: object = {}) => {
  const s = savedSettings()
  return {
    ...s,
    scheduling: { ...s.scheduling, capacityMode },
    publicBooking: { ...s.publicBooking, showStaffPicker: false },
    ...extra,
  } as never
}
/** La cita en el SERVIDOR; `updateReservation` la cambia, como él. */
let enServidor: Record<string, unknown>
const rechazo = (status: number, data: object) => Object.assign(new Error('x'), { response: { status, data } })
const elegir = (quien: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Personal asignado' }), { target: { value: quien } })

beforeEach(() => {
  vi.clearAllMocks()
  m.permisos = new Set(['reservations:configure', 'reservations:update', 'teams:read', 'menu:read', 'menu:update'])
  api.getSettings.mockResolvedValue(ajustes('pacing'))
  api.getProductStaff.mockResolvedValue(mapa('ana'))
  enServidor = {
    startsAt: '2027-01-04T16:00:00.000Z',
    status: 'CONFIRMED',
    assignedStaffId: null,
    assignedStaff: null,
    productId: 'masaje',
  }
  api.getReservation.mockImplementation(
    async (_v, id) => ({ id, guestName: id === 'r1' ? 'Laura' : `Clienta ${id}`, ...enServidor }) as never,
  )
  api.updateReservation.mockImplementation(async (_v, _id, { assignedStaffId: id }) => {
    enServidor = { ...enServidor, assignedStaffId: id, assignedStaff: { id, firstName: id === 'ana' ? 'Ana' : 'Bea', lastName: 'Ruiz' } }
    return {} as never
  })
})

describe('la ficha de la cita', () => {
  const pintar = (extra: Partial<Parameters<typeof PersonaDeLaCita>[0]> = {}) =>
    render(<PersonaDeLaCita venueId="v1" cita={{ id: 'r1' }} cliente="Laura" persona={null} puedeCambiar {...extra} />, {
      wrapper: envolver,
    })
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
    expect(api.updateReservation.mock.calls).toEqual([
      [
        'v1',
        'r1',
        { assignedStaffId: 'bea', expectedStartsAt: '2027-01-04T16:00:00.000Z', expectedStaffId: null, expectedProductIds: ['masaje'] },
      ],
    ])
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
    enServidor.assignedStaffId = 'bea'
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

  it('🔴 si otra persona ya la movió y le puso a alguien, no la pisa: enseña cómo quedó', async () => {
    pintar()
    await abrir()
    elegir('bea')
    api.updateReservation.mockRejectedValueOnce(
      rechazo(409, { code: 'APPOINTMENT_CHANGED', message: 'Alguien acaba de cambiar esta cita.' }),
    )
    Object.assign(enServidor, { startsAt: '2027-01-04T18:00:00.000Z', assignedStaffId: 'ana' })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('2027-01-04 18:00')).toBeVisible()
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Personal asignado' })).toHaveValue('ana'))
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  it('🔴 si la ventana relee la cita sola mientras se elige, sigue contando la que se vio: no pisa a quien otra persona acaba de poner', async () => {
    pintar()
    await abrir()
    elegir('bea')
    Object.assign(enServidor, { assignedStaffId: 'otra', productIds: ['facial'] })
    const leidas = api.getReservation.mock.calls.length
    fireEvent(document, new Event('visibilitychange')) // vuelve a la pestaña
    window.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(api.getReservation.mock.calls.length).toBeGreaterThan(leidas))
    elegir('ana') // cambia de opinión: la ventana nunca le enseñó que ya había alguien
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(api.updateReservation).toHaveBeenCalled())
    expect(api.updateReservation.mock.calls[0][2]).toMatchObject({
      assignedStaffId: 'ana',
      expectedStaffId: null,
      expectedProductIds: ['masaje'],
    })
  })

  it('🔴 quién hace el servicio se lee al abrir, y si la elegida ya no lo hace no deja guardar', async () => {
    api.getSettings.mockResolvedValue(ajustes('per_staff'))
    api.getProductStaff.mockResolvedValue(mapa('ana', 'bea'))
    pintar()
    await abrir()
    elegir('bea')
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled()
    api.getProductStaff.mockResolvedValue(mapa('ana'))
    window.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(screen.getByRole('option', { name: 'bea' })).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await abrir()
    expect(screen.getByRole('option', { name: 'bea' })).toBeDisabled()
  })

  it('🔴 con dos servicios sólo se puede elegir a quien hace los dos; uno apagado, o que no es de citas, no estorba', async () => {
    api.getSettings.mockResolvedValue(ajustes('per_staff'))
    enServidor.productIds = ['masaje', 'facial']
    api.getProductStaff.mockImplementation(async (_v, id) => (id === 'masaje' ? mapa('ana', 'bea') : mapa('bea')) as never)
    const { unmount } = pintar()
    await abrir()
    expect(screen.getByRole('option', { name: 'ana' })).toBeDisabled()
    expect(screen.getByRole('option', { name: 'bea' })).toBeEnabled()
    unmount()
    api.getProductStaff.mockImplementation(
      async (_v, id) => (id === 'masaje' ? mapa('ana') : { ...mapa('bea'), requiresStaff: false }) as never,
    )
    pintar()
    await abrir()
    expect(screen.getByRole('option', { name: 'ana' })).toBeEnabled()
    expect(screen.getByRole('option', { name: 'bea' })).toBeDisabled()
  })

  it('🔴 si no se pudo leer quién hace el servicio, lo dice y no deja elegir a cualquiera', async () => {
    api.getSettings.mockResolvedValue(ajustes('per_staff'))
    api.getProductStaff.mockRejectedValue(rechazo(500, {}))
    pintar()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar quién atiende a Laura' }))
    expect(await screen.findByRole('button', { name: 'Reintentar' })).toBeVisible()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
  })

  // hz:db4e970e:D1: llegó con Ana y la atendió Bea. Su cuenta nació a nombre de Ana y de ahí sale la comisión.
  describe('la clienta ya llegó', () => {
    const cuenta = { id: 'o1', orderNumber: 'RES-77', amountDueCents: 70000, paidCents: 0, isTableOrder: false }
    const llegada = (extra: object = {}) => {
      enServidor = {
        ...enServidor,
        status: 'CHECKED_IN',
        assignedStaffId: 'ana',
        assignedStaff: { id: 'ana', firstName: 'Ana', lastName: 'Ruiz' },
        unpaidOrder: cuenta,
        staffLocked: null,
        ...extra,
      }
      pintar({ persona: { id: 'ana', nombre: 'Ana Ruiz' }, yaLlego: true })
      return abrir('Cambiar quién atendió a Laura')
    }

    it('🔴 dice que su cuenta se va con la persona, y la manda sola', async () => {
      await llegada()
      expect(screen.getByRole('dialog', { name: '¿Quién atendió a Laura?' })).toBeVisible()
      expect(
        screen.getByText(
          'La cuenta RES-77 también pasa a nombre de quien elijas. Si pagas comisión a quien atiende, al cobrarla será de esa persona.',
        ),
      ).toBeVisible()
      expect(screen.queryByText(/que ya pagó/)).toBeNull()
      elegir('bea')
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: Bea Ruiz atendió a Laura' }))
      expect(api.updateReservation).toHaveBeenCalledWith('v1', 'r1', {
        assignedStaffId: 'bea',
        expectedStartsAt: '2027-01-04T16:00:00.000Z',
        expectedStaffId: 'ana',
        expectedProductIds: ['masaje'],
      })
    })

    it('🔴 con un anticipo o un abono, avisa que la comisión de lo ya pagado no cambia, también si la cita no tenía a nadie', async () => {
      await llegada({ unpaidOrder: { ...cuenta, paidCents: 30000 }, assignedStaffId: null, assignedStaff: null })
      expect(screen.getByText('La comisión de los $300.00 que ya pagó no cambia.')).toBeVisible()
    })

    it('🔴 puede ser cualquiera del equipo, aunque no esté marcada para ese servicio: ya la atendió', async () => {
      api.getSettings.mockResolvedValue(ajustes('per_staff'))
      await llegada()
      expect(screen.getByRole('option', { name: 'bea' })).toBeEnabled()
      expect(api.getProductStaff).not.toHaveBeenCalled()
    })

    it('sin cuenta (la cubre su paquete) no habla de ninguna', async () => {
      await llegada({ unpaidOrder: null })
      expect(screen.queryByText(/La cuenta/)).toBeNull()
    })

    it('🔴 la cobraron mientras la ventana se abría: lo dice y no deja guardar', async () => {
      await llegada({ unpaidOrder: null, staffLocked: { code: 'ORDER_CLOSED', orderNumber: 'RES-77' } })
      expect(screen.getByText('La cuenta RES-77 ya se cerró: quién atendió ya no se cambia.')).toBeVisible()
      elegir('bea')
      expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled()
    })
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

  it('🔴 si se pierde la respuesta, la lista la vuelve a leer y dice cómo quedó', async () => {
    api.updateSettings.mockRejectedValue(
      rechazo(409, { code: 'APPOINTMENTS_WITHOUT_STAFF', message: 'x', details: { total: 1, reservations: [cita('A')] } }),
    )
    await prender()
    guardar()
    fireEvent.click(await screen.findByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
    await screen.findByRole('combobox', { name: 'Personal asignado' })
    elegir('ana')
    const deVerdad = api.updateReservation.getMockImplementation()!
    api.updateReservation.mockImplementationOnce(async (...a) => {
      await deVerdad(...a)
      throw new Error('Network Error')
    })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Ana Ruiz')).toBeVisible()
    expect(screen.getByText('Listo: ya puedes guardar los cambios.')).toBeVisible()
  })

  it('🔴 si tampoco se puede volver a leer, no dice «Sin asignar»: dice que no se sabe, y al reintentar enseña cómo quedó', async () => {
    api.updateSettings.mockRejectedValue(
      rechazo(409, { code: 'APPOINTMENTS_WITHOUT_STAFF', message: 'x', details: { total: 1, reservations: [cita('A')] } }),
    )
    await prender()
    guardar()
    fireEvent.click(await screen.findByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
    await screen.findByRole('combobox', { name: 'Personal asignado' })
    elegir('ana')
    const [deVerdad, leer] = [api.updateReservation.getMockImplementation()!, api.getReservation.getMockImplementation()!]
    api.updateReservation.mockImplementationOnce(async (...a) => {
      await deVerdad(...a)
      throw new Error('Network Error')
    })
    api.getReservation.mockRejectedValue(new Error('Network Error'))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('No pudimos ver cómo quedó.')).toBeVisible()
    expect(screen.queryByText('Sin asignar')).toBeNull()
    expect(screen.queryByText(/Falta decir quién atiende/)).toBeNull() // el encabezado tampoco lo afirma
    expect(screen.getByText('Revisa aquí cómo quedaron las citas y vuelve a guardar.')).toBeVisible()
    let contesta!: () => void
    api.getReservation.mockImplementation(async (...a) => {
      await new Promise<void>(ok => (contesta = ok))
      return leer(...a)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    // Mientras contesta tampoco se sabe: ni «Falta decir quién atiende» ni «Sin asignar».
    await waitFor(() => expect(screen.queryByText('No pudimos ver cómo quedó.')).toBeNull())
    expect(screen.getByText('Revisa aquí cómo quedaron las citas y vuelve a guardar.')).toBeVisible()
    expect(screen.queryByText('Sin asignar')).toBeNull()
    await waitFor(() => expect(contesta).toBeDefined())
    contesta()
    expect(await screen.findByText('Ana Ruiz')).toBeVisible()
    expect(screen.getByText('Listo: ya puedes guardar los cambios.')).toBeVisible()
  })

  it('🔴 si cambia de modo un rato largo y regresa, la lista no vuelve a decir «Sin asignar» de la que ya tiene a alguien', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      api.updateSettings.mockRejectedValue(
        rechazo(409, { code: 'APPOINTMENTS_WITHOUT_STAFF', message: 'x', details: { total: 1, reservations: [cita('A')] } }),
      )
      await prender()
      guardar()
      fireEvent.click(await screen.findByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
      await screen.findByRole('combobox', { name: 'Personal asignado' })
      elegir('ana')
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
      expect(await screen.findByText('Ana Ruiz')).toBeVisible()
      const modo = (value: string) => fireEvent.change(within(panel('citas')).getAllByRole('combobox')[0], { target: { value } })
      modo('pacing')
      await act(() => vi.advanceTimersByTimeAsync(6 * 60_000))
      modo('per_staff')
      expect(await screen.findByText('Ana Ruiz')).toBeVisible()
      expect(screen.queryByText('Sin asignar')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 al cambiar a quien ya estaba, si se pierde la respuesta no sigue diciendo «Ana» ni «Listo» mientras se relee', async () => {
    api.updateSettings.mockRejectedValue(
      rechazo(409, { code: 'APPOINTMENTS_WITHOUT_STAFF', message: 'x', details: { total: 1, reservations: [cita('A')] } }),
    )
    api.getProductStaff.mockResolvedValue(mapa('ana', 'bea'))
    await prender()
    guardar()
    const asignar = async (boton: string, a: string) => {
      fireEvent.click(await screen.findByRole('button', { name: boton }))
      await screen.findByRole('combobox', { name: 'Personal asignado' })
      elegir(a)
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
    await asignar('Asignar quién atiende a Clienta A', 'ana')
    expect(await screen.findByText('Listo: ya puedes guardar los cambios.')).toBeVisible()
    const [deVerdad, leer] = [api.updateReservation.getMockImplementation()!, api.getReservation.getMockImplementation()!]
    let contesta!: () => void
    api.updateReservation.mockImplementationOnce(async (...a) => {
      await deVerdad(...a)
      api.getReservation.mockImplementation(async (...b) => {
        await new Promise<void>(ok => (contesta = ok))
        return leer(...b)
      })
      throw new Error('Network Error')
    })
    await asignar('Cambiar quién atiende a Clienta A', 'bea')
    expect(screen.queryByText('Ana Ruiz')).toBeNull()
    expect(screen.queryByText('Listo: ya puedes guardar los cambios.')).toBeNull()
    await waitFor(() => expect(contesta).toBeDefined())
    contesta()
    expect(await screen.findByText('Bea Ruiz')).toBeVisible()
    expect(screen.getByText('Listo: ya puedes guardar los cambios.')).toBeVisible()
  })

  it('🔴 ver el menú sólo hace falta donde se agenda por profesionista', () => {
    const con =
      (...tiene: string[]) =>
      (p: string) =>
        tiene.includes(p)
    expect(puedeAsignarPersona(con('reservations:update', 'teams:read'))).toBe(true)
    expect(puedeAsignarPersona(con('reservations:update', 'teams:read'), true)).toBe(false)
    expect(puedeAsignarPersona(con('reservations:update', 'teams:read', 'menu:read'), true)).toBe(true)
  })

  it.each([
    ['por cupo', 'pacing', true],
    ['por profesionista', 'per_staff', false],
  ] as const)('🔴 en la ficha, sin permiso de ver el menú y agendando %s: ¿sale «Asignar»? %s → %s', async (_n, modo, sale) => {
    m.permisos.delete('menu:read')
    api.getSettings.mockResolvedValue(ajustes(modo))
    const { result } = renderHook(() => usePuedeAsignarPersona('v1'), { wrapper: envolver })
    expect(result.current).toBe(false) // mientras no se sabe, no se ofrece
    await waitFor(() => expect(api.getSettings).toHaveBeenCalled())
    if (sale) await waitFor(() => expect(result.current).toBe(true))
    else await new Promise(ok => setTimeout(ok, 50))
    expect(result.current).toBe(sale)
  })

  it('quien sí puede ver el menú no espera a los ajustes', () => {
    expect(renderHook(() => usePuedeAsignarPersona('v1'), { wrapper: envolver }).result.current).toBe(true)
    expect(api.getSettings).not.toHaveBeenCalled()
  })

  it('🔴 abrir «Asignar» no relee ni borra lo que se está marcando en «Profesionistas por servicio», en la misma página', async () => {
    api.getProductStaff.mockResolvedValue(mapa('ana'))
    render(
      <>
        <ReservationStaffConfiguration venueId="v1" venueHours={null} />
        <PersonaDeLaCita venueId="v1" cita={{ id: 'A' }} cliente="Clienta A" persona={null} puedeCambiar prendiendo />
      </>,
      { wrapper: envolver },
    )
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bea Ruiz' }))
    api.getProductStaff.mockResolvedValue(mapa()) // otra persona lo cambió mientras tanto
    fireEvent.click(screen.getByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
    await screen.findByRole('combobox', { name: 'Personal asignado' })
    expect(screen.getByRole('checkbox', { name: 'Ana Ruiz', hidden: true })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz', hidden: true })).toBeChecked()
  })

  it('🔴 si al equipo le cambian sus ventas o entra alguien, no se borra lo que se está marcando', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <ReservationStaffConfiguration venueId="v1" venueHours={null} />
      </QueryClientProvider>,
    )
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bea Ruiz' }))
    // La página relee al equipo (al abrir «Asignar», al volver a la pestaña) y una cajera acababa de vender.
    client.setQueryData<{ data: object[] }>(['team', 'v1', 'shift-planner'], d => ({ data: d!.data.map(p => ({ ...p, totalOrders: 1 })) }))
    await act(() => new Promise(ok => setTimeout(ok, 20))) // TanStack avisa en el siguiente turno
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeChecked()
    // Ni si entra alguien al equipo.
    client.setQueryData<{ data: object[] }>(['team', 'v1', 'shift-planner'], d => ({
      data: [...d!.data, { ...d!.data[0], id: 'sv-diana', staffId: 'diana', firstName: 'Diana' }],
    }))
    expect(await screen.findByRole('checkbox', { name: 'Diana Ruiz' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeChecked()
  })

  it('🔴 si cambia lo guardado del servicio (una baja, o alguien que vuelve), lo marcado sigue y nadie se pierde al guardar', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <ReservationStaffConfiguration venueId="v1" venueHours={null} />
      </QueryClientProvider>,
    )
    await screen.findByText('Profesionistas por servicio')
    api.getProductStaff.mockResolvedValue(mapa('ana', 'carla'))
    api.replaceProductStaff.mockImplementation(async (_v, _p, ids) => mapa(...ids.map(id => id.slice(3))) as never)
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bea Ruiz' }))
    const relee = async (...ids: string[]) => {
      client.setQueryData(['reservation-product-staff', 'v1', 'masaje'], mapa(...ids))
      await act(() => new Promise(ok => setTimeout(ok, 20)))
    }
    await relee('ana') // dieron de baja a Carla
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeChecked()
    await relee('ana', 'carla') // y volvió: el equipo de esta pantalla todavía no la trae
    fireEvent.click(screen.getByRole('button', { name: 'Guardar asignación' }))
    await waitFor(() =>
      expect(api.replaceProductStaff).toHaveBeenCalledWith('v1', 'masaje', ['sv-ana', 'sv-carla', 'sv-bea'], ['sv-ana', 'sv-carla']),
    )
    // Ya guardado, manda lo guardado: si otra persona quita a Bea, se ve.
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    await relee('ana', 'carla')
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).not.toBeChecked()
  })

  it('🔴 una lectura que venía de antes no deshace lo que se acaba de guardar', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    enElServidor('ana')
    render(
      <QueryClientProvider client={client}>
        <ReservationStaffConfiguration venueId="v1" venueHours={null} />
      </QueryClientProvider>,
    )
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Bea Ruiz' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ana Ruiz' }))
    // Vuelve a la pestaña: sale una lectura que todavía trae a Ana.
    let tarde!: (v: never) => void
    api.getProductStaff.mockReturnValueOnce(new Promise(ok => (tarde = ok)))
    const leidas = api.getProductStaff.mock.calls.length
    void client.refetchQueries({ queryKey: ['reservation-product-staff'] })
    await waitFor(() => expect(api.getProductStaff.mock.calls.length).toBe(leidas + 1))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar asignación' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    await act(async () => {
      tarde(mapa('ana') as never)
      await new Promise(ok => setTimeout(ok, 20))
    })
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Ana Ruiz' })).not.toBeChecked()
  })

  const deMasaje = async (client: QueryClient) => {
    const pantalla = render(
      <QueryClientProvider client={client}>
        <ReservationStaffConfiguration venueId="v1" venueHours={null} />
      </QueryClientProvider>,
    )
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    await screen.findByRole('button', { name: /Guardar asignación|Cargando/ })
    return pantalla
  }
  const casilla = (quien: string) => screen.getByRole('checkbox', { name: `${quien} Ruiz` })
  const guardaMasaje = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar asignación' }))

  it.each(['contesta', 'se pierde la respuesta'])(
    '🔴 quien se va mientras guarda y vuelve no edita la lista de antes (%s): espera al guardado y a la relectura',
    async desenlace => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      enElServidor('ana')
      const guarda = api.replaceProductStaff.getMockImplementation()!
      let contesta!: () => void
      api.replaceProductStaff.mockImplementationOnce(async (...x) => {
        const queda = await guarda(...x)
        await new Promise<void>((ok, no) => (contesta = desenlace === 'contesta' ? ok : () => no(new Error('sin red'))))
        return queda
      })
      const antes = await deMasaje(client)
      fireEvent.click(casilla('Bea')) // cambia a Ana por Bea
      fireEvent.click(casilla('Ana'))
      guardaMasaje()
      await waitFor(() => expect(contesta).toBeDefined())
      antes.unmount() // se va a Calendario y vuelve
      let llega!: () => void
      const lee = api.getProductStaff.getMockImplementation()!
      const lento = async (...x: Parameters<typeof lee>) => {
        await new Promise<void>(ok => (llega = ok))
        return lee(...x)
      }
      api.getProductStaff.mockImplementation(lento as never)
      await deMasaje(client)
      expect(casilla('Ana')).toBeDisabled() // todavía guarda
      await act(async () => contesta())
      await waitFor(() => expect(m.toast).toHaveBeenCalled())
      expect(casilla('Ana')).toBeDisabled() // ya contestó; falta releer
      expect(screen.getByRole('button', { name: 'Guardar asignación' })).toBeDisabled()
      await act(async () => llega())
      await waitFor(() => expect(casilla('Ana')).toBeEnabled())
      expect(casilla('Bea')).toBeChecked()
      expect(casilla('Ana')).not.toBeChecked()
    },
  )

  it('🔴 si no se pudo releer después de guardar, se ve lo guardado, apagado, y «Reintentar» no trae lo que se había descartado', async () => {
    enElServidor('ana', 'bea')
    await deMasaje(new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    const limite = screen.getByRole('switch', { name: 'Limitar a profesionistas seleccionados' })
    fireEvent.click(limite)
    fireEvent.click(casilla('Bea')) // la quita, se arrepiente y deja a todo el equipo
    fireEvent.click(limite)
    api.getProductStaff.mockRejectedValueOnce(rechazo(400, {})) // de los que no se reintentan solos
    guardaMasaje()
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }))
    expect(limite).toBeDisabled()
    await waitFor(() => expect(limite).toBeEnabled())
    fireEvent.click(limite)
    expect(casilla('Bea')).toBeChecked()
    expect(casilla('Ana')).toBeChecked()
  })

  it('🔴 si la lista cambió mientras la editaba, no la pisa: lo dice, la vuelve a leer y lo marcado queda encima', async () => {
    enElServidor('ana')
    await deMasaje(new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    fireEvent.click(casilla('Bea'))
    api.replaceProductStaff.mockRejectedValueOnce(rechazo(409, { message: 'La lista de este servicio cambió mientras la editabas.' }))
    api.getProductStaff.mockResolvedValue(mapa('carla') as never) // otra persona dejó sólo a Carla
    guardaMasaje()
    await waitFor(() => expect(m.toast.mock.calls[0]?.[0].description).toBe('La lista de este servicio cambió mientras la editabas.'))
    await waitFor(() => expect(casilla('Ana')).not.toBeChecked())
    expect(casilla('Bea')).toBeChecked()
    guardaMasaje()
    await waitFor(() => expect(api.replaceProductStaff).toHaveBeenLastCalledWith('v1', 'masaje', ['sv-carla', 'sv-bea'], ['sv-carla']))
  })

  it('🔴 «todo el equipo» no quita a quien ya hace el servicio y esta pantalla todavía no conoce', async () => {
    enElServidor('ana', 'bea', 'carla') // a Carla la dieron de alta después de abrir esta pantalla
    render(<ReservationStaffConfiguration venueId="v1" venueHours={null} />, { wrapper: envolver })
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    await waitFor(() => expect(api.getProductStaff).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar asignación' }))
    await waitFor(() =>
      expect(api.replaceProductStaff).toHaveBeenCalledWith(
        'v1',
        'masaje',
        ['sv-ana', 'sv-bea', 'sv-carla'],
        ['sv-ana', 'sv-bea', 'sv-carla'],
      ),
    )
  })

  it('🔴 al volver a abrir «Asignar» no ofrece a quien ya quitaron del servicio, aunque la primera lectura conteste tarde', async () => {
    let tarde!: (v: never) => void
    api.getProductStaff.mockReturnValueOnce(new Promise(ok => (tarde = ok)))
    render(<PersonaDeLaCita venueId="v1" cita={{ id: 'A' }} cliente="Clienta A" persona={null} puedeCambiar prendiendo />, {
      wrapper: envolver,
    })
    const asignar = () => fireEvent.click(screen.getByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
    asignar()
    await waitFor(() => expect(api.getProductStaff).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    api.getProductStaff.mockResolvedValue(mapa('bea')) // la dueña lo cambió y se guardó
    asignar()
    act(() => tarde(mapa('ana') as never))
    expect(await screen.findByRole('option', { name: 'ana' })).toBeDisabled()
    expect(screen.getByRole('option', { name: 'bea' })).toBeEnabled()
  })

  it('🔴 la ventana dice el nombre que la cita tiene ahora, no el de cuando salió la lista', async () => {
    enServidor = { ...enServidor, guestName: 'Sofía' } // recepción lo corrigió
    render(<PersonaDeLaCita venueId="v1" cita={{ id: 'A' }} cliente="Laura" persona={null} puedeCambiar prendiendo />, {
      wrapper: envolver,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Asignar quién atiende a Laura' }))
    await screen.findByRole('combobox', { name: 'Personal asignado' })
    expect(screen.getByRole('dialog', { name: '¿Quién atiende a Sofía?' })).toBeVisible()
    elegir('ana')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(m.toast).toHaveBeenCalledWith({ title: 'Listo: Ana Ruiz atiende a Sofía' }))
  })

  it('🔴 dos servicios con gente, pero nadie hace los dos: lo dice así, no «no tiene profesionistas»', async () => {
    enServidor = { ...enServidor, productIds: ['masaje', 'facial'] }
    api.getProductStaff.mockImplementation(async (_v, id) => mapa(id === 'masaje' ? 'ana' : 'bea'))
    render(<PersonaDeLaCita venueId="v1" cita={{ id: 'A' }} cliente="Clienta A" persona={null} puedeCambiar prendiendo />, {
      wrapper: envolver,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Asignar quién atiende a Clienta A' }))
    expect(await screen.findByText(/^Nadie hace todos los servicios de esta cita/)).toBeVisible()
    expect(screen.queryByText(/no tiene profesionistas configurados/)).toBeNull()
  })

  it('🔴 quien no puede ver al equipo o editar reservaciones no recibe la instrucción de asignar aquí', async () => {
    api.updateSettings.mockRejectedValue(
      rechazo(409, { code: 'APPOINTMENTS_WITHOUT_STAFF', message: 'x', details: { total: 1, reservations: [cita('A')] } }),
    )
    m.permisos.delete('teams:read')
    renderSettings([`${SETTINGS_PATH}#citas`])
    fireEvent.change((await waitFor(() => within(panel('citas')).getAllByRole('combobox')))[0], { target: { value: 'per_staff' } })
    guardar()
    expect(await screen.findByText(/^Falta decir quién atiende 1 cita próxima\. Pídele a quien pueda/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Asignar/ })).toBeNull()
  })

  it('🔴 cambiar de servicio mientras se guarda no le pone a uno la gente del otro', async () => {
    vi.mocked(getProducts).mockResolvedValue([
      { id: 'masaje', name: 'Masaje', active: true, type: 'APPOINTMENTS_SERVICE' },
      { id: 'facial', name: 'Facial', active: true, type: 'APPOINTMENTS_SERVICE' },
    ] as never)
    api.getProductStaff.mockImplementation(async (_v, id) => (id === 'masaje' ? mapa('ana') : mapa('bea')) as never)
    let contesta = (_: unknown) => {}
    api.replaceProductStaff.mockImplementation(() => new Promise(ok => (contesta = ok as never)))
    render(<ReservationStaffConfiguration venueId="v1" venueHours={null} />, { wrapper: envolver })
    await screen.findByText('Profesionistas por servicio')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'masaje' } })
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Ana Ruiz' })).toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: 'Guardar asignación' }))
    // Lo que se marcara mientras guarda lo borraba la respuesta: se espera.
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeDisabled())
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'facial' } })
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeChecked())
    contesta(mapa('ana'))
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(screen.getByRole('checkbox', { name: 'Bea Ruiz' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Ana Ruiz' })).not.toBeChecked()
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
    await waitFor(() => expect(api.replaceProductStaff).toHaveBeenCalledWith('v1', 'masaje', ['sv-ana'], []))
  })

  it('🔴 si cambia el horario del negocio, no se borra el de la persona que se está poniendo', async () => {
    api.getStaffSchedule.mockResolvedValue({ weekly: null, exceptions: [] } as never)
    const abre = (open: string) => ({ ...createDefaultWeeklySchedule(), monday: { enabled: true, ranges: [{ open, close: '18:00' }] } })
    const domingo = () => screen.getAllByRole('switch').slice(-1)[0]
    const pinta = (open: string) => <ReservationStaffConfiguration venueId="v1" venueHours={abre(open)} />
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { rerender, container } = render(pinta('09:00'), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    })
    await screen.findByText('Horario del profesionista')
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'sv-ana' } })
    fireEvent.click(await screen.findByRole('switch', { name: 'Usar horario semanal propio' }))
    expect(container).toHaveTextContent('09:00')
    rerender(pinta('10:00')) // sin tocarlo, sigue al del negocio
    expect(container).toHaveTextContent('10:00')
    fireEvent.click(domingo()) // le abre el domingo
    rerender(pinta('11:00'))
    expect(domingo()).toBeChecked()
    expect(container).toHaveTextContent('10:00')
  })

  it('🔴 elegir a otra persona mientras se guarda un horario no le pone el de la primera (hz:99f43982:D4)', async () => {
    m.permisos.add('teams:update')
    const semana = createDefaultWeeklySchedule()
    const horarios: Record<string, unknown> = { 'sv-ana': { weekly: null, exceptions: [] }, 'sv-bea': { weekly: null, exceptions: [] } }
    api.getStaffSchedule.mockImplementation(async (_v, quien) => horarios[quien] as never)
    let contesta!: () => void
    api.replaceStaffSchedule.mockImplementation(async (_v, quien, datos) => {
      await new Promise<void>(ok => (contesta = ok))
      return (horarios[quien] = { ...datos, weekly: datos.weekly && semana }) as never
    })
    render(<ReservationStaffConfiguration venueId="v1" venueHours={null} />, { wrapper: envolver })
    await screen.findByText('Horario del profesionista')
    const elige = (quien: string) => fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: quien } })
    const propio = () => screen.findByRole('switch', { name: 'Usar horario semanal propio' })
    elige('sv-ana')
    fireEvent.click(await propio())
    fireEvent.click(screen.getByRole('button', { name: 'Guardar horario' }))
    await waitFor(() => expect(contesta).toBeDefined())
    elige('sv-bea')
    expect(await propio()).toBeEnabled()
    elige('sv-ana') // lo que cambiara de Ana mientras guarda lo borraba la respuesta
    expect(await propio()).toBeDisabled()
    elige('sv-bea')
    await act(async () => contesta())
    await waitFor(() => expect(m.toast).toHaveBeenCalled())
    expect(await propio()).not.toBeChecked()
    elige('sv-ana')
    expect(await propio()).toBeChecked()
    expect(await propio()).toBeEnabled()
    expect(api.replaceStaffSchedule).toHaveBeenCalledTimes(1)
    expect(api.replaceStaffSchedule.mock.calls[0][1]).toBe('sv-ana')
  })
})
