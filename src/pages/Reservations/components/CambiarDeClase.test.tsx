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

  // hz:ea4f509b:D2 (dirección B; Codex r8 B#9): la llave es de la FIRMA del cambio (clase + lugares), como en la página de reservas.
  // Perder la respuesta y tocar «Cambiar» otra vez, aunque antes se vuelva a tocar la misma clase, manda la misma llave y el SERVIDOR
  // contesta la nueva que ya hizo. Otra clase es otro cambio: otra llave.
  it('🔴 reintentar lo mismo (aun volviendo a tocar la misma clase) manda la MISMA llave; otra clase, otra', async () => {
    const clase11 = { ...clase10, id: 'clase-11', startsAt: new Date(enUnaHora.getTime() + 48 * 3_600_000).toISOString() }
    sesiones.getClassSessions.mockResolvedValue([clase10, clase11] as any)
    reservas.rescheduleClass.mockRejectedValue({ message: 'Network Error' })
    pintar()

    const radios = await screen.findAllByRole('radio')
    const boton = () => screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    const cambiar = async (n: number) => {
      await waitFor(() => expect(boton().disabled).toBe(false))
      fireEvent.click(boton())
      await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalledTimes(n))
    }
    fireEvent.click(radios[0])
    await cambiar(1)
    await cambiar(2)
    fireEvent.click(screen.getAllByRole('radio')[0]) // vuelve a tocar la MISMA clase
    await cambiar(3)
    fireEvent.click(screen.getAllByRole('radio')[1]) // otra clase: otro cambio
    await cambiar(4)

    const llaves = reservas.rescheduleClass.mock.calls.map(c => (c[2] as { changeKey?: string }).changeKey)
    expect(llaves[0]).toMatch(/^[A-Za-z0-9_-]{8,100}$/)
    expect(llaves[1]).toBe(llaves[0])
    expect(llaves[2]).toBe(llaves[0])
    expect(llaves[3]).not.toBe(llaves[0])
  })

  // Codex r8 B#9: el cambio pudo quedar hecho aunque se perdió la respuesta. Al volver a leer la lista, el lugar y el cupo que ocupa
  // la reserva NUEVA de este mismo cambio no pueden apagar «Cambiar» ni desmarcar el lugar: RECEPCIÓN repite y el SERVIDOR decide.
  it('🔴 tras perder la respuesta, su propio lugar en la clase elegida no cuenta como ocupado: se repite igual', async () => {
    const layout = {
      rows: 1,
      cols: 2,
      spots: [
        { id: '0-0', row: 0, col: 0, label: '1', enabled: true },
        { id: '0-1', row: 0, col: 1, label: '2', enabled: true },
      ],
    }
    const conMapa = { ...reservation, product: { name: 'Reformer', layoutConfig: layout } }
    const libre = { ...clase10, available: 1, reservations: [] }
    const yaConLaNueva = { ...clase10, available: 0, reservations: [{ id: 'res-nueva', spotIds: ['0-0'] }] }
    sesiones.getClassSessions.mockResolvedValueOnce([libre] as any).mockResolvedValue([yaConLaNueva] as any)
    reservas.rescheduleClass.mockRejectedValueOnce({ message: 'Network Error' }).mockResolvedValue({ id: 'res-nueva' } as any)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <CambiarDeClase open onClose={vi.fn()} venueId="v1" reservation={conMapa as any} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByRole('radio'))
    fireEvent.click(screen.getByLabelText('1'))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await waitFor(() => expect(sesiones.getClassSessions).toHaveBeenCalledTimes(2)) // la lista se volvió a leer

    const boton = screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    await waitFor(() => expect(boton.disabled).toBe(false))
    expect(screen.getByLabelText('1').getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByRole('radio') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(boton)
    await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalledTimes(2))
    const [primero, segundo] = reservas.rescheduleClass.mock.calls.map(c => c[2] as { spotIds?: string[]; changeKey?: string })
    expect(segundo).toMatchObject({ spotIds: ['0-0'], changeKey: primero.changeKey })
  })
})
