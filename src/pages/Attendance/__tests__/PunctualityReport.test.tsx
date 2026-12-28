/**
 * PunctualityReport — un error del servidor NO se disfraza de "sin novedades".
 * Auditoría Codex de la fase 2 del checador (2026-08-26), hallazgo 2.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Settings } from 'luxon'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PunctualityReport } from '@/pages/Attendance/PunctualityReport'
import { attendanceService } from '@/services/attendance.service'

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'yo' } }) }))
vi.mock('@/services/attendance.service', () => ({ attendanceService: { getReport: vi.fn(), agregarChecada: vi.fn() } }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatCalendarDate: (d: string) => `cal:${d}`,
    formatTime: () => '9:00 AM',
    venueTimezone: 'America/Mexico_City',
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))

const getReport = vi.mocked(attendanceService.getReport)

function renderReport(puedeAgregar?: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <PunctualityReport venueId="venue-1" startDate="2026-08-26" endDate="2026-08-26" puedeAgregar={puedeAgregar} />
    </QueryClientProvider>,
  )
  return client
}

describe('PunctualityReport', () => {
  // La ventana de «Agregar checada» sólo admite los últimos 30 días.
  const ahoraDeVerdad = Settings.now
  beforeEach(() => {
    Settings.now = () => Date.parse('2026-08-27T18:00:00Z')
    vi.clearAllMocks()
  })
  afterEach(() => {
    Settings.now = ahoraDeVerdad
  })

  it('un 500 muestra el error y un reintento — nunca "sin novedades"', async () => {
    getReport.mockRejectedValue(new Error('boom'))
    renderReport()
    expect(await screen.findByRole('alert')).toHaveTextContent('loadError.title')
    expect(screen.getByRole('button', { name: 'loadError.retry' })).toBeInTheDocument()
    expect(screen.queryByText('report.empty.title')).toBeNull()
  })

  it('regresión: sin filas sigue diciendo "sin novedades", y las fechas son de calendario', async () => {
    getReport.mockResolvedValue({ rows: [], graceMinutes: 10, timezone: 'America/Mexico_City' } as any)
    renderReport()
    expect(await screen.findByText('report.empty.title')).toBeInTheDocument()

    getReport.mockResolvedValue({
      rows: [
        {
          staffId: 's1',
          staffVenueId: 'sv1',
          name: 'Ana',
          date: '2026-08-26',
          expectedStart: '09:00',
          expectedEnd: '18:00',
          clockInTime: '2026-08-26T15:00:00Z',
          clockOutTime: null,
          status: 'ON_TIME',
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
        },
      ],
      graceMinutes: 10,
      timezone: 'America/Mexico_City',
    } as any)
    renderReport()
    expect(await screen.findByText('cal:2026-08-26')).toBeInTheDocument()
  })

  it('«Agregar checada» sale sólo en las «Falta» y sólo con permiso', async () => {
    const fila = (staffId: string, status: string) => ({
      staffId,
      staffVenueId: `sv-${staffId}`,
      name: staffId,
      date: '2026-08-26',
      status,
    })
    getReport.mockResolvedValue({ rows: [fila('ana', 'ABSENT'), fila('luis', 'LATE')], graceMinutes: 10, timezone: 'x' } as any)
    renderReport()
    expect(await screen.findByText('ana')).toBeInTheDocument()
    expect(screen.queryByText('add.button')).toBeNull()

    renderReport(true)
    await waitFor(() => expect(screen.getAllByText('add.button')).toHaveLength(1))
  })
  // Codex r5 #2: se cortó el internet al guardar, otra persona agregó la mañana y al volver la red el reporte se relee solo.
  it.each([
    ['ya no es «Falta»', [{ staffId: 'ana', staffVenueId: 'sv-ana', name: 'ana', date: '2026-08-26', status: 'ON_TIME' }]],
    ['ya no hay novedades', []],
  ])('🔴 lo escrito desde una «Falta» sigue ahí aunque el reporte se relea y %s', async (_, despues) => {
    const falta = { staffId: 'ana', staffVenueId: 'sv-ana', name: 'ana', date: '2026-08-26', status: 'ABSENT' }
    const conHorario = { ...falta, expectedStart: '09:00', expectedEnd: '18:00' }
    getReport.mockResolvedValue({ rows: [conHorario], graceMinutes: 10, timezone: 'x' } as any)
    const agregar = vi.mocked(attendanceService.agregarChecada).mockRejectedValueOnce(new Error('sin red'))
    const client = renderReport(true)
    fireEvent.click(await screen.findByText('add.button'))
    fireEvent.change(screen.getByLabelText('add.in'), { target: { value: '14:00' } })
    fireEvent.change(screen.getByLabelText('add.reason'), { target: { value: 'Se fue la luz' } })
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() => expect(agregar).toHaveBeenCalledTimes(1))

    getReport.mockResolvedValue({ rows: despues, graceMinutes: 10, timezone: 'x' } as any)
    await act(() => client.invalidateQueries({ queryKey: ['attendance'] }))
    await waitFor(() => expect(screen.queryByText('report.absent')).toBeNull())

    expect(screen.getByLabelText('add.in')).toHaveValue('14:00')
    expect(screen.getByLabelText('add.reason')).toHaveValue('Se fue la luz')
    agregar.mockResolvedValueOnce({} as any)
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() => expect(screen.queryByLabelText('add.in')).toBeNull())
    expect(agregar.mock.calls[1]).toEqual(agregar.mock.calls[0])
  })
})
