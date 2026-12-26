/** «Agregar checada» (hz:47a60776:D3), RENDERIZADA: las horas son las del NEGOCIO, se mandan en UTC y un doble toque manda una. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Settings } from 'luxon'
import { useState, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AgregarChecada, QuitarChecada } from '@/pages/Attendance/AgregarChecada'
import { attendanceService, type TimeEntry } from '@/services/attendance.service'
import { teamService } from '@/services/team.service'

vi.mock('@/services/attendance.service', () => ({ attendanceService: { agregarChecada: vi.fn(), quitarChecadaAgregada: vi.fn() } }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: vi.fn() } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'yo' } }) }))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))

const agregar = vi.mocked(attendanceService.agregarChecada)
const quitar = vi.mocked(attendanceService.quitarChecadaAgregada)
const TZ = 'America/Mexico_City'
const FALTA = { staffId: 's1', name: 'Ana', date: '2026-12-18', start: '09:00', end: '18:00' }

function montar(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(qc, 'invalidateQueries')
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
  return invalidar
}
const escribe = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const valor = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value

beforeEach(() => {
  vi.clearAllMocks()
  agregar.mockResolvedValue({ timeEntryId: 'te1', clockInTime: '', clockOutTime: '', totalHours: 9, repetida: false })
})

describe('AgregarChecada', () => {
  it('desde una «Falta» ya trae el día y su horario: sólo falta el motivo, y manda las horas en UTC', async () => {
    const invalidar = montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={FALTA} />)
    fireEvent.click(screen.getByText('add.button'))
    expect([valor('add.day'), valor('add.in'), valor('add.out')]).toEqual(['2026-12-18', '09:00', '18:00'])
    expect(screen.getByText('add.save')).toBeDisabled()

    escribe('add.reason', ' Se le olvidó ')
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() =>
      expect(agregar).toHaveBeenCalledWith('v1', {
        staffId: 's1',
        clockInTime: '2026-12-18T15:00:00.000Z',
        clockOutTime: '2026-12-19T00:00:00.000Z',
        motivo: 'Se le olvidó',
      }),
    )
    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['attendance'] }))
    expect(toast).toHaveBeenCalledWith({ title: 'add.saved' })
  })

  it('la propia no se puede: lo dice antes de llenar todo y no deja mandar', () => {
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={{ ...FALTA, staffId: 'yo' }} />)
    fireEvent.click(screen.getByText('add.button'))
    escribe('add.reason', 'Se me olvidó')
    expect(screen.getByText('add.own')).toBeInTheDocument()
    expect(screen.getByText('add.save')).toBeDisabled()
  })

  it('un turno de noche: avisa que la salida es del día siguiente y así la manda', async () => {
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={{ ...FALTA, start: '22:00', end: '06:00' }} />)
    fireEvent.click(screen.getByText('add.button'))
    expect(screen.getByText('add.overnight')).toBeInTheDocument()
    escribe('add.reason', 'Terminal descompuesta')
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() =>
      expect(agregar).toHaveBeenCalledWith(
        'v1',
        expect.objectContaining({ clockInTime: '2026-12-19T04:00:00.000Z', clockOutTime: '2026-12-19T12:00:00.000Z' }),
      ),
    )
  })

  it('sin «Falta» se elige a la persona de todo el equipo, sin importar acentos; quien ya no está activo no sale', async () => {
    const persona = (staffId: string, firstName: string, active = true) => ({
      id: `sv-${staffId}`,
      staffId,
      firstName,
      lastName: '',
      active,
    })
    vi.mocked(teamService.getTeamMembers).mockImplementation(
      async (_v, page) =>
        ({
          data: page === 1 ? [persona('s1', 'Ana')] : [persona('s2', 'José'), persona('s3', 'Joselín', false)],
          meta: { totalPages: 2 },
        }) as any,
    )
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} />)
    fireEvent.click(screen.getByText('add.button'))
    const buscador = screen.getByLabelText('add.person')
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'jose' } })
    fireEvent.click(await screen.findByText('José'))
    expect(screen.queryByText('Joselín')).toBeNull()

    escribe('add.day', '2026-12-18')
    escribe('add.in', '09:00')
    escribe('add.out', '10:00')
    escribe('add.reason', 'Olvido')
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() => expect(agregar).toHaveBeenCalledWith('v1', expect.objectContaining({ staffId: 's2' })))
  })

  it('🔴 dos toques en el mismo instante mandan una sola', () => {
    agregar.mockReturnValue(new Promise(() => undefined))
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={FALTA} />)
    fireEvent.click(screen.getByText('add.button'))
    escribe('add.reason', 'Olvido')
    fireEvent.click(screen.getByText('add.save'))
    fireEvent.click(screen.getByText('add.save'))
    return waitFor(() => expect(agregar).toHaveBeenCalledTimes(1))
  })

  it('🔴 la noche en que se adelanta el reloj (Tijuana), la salida es la hora que se escribió, no una hora después', async () => {
    const falta = { ...FALTA, date: '2026-03-08', start: '22:00', end: '02:30' }
    montar(<AgregarChecada venueId="v1" venueTimezone="America/Tijuana" falta={falta} />)
    fireEvent.click(screen.getByText('add.button'))
    escribe('add.reason', 'Olvido')
    // `submit` directo: la fecha del ejemplo ya quedó fuera de los 30 días que admite el campo.
    fireEvent.submit(screen.getByLabelText('add.reason').closest('form')!)
    await waitFor(() =>
      expect(agregar).toHaveBeenCalledWith(
        'v1',
        expect.objectContaining({ clockInTime: '2026-03-09T05:00:00.000Z', clockOutTime: '2026-03-09T09:30:00.000Z' }),
      ),
    )
  })

  it('🔴 una hora que esa noche no existió no se cambia callada por otra: se dice y no deja mandar', () => {
    const falta = { ...FALTA, date: '2026-03-07', start: '22:00', end: '02:30' }
    montar(<AgregarChecada venueId="v1" venueTimezone="America/Tijuana" falta={falta} />)
    fireEvent.click(screen.getByText('add.button'))
    escribe('add.reason', 'Olvido')
    expect(screen.getByText('add.noSuchTime')).toBeInTheDocument()
    expect(screen.getByText('add.save')).toBeDisabled()
    fireEvent.submit(screen.getByLabelText('add.reason').closest('form')!)
    expect(agregar).not.toHaveBeenCalled()

    escribe('add.out', '03:30')
    expect(screen.queryByText('add.noSuchTime')).toBeNull()
    expect(screen.getByText('add.save')).toBeEnabled()
  })

  it('🔴 un puesto que no puede ver al equipo lee qué permiso le falta, no «no se pudo cargar»', async () => {
    vi.mocked(teamService.getTeamMembers).mockRejectedValue({ response: { status: 403 } })
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} />)
    fireEvent.click(screen.getByText('add.button'))
    expect(await screen.findByText(/add.teamForbidden/)).toBeInTheDocument()
    expect(screen.queryByText('loadError.retry')).toBeNull()
  })

  it('🔴 mientras guarda no se puede cambiar el día, las horas ni el motivo', async () => {
    agregar.mockReturnValue(new Promise(() => undefined))
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={FALTA} />)
    fireEvent.click(screen.getByText('add.button'))
    escribe('add.reason', 'Olvido')
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() => expect(screen.getByLabelText('add.day')).toBeDisabled())
    for (const campo of ['add.in', 'add.out', 'add.reason']) expect(screen.getByLabelText(campo)).toBeDisabled()
  })

  it('el día sólo llega hasta donde Asistencia la enseña (30 días): una más vieja no se podría quitar aquí', () => {
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={FALTA} />)
    fireEvent.click(screen.getByText('add.button'))
    const { min, max } = screen.getByLabelText('add.day') as HTMLInputElement
    expect((Date.parse(max) - Date.parse(min)) / 86_400_000).toBe(29)
  })

  // Tijuana, 1-nov-2026: de 01:00 a 02:00 pasa dos veces. Luxon elegía según la hora de ahora, y repetir guardaba otra (Codex r3 #2).
  it('🔴 una hora que pasó dos veces es siempre la primera: volver a tocar manda exactamente lo mismo', async () => {
    const deVerdad = Settings.now
    try {
      for (const ahora of ['2026-11-01T08:56:00Z', '2026-11-01T09:56:00Z']) {
        Settings.now = () => Date.parse(ahora)
        agregar.mockClear()
        const { unmount } = render(
          <QueryClientProvider client={new QueryClient()}>
            <AgregarChecada
              venueId="v1"
              venueTimezone="America/Tijuana"
              falta={{ ...FALTA, date: '2026-11-01', start: '01:10', end: '01:50' }}
            />
          </QueryClientProvider>,
        )
        fireEvent.click(screen.getByText('add.button'))
        escribe('add.reason', 'Olvido')
        fireEvent.click(screen.getByText('add.save'))
        await waitFor(() =>
          expect(agregar).toHaveBeenLastCalledWith(
            'v1',
            expect.objectContaining({ clockInTime: '2026-11-01T08:10:00.000Z', clockOutTime: '2026-11-01T08:50:00.000Z' }),
          ),
        )
        unmount()
      }
    } finally {
      Settings.now = deVerdad
    }
  })

  it.each([
    [
      'el servidor la rechaza: enseña su mensaje',
      { response: { data: { message: 'Ana ya tiene una checada de 09:00 a 13:00.' } } },
      'Ana ya tiene una checada de 09:00 a 13:00.',
    ],
    ['no hubo respuesta: dice que volver a tocar no la repite', new Error('Network Error'), 'add.noAnswer'],
  ])('%s y no se cierra ni borra lo escrito', async (_caso, error, title) => {
    agregar.mockRejectedValue(error)
    montar(<AgregarChecada venueId="v1" venueTimezone={TZ} falta={FALTA} />)
    fireEvent.click(screen.getByText('add.button'))
    escribe('add.reason', 'Olvido')
    fireEvent.click(screen.getByText('add.save'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title, variant: 'destructive' }))
    expect(valor('add.reason')).toBe('Olvido')
  })
})

describe('QuitarChecada', () => {
  const abre = (validationStatus: TimeEntry['validationStatus'] = 'PENDING') => {
    montar(<QuitarChecada entry={{ id: 'te1', validationStatus }} venueId="v1" staffName="Ana" cuando="18 dic · 9:00 → 18:00" />)
    fireEvent.click(screen.getByText('add.remove'))
  }
  it('pide confirmar antes de quitarla', async () => {
    quitar.mockResolvedValue(undefined)
    abre()
    expect(quitar).not.toHaveBeenCalled()
    expect(screen.getByText('18 dic · 9:00 → 18:00')).toBeInTheDocument()
    fireEvent.click(screen.getByText('add.removeConfirm'))
    await waitFor(() => expect(quitar).toHaveBeenCalledWith('v1', 'te1', 'PENDING'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'add.removed' }))
  })
  // Dos agregadas iguales, una rechazada y otra que sí cuenta: quitar la equivocada borraba las 8 h de la nómina (Codex r2 #8).
  it('🔴 de una rechazada dice que está rechazada, no que sus horas dejan de contar', () => {
    abre('REJECTED')
    expect(screen.getByText('add.removeRejected')).toBeInTheDocument()
    expect(screen.queryByText('add.removeDescription')).toBeNull()
  })
  it('si ya no estaba (se perdió la respuesta del primer intento), no lo cuenta como error', async () => {
    quitar.mockRejectedValue({ response: { data: { code: 'ENTRADA_NO_ENCONTRADA', message: 'Esa checada ya no está.' } } })
    abre()
    fireEvent.click(screen.getByText('add.removeConfirm'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'add.removed' }))
  })
  // Otra persona la regresó a pendiente con la ventana abierta (Codex r3 #1 y r4 #1): se confirma lo que se leyó, no lo que llegó.
  it('🔴 si cambió mientras la veía, el texto y lo que se manda no cambian solos: avisa, cierra y relee', async () => {
    quitar.mockRejectedValue({ response: { data: { code: 'CHECADA_CAMBIO', message: 'Esa checada cambió.' } } })
    let cambia: (s: TimeEntry['validationStatus']) => void = () => {}
    const Fila = () => {
      const [validationStatus, set] = useState<TimeEntry['validationStatus']>('REJECTED')
      cambia = set
      return <QuitarChecada entry={{ id: 'te1', validationStatus }} venueId="v1" staffName="Ana" cuando="18 dic" />
    }
    const invalidar = montar(<Fila />)
    fireEvent.click(screen.getByText('add.remove'))
    act(() => cambia('PENDING')) // la lista se refrescó sola debajo de la ventana
    expect(screen.getByText('add.removeRejected')).toBeInTheDocument()
    fireEvent.click(screen.getByText('add.removeConfirm'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Esa checada cambió.', variant: 'destructive' }))
    expect(quitar).toHaveBeenCalledWith('v1', 'te1', 'REJECTED')
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['attendance'] })
    await waitFor(() => expect(screen.queryByText('add.removeConfirm')).not.toBeInTheDocument())
    fireEvent.click(screen.getByText('add.remove'))
    expect(screen.getByText('add.removeDescription')).toBeInTheDocument() // al volver a abrirla ya dice que sus horas cuentan
  })
})
