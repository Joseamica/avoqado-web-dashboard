/** Checadas por páginas (hz:47a60776:D3): con más de 200 en el periodo, la «Agregada a mano» de la página 2 no se podía quitar. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

import Attendance from '@/pages/Attendance/Attendance'
import { attendanceService } from '@/services/attendance.service'

vi.mock('@/services/attendance.service', () => ({ attendanceService: { getActiveStaff: vi.fn(), getTimeEntries: vi.fn() } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { page?: number; pages?: number }) => (o?.page ? `${k} ${o.page}/${o.pages}` : k) }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { settings: {} }, venueId: 'v1', fullBasePath: '' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'yo' } }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({ formatTime: () => '', formatDate: () => '', venueTimezone: 'America/Mexico_City' }),
}))

const leer = vi.mocked(attendanceService.getTimeEntries)
let total = 201
const checada = (id: string, mas = {}) =>
  ({
    id,
    clockInTime: '2026-12-18T15:00:00Z',
    clockOutTime: '2026-12-18T20:00:00Z',
    totalHours: 5,
    agregadaAMano: true,
    notes: `nota ${id}`,
    staff: { firstName: 'Ana', lastName: '' },
    ...mas,
  }) as never

beforeEach(() => {
  total = 201
  vi.mocked(attendanceService.getActiveStaff).mockResolvedValue([])
  leer.mockImplementation(async (_v, f) =>
    f?.salidaOlvidada ? { entries: [], total: 0 } : { entries: f?.offset === 200 && total > 200 ? [checada('b')] : [checada('a')], total },
  )
})

const abre = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Attendance />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

it('🔴 dos agregadas iguales, una rechazada: la lista dice cuál es la que no cuenta', async () => {
  leer.mockImplementation(async (_v, f) =>
    f?.salidaOlvidada
      ? { entries: [], total: 0 }
      : { entries: [checada('a', { validationStatus: 'REJECTED' }), checada('b', { validationStatus: 'PENDING' })], total: 2 },
  )
  abre()
  await screen.findByText('nota a')
  expect(screen.getAllByText('validation.rejected')).toHaveLength(1)
})

it('🔴 «Siguientes» llega a la checada 201 y a su «Quitar»; si se vacía esa página, regresa a la anterior', async () => {
  const qc = abre()
  await screen.findByText('nota a')
  expect(screen.getByText('forgotten.page 1/2')).toBeInTheDocument()
  fireEvent.click(screen.getByText('forgotten.next'))
  await screen.findByText('nota b')
  expect(screen.getByText('add.remove')).toBeInTheDocument()

  total = 200
  await qc.invalidateQueries({ queryKey: ['attendance'] })
  await screen.findByText('nota a')
  await waitFor(() => expect(screen.queryByText(/forgotten.page/)).toBeNull())
})

// Codex r3 #6: con la pestaña abierta desde ayer, el formulario ya agregaba en el día de hoy y «Hoy» seguía enseñando ayer.
it('🔴 una pantalla abierta desde ayer pasa sola al día de hoy', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-26T05:58:30Z') })
  try {
    abre()
    await waitFor(() =>
      expect(leer).toHaveBeenCalledWith('v1', expect.objectContaining({ startDate: '2026-12-25', endDate: '2026-12-25' })),
    )
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000))
    await waitFor(() =>
      expect(leer).toHaveBeenCalledWith('v1', expect.objectContaining({ startDate: '2026-12-26', endDate: '2026-12-26' })),
    )
  } finally {
    vi.useRealTimers()
  }
})

// Cambiar de día con una ventana abierta borraba lo que se estaba escribiendo (Codex r4 #3).
it('🔴 con una ventana abierta el día no cambia; al cerrarla, sí', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-26T05:58:30Z') })
  try {
    abre()
    fireEvent.click(await screen.findByText('add.remove'))
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000))
    expect(leer).not.toHaveBeenCalledWith('v1', expect.objectContaining({ startDate: '2026-12-26' }))
    expect(screen.getByText('add.removeConfirm')).toBeInTheDocument()
    fireEvent.click(screen.getByText('add.cancel'))
    await act(() => vi.advanceTimersByTimeAsync(61_000))
    await waitFor(() => expect(leer).toHaveBeenCalledWith('v1', expect.objectContaining({ startDate: '2026-12-26' })))
  } finally {
    vi.useRealTimers()
  }
})
