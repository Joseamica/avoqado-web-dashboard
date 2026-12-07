import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CambiarDeClase } from './CambiarDeClase'
import classSessionService from '@/services/classSession.service'
import reservationService from '@/services/reservation.service'

// hz:ea4f509b:D2 (Codex r5 #6): el panel manda la hora de la clase que enseñó al elegirla; si la movieron mientras, el SERVIDOR contesta
// 409 CLASS_TIME_CHANGED y el panel suelta la elección para que RECEPCIÓN vea la hora nueva y vuelva a elegir.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ fullBasePath: '/venues/estudio' }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDate: () => 'mié 10 dic', formatTime: (d: string) => d.slice(11, 16), venueTimezone: 'UTC' }),
}))
vi.mock('@/services/classSession.service', () => ({ default: { getClassSessions: vi.fn() } }))
vi.mock('@/services/reservation.service', () => ({ default: { rescheduleClass: vi.fn() } }))

const sesiones = vi.mocked(classSessionService)
const reservas = vi.mocked(reservationService)
const enUnaHora = new Date(Date.now() + 3_600_000)
const clase10 = {
  id: 'clase-10',
  startsAt: new Date(enUnaHora.getTime() + 24 * 3_600_000).toISOString(),
  endsAt: new Date(enUnaHora.getTime() + 25 * 3_600_000).toISOString(),
  available: 5,
  reservations: [],
  assignedStaff: null,
}
const reservation = {
  id: 'res-9',
  partySize: 1,
  productId: 'p1',
  classSessionId: 'clase-9',
  startsAt: enUnaHora.toISOString(),
  spotIds: [],
  product: { name: 'Reformer', layoutConfig: null },
}

function pintar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CambiarDeClase open onClose={vi.fn()} venueId="v1" reservation={reservation as any} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('CambiarDeClase · la hora de la clase que se vio', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sesiones.getClassSessions.mockResolvedValue([clase10] as any)
  })

  it('🔴 manda la hora de la clase elegida', async () => {
    reservas.rescheduleClass.mockResolvedValue({ id: 'res-10' } as any)
    pintar()

    fireEvent.click(await screen.findByRole('radio'))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalled())
    expect(reservas.rescheduleClass.mock.calls[0][2]).toMatchObject({ classSessionId: 'clase-10', expectedStartsAt: clase10.startsAt })
  })

  it('🔴 la movieron de hora → suelta la elección (hay que volver a elegir viendo la hora nueva)', async () => {
    reservas.rescheduleClass.mockRejectedValue({
      response: { data: { code: 'CLASS_TIME_CHANGED', message: 'La clase cambió de hora: revisa el horario y vuelve a intentarlo.' } },
    })
    pintar()

    fireEvent.click(await screen.findByRole('radio'))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))

    await waitFor(() => expect(screen.getByRole('radio').getAttribute('aria-checked')).toBe('false'))
    expect((screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement).disabled).toBe(true)
  })

  // hz:ea4f509b:D2 (dirección B): la respuesta se perdió y RECEPCIÓN toca «Cambiar» otra vez con lo mismo: misma llave, y el SERVIDOR
  // contesta la nueva que ya hizo. Elegir otra vez la clase es otro cambio: otra llave.
  it('🔴 reintentar lo mismo manda la MISMA llave; volver a elegir la clase, otra', async () => {
    reservas.rescheduleClass.mockRejectedValue({ response: { data: { message: 'Sin conexión' } } })
    pintar()

    fireEvent.click(await screen.findByRole('radio'))
    const cambiar = () => fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    cambiar()
    await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect((screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement).disabled).toBe(false),
    )
    cambiar()
    await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByRole('radio'))
    await waitFor(() =>
      expect((screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement).disabled).toBe(false),
    )
    cambiar()
    await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalledTimes(3))

    const llaves = reservas.rescheduleClass.mock.calls.map(c => (c[2] as { changeKey?: string }).changeKey)
    expect(llaves[0]).toMatch(/^[A-Za-z0-9_-]{8,100}$/)
    expect(llaves[1]).toBe(llaves[0])
    expect(llaves[2]).not.toBe(llaves[0])
  })
})
