import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CambiarDeClase } from './CambiarDeClase'
import classSessionService from '@/services/classSession.service'
import reservationService from '@/services/reservation.service'

// hz:ea4f509b:D2 (Codex r5 #6): el panel manda la hora de la clase que enseñó al elegirla; si la movieron mientras, el SERVIDOR contesta
// 409 CLASS_TIME_CHANGED y el panel suelta la elección para que RECEPCIÓN vea la hora nueva y vuelva a elegir.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
const toast = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ fullBasePath: '/venues/estudio' }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatDate: () => 'mié 10 dic', formatTime: (d: string) => d.slice(11, 16), venueTimezone: 'UTC' }),
}))
vi.mock('@/services/classSession.service', () => ({ default: { getClassSessions: vi.fn() } }))
vi.mock('@/services/reservation.service', () => ({ default: { rescheduleClass: vi.fn(), getReservation: vi.fn() } }))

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

function Ubicacion() {
  return <span data-testid="ubicacion">{useLocation().pathname}</span>
}

function pintar(r: any = reservation) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/venues/estudio/reservations/res-9']}>
        <CambiarDeClase open onClose={vi.fn()} venueId="v1" reservation={r} />
        <Ubicacion />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('CambiarDeClase · la hora de la clase que se vio', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sesiones.getClassSessions.mockResolvedValue([clase10] as any)
    reservas.getReservation.mockResolvedValue({ ...reservation, status: 'CONFIRMED', changedToReservationId: null } as any)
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

  // Codex r9 #5 (dirección B como Stripe, tras r10): la clase se movió de hora tras perder la respuesta. Reenviar contesta 409
  // CLASS_TIME_CHANGED (el SERVIDOR decide), la lista se relee y volver a elegirla a la hora nueva es OTRO cambio: otra llave.
  it('🔴 la misma clase a otra hora es otro cambio: otra llave', async () => {
    const movida = { ...clase10, startsAt: new Date(new Date(clase10.startsAt).getTime() + 3_600_000).toISOString() }
    sesiones.getClassSessions.mockResolvedValueOnce([clase10] as any).mockResolvedValue([movida] as any)
    reservas.rescheduleClass
      .mockRejectedValueOnce({ message: 'Network Error' })
      .mockRejectedValueOnce({ response: { status: 409, data: { code: 'CLASS_TIME_CHANGED', message: 'La clase cambió de hora.' } } })
    pintar()

    fireEvent.click(await screen.findByRole('radio'))
    const boton = () => screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    fireEvent.click(boton())
    await waitFor(() => expect(boton().disabled).toBe(false))
    fireEvent.click(boton())
    await waitFor(() => expect(sesiones.getClassSessions).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('radio').textContent).toContain(movida.startsAt.slice(11, 16)))
    reservas.rescheduleClass.mockResolvedValue({ id: 'res-10' } as any)
    fireEvent.click(screen.getByRole('radio'))
    await waitFor(() => expect(boton().disabled).toBe(false))
    fireEvent.click(boton())
    await waitFor(() => expect(reservas.rescheduleClass).toHaveBeenCalledTimes(3))

    const [primero, segundo, tercero] = reservas.rescheduleClass.mock.calls.map(
      c => c[2] as { expectedStartsAt?: string; changeKey?: string },
    )
    expect(segundo).toEqual(primero)
    expect(tercero.expectedStartsAt).toBe(movida.startsAt)
    expect(tercero.changeKey).not.toBe(primero.changeKey)
  })

  // Codex r10 #1 (dirección B como Stripe): tras perder la respuesta el panel NO deduce nada leyendo la reserva ni la lista. Dice que
  // no supo y «Cambiar» reenvía la MISMA petición (mismo cuerpo, misma llave); el SERVIDOR decide.
  it('🔴 sin respuesta: no relee nada, lo dice, y «Cambiar» reenvía lo mismo; con el «listo» del SERVIDOR va a la nueva', async () => {
    reservas.rescheduleClass.mockRejectedValueOnce({ message: 'Network Error' }).mockResolvedValueOnce({ id: 'res-nueva' } as any)
    pintar()

    fireEvent.click(await screen.findByRole('radio'))
    const boton = () => screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    fireEvent.click(boton())
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'detail.changeClass.noResponse' })))
    expect(reservas.getReservation).not.toHaveBeenCalled()
    expect(sesiones.getClassSessions).toHaveBeenCalledTimes(1)

    await waitFor(() => expect(boton().disabled).toBe(false))
    fireEvent.click(boton())
    await waitFor(() => expect(screen.getByTestId('ubicacion').textContent).toBe('/venues/estudio/reservations/res-nueva'))
    const [primero, segundo] = reservas.rescheduleClass.mock.calls.map(c => c[2])
    expect(segundo).toEqual(primero)
    expect(toast).toHaveBeenCalledWith({ title: 'detail.changeClass.success' })
    expect(reservas.getReservation).not.toHaveBeenCalled()
  })

  it('🔴 sin respuesta y otra persona ya la cambió con otra llave: al reenviar, el rechazo del SERVIDOR tal cual, nunca «Listo»', async () => {
    reservas.rescheduleClass.mockRejectedValueOnce({ message: 'Network Error' }).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { code: 'RESERVATION_CHANGED', message: 'La reserva cambió mientras tanto.', details: { reservationId: 'res-11' } },
      },
    })
    pintar()

    fireEvent.click(await screen.findByRole('radio'))
    const boton = () => screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement
    fireEvent.click(boton())
    await waitFor(() => expect(boton().disabled).toBe(false))
    fireEvent.click(boton())

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'La reserva cambió mientras tanto.' })))
    expect(toast).not.toHaveBeenCalledWith({ title: 'detail.changeClass.success' })
    expect(sesiones.getClassSessions).toHaveBeenCalledTimes(2)
  })

  // Nada se supone: lo que la lista releída tras la respuesta del SERVIDOR dice ocupado (el último lugar, de otra clienta) es de otra
  // persona y la clase sale «Sin cupo».
  it('🔴 el SERVIDOR dice que el lugar se ocupó: la lista se relee y la clase sale «Sin cupo»', async () => {
    const layout = {
      rows: 1,
      cols: 2,
      spots: [
        { id: '0-0', row: 0, col: 0, label: '1', enabled: true },
        { id: '0-1', row: 0, col: 1, label: '2', enabled: false },
      ],
    }
    const conMapa = { ...reservation, product: { name: 'Reformer', layoutConfig: layout } }
    const libre = { ...clase10, available: 1, reservations: [] }
    const deOtra = { ...clase10, available: 0, reservations: [{ id: 'res-otra', spotIds: ['0-0'] }] }
    sesiones.getClassSessions.mockResolvedValueOnce([libre] as any).mockResolvedValue([deOtra] as any)
    reservas.rescheduleClass.mockRejectedValue({
      response: { status: 409, data: { code: 'SPOT_TAKEN', message: 'Ese lugar ya está ocupado.' } },
    })
    pintar(conMapa)

    fireEvent.click(await screen.findByRole('radio'))
    fireEvent.click(screen.getByLabelText('1'))
    fireEvent.click(screen.getByText('detail.changeClass.confirm'))
    await waitFor(() => expect(sesiones.getClassSessions).toHaveBeenCalledTimes(2))

    await waitFor(() => expect((screen.getByRole('radio') as HTMLButtonElement).disabled).toBe(true))
    expect(screen.getByRole('radio').textContent).toContain('detail.changeClass.full')
    expect((screen.getByText('detail.changeClass.confirm').closest('button') as HTMLButtonElement).disabled).toBe(true)
  })
})
