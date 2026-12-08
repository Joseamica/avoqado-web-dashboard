import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import BookingManagePage from './BookingManagePage'
import publicBookingService from '@/services/publicBooking.service'

// hz:ea4f509b:D2 · la página vieja de gestión (/book/:slug/manage/:liga) cancela la reserva que la CLIENTA vio.
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/publicBooking.service', () => ({
  default: { getReservation: vi.fn(), getVenueInfo: vi.fn(), cancelReservation: vi.fn() },
}))

const servicio = vi.mocked(publicBookingService)
const reserva = (confirmationCode: string) => ({
  confirmationCode,
  status: 'CONFIRMED',
  startsAt: '2026-12-10T15:00:00.000Z',
  endsAt: '2026-12-10T16:00:00.000Z',
  duration: 60,
  partySize: 1,
  product: { id: 'p1', name: 'Reformer' },
})
const clave = ['public-reservation', 'estudio', 'liga']

function pintar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
  const router = createMemoryRouter([{ path: '/book/:venueSlug/manage/:cancelSecret', element: <BookingManagePage /> }], {
    initialEntries: ['/book/estudio/manage/liga'],
  })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return queryClient
}

describe('BookingManagePage · cancelar la reserva que se vio', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    servicio.getVenueInfo.mockResolvedValue({ name: 'Estudio', timezone: 'America/Mexico_City' } as any)
  })

  // Codex r6 #1: CLIENTA abre «Cancelar» con la de las 9; RECEPCIÓN la mueve a las 10 y la pestaña relee con el cuadro abierto. El
  // folio que se manda es el que tenía AL ABRIR el cuadro: el SERVIDOR contesta 409 y nunca cancela la de las 10.
  it('🔴 manda el folio que tenía al abrir el cuadro, aunque la pantalla se relea mientras', async () => {
    servicio.getReservation.mockResolvedValue(reserva('RES-9') as any)
    servicio.cancelReservation.mockResolvedValue({} as any)
    const queryClient = pintar()

    fireEvent.click(await screen.findByText('publicBooking.manage.cancelButton'))
    act(() => queryClient.setQueryData(clave, reserva('RES-10')))
    await screen.findByText('RES-10')
    fireEvent.click(screen.getByText('publicBooking.manage.cancelConfirm'))

    await waitFor(() => expect(servicio.cancelReservation).toHaveBeenCalled())
    expect(servicio.cancelReservation.mock.calls[0][3]).toBe('RES-9')
  })

  // Codex r6 #4 (la misma familia en esta página): tras «Tu reserva cambió», si releer falla, no se queda enseñando la de antes con
  // su botón de cancelar.
  it('🔴 tras el 409 no enseña la reserva de antes aunque releer falle; dice que cambió', async () => {
    servicio.getReservation.mockResolvedValueOnce(reserva('RES-9') as any).mockRejectedValue(new Error('sin red'))
    servicio.cancelReservation.mockRejectedValue({
      response: { data: { code: 'RESERVATION_CHANGED', message: 'La reserva cambió: ahora es Reformer mié 10 de dic, 10:00 (RES-10).' } },
    })
    pintar()

    fireEvent.click(await screen.findByText('publicBooking.manage.cancelButton'))
    fireEvent.click(screen.getByText('publicBooking.manage.cancelConfirm'))

    expect(await screen.findByText('La reserva cambió: ahora es Reformer mié 10 de dic, 10:00 (RES-10).')).toBeTruthy()
    expect(screen.queryByText('RES-9')).toBeNull()
    expect(screen.queryByText('publicBooking.manage.cancelButton')).toBeNull()
  })
})
