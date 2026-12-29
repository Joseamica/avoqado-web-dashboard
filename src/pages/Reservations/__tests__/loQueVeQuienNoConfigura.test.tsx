/**
 * hz:0e9fdf20:D25 (Codex código r1): al abrir la agenda a la cajera y los ajustes al gerente, ningún botón ni texto de esas pantallas
 * puede prometer algo que el SERVIDOR les va a negar.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import reservationService from '@/services/reservation.service'
import { getProducts } from '@/services/menu.service'
import { GoogleCalendarConnectionCard } from '@/pages/GoogleCalendar/components/GoogleCalendarConnectionCard'
import CustomerForm from '@/pages/Customers/components/CustomerForm'
import { GoogleCalendarDeadLetterBanner } from '../components/GoogleCalendarDeadLetterBanner'
import { GoogleCalendarBusyBlock } from '../components/GoogleCalendarBusyBlock'
import OnlineBookingPage from '../OnlineBookingPage'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const m = vi.hoisted(() => ({ sin: [] as string[] }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('@/components/ui/select', async () => ({ ...(await import('./reservationSettingsSelectShim')), SelectSeparator: () => null }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/test', venueSlug: 'test', venue: { id: 'v1', name: 'Test', type: 'SPA' } }),
}))
vi.mock('@/hooks/use-access', () => {
  const can = (p: string) => !m.sin.includes(p)
  return { useAccess: () => ({ can, canAny: (ps: string[]) => ps.some(can), canAll: (ps: string[]) => ps.every(can), role: 'MANAGER', isLoading: false }) }
})
vi.mock('@/utils/datetime', async original => ({
  ...(await original<object>()),
  useVenueDateTime: () => ({ formatDateTime: () => '', formatDate: () => '', venueTimezone: 'America/Mexico_City' }),
}))
vi.mock('@/services/reservation.service', () => ({ default: { getSettings: vi.fn(), updateSettings: vi.fn() } }))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn(async () => []) }))
vi.mock('@/services/marketing.service', () => ({ default: { getPrivacyNotice: async () => ({ notice: null }) } }))
vi.mock('@/services/googleCalendar.service', () => ({
  default: {
    listConnections: async () => ({ connections: [] }),
    getConnectionDetail: async () => ({ pendingCount: 0, deadLetterCount: 0, channel: null }),
    listDeadLetter: async () => ({
      rows: [{ id: 'r1', operation: 'CREATE', lastError: 'x', source: { kind: 'unknown', id: 'S1' }, updatedAt: '2026-12-28T12:00:00Z' }],
      nextCursor: null,
    }),
  },
}))
vi.mock('../components/EditBrandIdentityModal', () => ({ EditBrandIdentityModal: () => null }))
vi.mock('../components/ReservationStaffConfiguration', () => ({ ReservationStaffConfiguration: () => <p>PROFESIONISTAS</p> }))
vi.setConfig({ testTimeout: 20_000 })

const pintar = (nodo: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{nodo}</MemoryRouter>
    </QueryClientProvider>,
  )
beforeEach(() => {
  m.sin = []
  vi.mocked(getProducts).mockClear()
})

describe('Ajustes sin «Configurar reservaciones»', () => {
  it('🔴 quien edita al equipo sigue viendo Profesionistas, sin las reglas ni «Guardar cambios»', async () => {
    m.sin = ['reservations:configure']
    vi.mocked(reservationService.getSettings).mockResolvedValue(savedSettings())
    renderSettings([SETTINGS_PATH])
    expect(await screen.findByText('PROFESIONISTAS')).toBeInTheDocument()
    expect(screen.getByText('settings.soloProfesionistas')).toBeInTheDocument()
    expect(screen.queryByText('actions.saveChanges')).toBeNull()
  })
})

describe('Google Calendar', () => {
  const conexion = { id: 'c1', status: 'CONNECTED', googleAccountEmail: 'a@b.c', calendars: [] } as never
  const tarjeta = (variant: 'venue' | 'personal', requiredPermission: string) =>
    pintar(<GoogleCalendarConnectionCard variant={variant} connection={conexion} requiredPermission={requiredPermission} />)

  it('🔴 el gerente no ve «Desconectar» el de la sucursal: lee a quién pedírselo', () => {
    m.sin = ['calendar:manage_venue']
    tarjeta('venue', 'calendar:manage_venue')
    expect(screen.queryByText('actions.disconnect')).toBeNull()
    expect(screen.getByText('askAdmin.disconnect')).toBeInTheDocument()
  })

  it('quien lo administra sí, y el personal propio siempre se puede quitar', () => {
    tarjeta('venue', 'calendar:manage_venue')
    expect(screen.getByText('actions.disconnect')).toBeInTheDocument()
    m.sin = ['calendar:connect_self']
    tarjeta('personal', 'calendar:connect_self')
    expect(screen.getAllByText('actions.disconnect')).toHaveLength(2)
  })

  it.each([
    [['calendar:manage_venue'], 'askAdmin.retry', 'deadLetter.actions.retry'],
    [[], 'deadLetter.actions.retry', 'askAdmin.retry'],
  ])('🔴 sincronizaciones fallidas, sin %j: sale «%s» y no «%s»', async (sin, sale, no) => {
    m.sin = sin
    pintar(<GoogleCalendarDeadLetterBanner venueId="v1" />)
    fireEvent.click(await screen.findByText('deadLetter.viewDetails'))
    expect(await screen.findByText(sale)).toBeInTheDocument()
    expect(screen.queryByText(no)).toBeNull()
  })

  it('🔴 un compromiso del que no se dice la cuenta sale «Ocupado» y no abre Google', () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    const bloque = { id: 'b', startsAt: '2026-12-28T12:00:00Z', endsAt: '2026-12-28T13:00:00Z', allDay: false, title: null, isPrivate: true, source: 'GOOGLE' }
    pintar(<GoogleCalendarBusyBlock top={0} height={40} block={{ ...bloque, connection: { id: 'c', googleAccountEmail: '', scope: 'VENUE' } } as never} />)
    fireEvent.click(screen.getByText('overlay.busyLabel'))
    expect(abrir).not.toHaveBeenCalled()
    abrir.mockRestore()
  })
})

describe('Crear cliente desde una cita', () => {
  const forma = () => pintar(<CustomerForm venueId="v1" groups={[]} onSuccess={() => {}} />)

  it('🔴 la cajera, sin ver grupos, no lee «Sin grupo» ni puede crear uno', () => {
    m.sin = ['customer-groups:read', 'customer-groups:create']
    forma()
    expect(screen.queryByText('form.fields.group')).toBeNull()
    expect(screen.queryByText('groups.form.createTitle')).toBeNull()
  })

  it('quien ve los grupos los sigue eligiendo; crear uno pide su permiso', () => {
    m.sin = ['customer-groups:create']
    forma()
    expect(screen.getByText('form.fields.group')).toBeInTheDocument()
    expect(screen.queryByText('groups.form.createTitle')).toBeNull()
  })
})

describe('Canales', () => {
  it('🔴 sin permiso para ver el catálogo no dice «no tienes servicios» ni manda a editarlos', () => {
    m.sin = ['menu:read']
    pintar(<OnlineBookingPage />)
    expect(getProducts).not.toHaveBeenCalled()
    expect(screen.queryByText('onlineBooking.publicPages.appointments.empty')).toBeNull()
    expect(screen.queryByText('onlineBooking.publicPages.classes.empty')).toBeNull()
    expect(screen.queryByText('onlineBooking.publicPages.editService')).toBeNull()
  })

  it('con el catálogo leído y vacío, sí lo dice', async () => {
    pintar(<OnlineBookingPage />)
    await waitFor(() => expect(screen.getByText('onlineBooking.publicPages.appointments.empty')).toBeInTheDocument())
  })
})
