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
import { CreateClassSessionDialog } from '../components/CreateClassSessionDialog'
import OnlineBookingPage from '../OnlineBookingPage'
import ReservationBranding from '../ReservationBranding'
import { SETTINGS_PATH, renderSettings, savedSettings } from './reservationSettingsHarness'

const m = vi.hoisted(() => ({ sin: [] as string[], detalle: vi.fn(), fallidas: vi.fn() }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }) }))
vi.mock('@/components/ui/select', async () => ({ ...(await import('./reservationSettingsSelectShim')), SelectSeparator: () => null }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({
    venueId: 'v1',
    fullBasePath: '/venues/test',
    venueSlug: 'test',
    venue: { id: 'v1', name: 'Test', type: 'SPA' },
  }),
}))
vi.mock('@/hooks/use-access', () => {
  const can = (p: string) => !m.sin.includes(p)
  return {
    useAccess: () => ({
      can,
      canAny: (ps: string[]) => ps.some(can),
      canAll: (ps: string[]) => ps.every(can),
      role: 'MANAGER',
      isLoading: false,
    }),
  }
})
vi.mock('@/utils/datetime', async original => ({
  ...(await original<object>()),
  useVenueDateTime: () => ({
    formatDateTime: () => '',
    formatDate: () => '',
    formatDateISO: () => '2030-01-15',
    venueTimezone: 'America/Mexico_City',
  }),
}))
vi.mock('@/services/reservation.service', () => ({ default: { getSettings: vi.fn(), updateSettings: vi.fn() } }))
vi.mock('../../PaymentLinks/fonts-eager', () => ({}))
vi.mock('@/services/reservationBranding.service', () => ({
  DEFAULT_RESERVATION_BRANDING: { showLogo: true, accentColor: null, buttonShape: 'rounded', fontFamily: 'inter' },
  default: { getBranding: async () => ({ showLogo: true, accentColor: null, buttonShape: 'rounded', fontFamily: 'inter' }) },
}))
vi.mock('@/services/menu.service', () => ({ getProducts: vi.fn(async () => []) }))
vi.mock('@/services/marketing.service', () => ({ default: { getPrivacyNotice: async () => ({ notice: null }) } }))
vi.mock('@/services/googleCalendar.service', () => ({
  default: {
    listConnections: async () => ({ connections: [] }),
    getConnectionDetail: async () => (m.detalle(), { pendingCount: 0, deadLetterCount: 0, channel: null }),
    listDeadLetter: async () => (
      m.fallidas(),
      {
        rows: [{ id: 'r1', operation: 'CREATE', lastError: 'x', source: { kind: 'unknown', id: 'S1' }, updatedAt: '2026-12-28T12:00:00Z' }],
        nextCursor: null,
      }
    ),
  },
}))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: async () => ({ data: [] }) } }))
vi.mock('@/pages/Menu/Services/ServiceFormDialog', () => ({ ServiceFormDialog: () => null }))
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
  m.detalle.mockClear()
  m.fallidas.mockClear()
  vi.mocked(getProducts).mockClear()
})

describe('Ajustes sin «Configurar reservaciones»', () => {
  it('🔴 el administrador al que se la quitaron conserva Profesionistas y Google, y lee por qué no guarda las reglas', async () => {
    m.sin = ['reservations:configure']
    vi.mocked(reservationService.getSettings).mockResolvedValue(savedSettings())
    renderSettings([SETTINGS_PATH])
    expect(await screen.findByText('settings.soloVer')).toBeInTheDocument()
    expect(screen.getByText('PROFESIONISTAS')).toBeInTheDocument()
    expect(screen.getByText('actions.connect')).toBeInTheDocument()
    expect(screen.getByText('actions.saveChanges')).toBeDisabled()
  })
})

describe('Marca', () => {
  it.each([
    [['reservations:configure'], false],
    [[], true],
  ])('🔴 sin %j, tras mover un control, «Guardar cambios» encendido = %s', async (sin, puede) => {
    m.sin = sin
    pintar(<ReservationBranding />)
    fireEvent.click((await screen.findAllByRole('switch'))[0])
    const guardar = screen.getByRole('button', { name: 'branding.save' })
    expect((guardar as HTMLButtonElement).disabled).toBe(!puede)
    expect(screen.queryByText('settings.soloVer') !== null).toBe(!puede)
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

  it('🔴 sin permiso para ver la conexión no pregunta cada 5 minutos lo que le van a negar', () => {
    m.sin = ['calendar:view_status', 'calendar:manage_venue']
    pintar(<GoogleCalendarDeadLetterBanner venueId="v1" />)
    tarjeta('venue', 'calendar:manage_venue')
    expect(m.fallidas).not.toHaveBeenCalled()
    expect(m.detalle).not.toHaveBeenCalled()
  })

  it('🔴 un compromiso del que no se dice la cuenta sale «Ocupado» y no abre Google', () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    const bloque = {
      id: 'b',
      startsAt: '2026-12-28T12:00:00Z',
      endsAt: '2026-12-28T13:00:00Z',
      allDay: false,
      title: null,
      isPrivate: true,
      source: 'GOOGLE',
    }
    pintar(
      <GoogleCalendarBusyBlock
        top={0}
        height={40}
        block={{ ...bloque, connection: { id: 'c', googleAccountEmail: '', scope: 'VENUE' } } as never}
      />,
    )
    fireEvent.click(screen.getByText('overlay.busyLabel'))
    expect(abrir).not.toHaveBeenCalled()
    abrir.mockRestore()
  })
})

describe('Crear clase desde el calendario', () => {
  it.each([
    [['menu:create'], 'classSession.noClassAskManager', false],
    [['inventory:update'], 'classSession.noClassProducts', true],
    [[], 'classSession.noClassProducts', true],
  ])('🔴 sin %j y sin clases dadas de alta: sale «%s»; el botón para crearla: %s', async (sin, texto, boton) => {
    m.sin = sin
    pintar(<CreateClassSessionDialog open onOpenChange={() => {}} />)
    expect(await screen.findByText(texto)).toBeInTheDocument()
    expect(screen.queryByText('classSession.createClass') !== null).toBe(boton)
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

  it('🔴 quien puede crearlos conserva el campo aunque no vea los que hay (Codex r4)', () => {
    m.sin = ['customer-groups:read']
    forma()
    expect(screen.getByText('form.fields.group')).toBeInTheDocument()
  })

  it('🔴 al EDITAR, quien no ve ni crea grupos pero sí los mueve puede sacar a alguien del suyo (Codex r5)', () => {
    m.sin = ['customer-groups:read', 'customer-groups:create']
    pintar(<CustomerForm venueId="v1" groups={[]} customer={{ id: 'c1', customerGroupId: 'g1' } as never} onSuccess={() => {}} />)
    expect(screen.getByText('form.fields.group')).toBeInTheDocument()
  })

  it('🔴 quien no puede mover grupos no lo ve al dar de alta: el SERVIDOR lo rechazaría (hz:2eb4740a:D14)', () => {
    m.sin = ['customer-groups:update']
    forma()
    expect(screen.queryByText('form.fields.group')).toBeNull()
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

  it.each([
    [['venues:edit-info'], 0],
    [[], 1],
  ])('🔴 «Editar identidad de marca» sólo a quien puede: sin %j, %i menú', (sin, cuantos) => {
    m.sin = sin
    pintar(<OnlineBookingPage />)
    expect(screen.queryAllByRole('button', { name: 'onlineBooking.brandIdentity.moreActions' })).toHaveLength(cuantos)
  })

  it('con el catálogo leído y vacío, sí lo dice', async () => {
    pintar(<OnlineBookingPage />)
    await waitFor(() => expect(screen.getByText('onlineBooking.publicPages.appointments.empty')).toBeInTheDocument())
  })
})
