/** Los descansos de una checada (hz:47a60776:D8), RENDERIZADOS: horas del NEGOCIO, se manda la versión que se vio y un doble toque manda una. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DateTime, Settings } from 'luxon'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Descansos } from '@/pages/Attendance/Descansos'
import { attendanceService, type TimeEntry, type TimeEntryBreak } from '@/services/attendance.service'

const TZ = 'America/Mexico_City'
vi.mock('@/services/attendance.service', () => ({ attendanceService: { corregirDescanso: vi.fn() } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, v?: Record<string, unknown>) => (v ? `${k} ${JSON.stringify(v)}` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'gerente' } }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    formatTime: (iso: string) => DateTime.fromISO(iso, { zone: 'America/Mexico_City' }).toFormat('HH:mm'),
    formatDate: (iso: string) => DateTime.fromISO(iso, { zone: 'America/Mexico_City' }).toFormat('dd/MM'),
  }),
}))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
const corregir = vi.mocked(attendanceService.corregirDescanso)

const iso = (hora: string, dia = '2026-12-15') => DateTime.fromISO(`${dia}T${hora}`, { zone: TZ }).toUTC().toISO()!
const AHORA = Date.parse(iso('20:00'))
const VISTO = '2026-12-16T00:00:01.123Z'
const descanso = (de: string, a: string | null, mas: Partial<TimeEntryBreak> = {}): TimeEntryBreak => ({
  id: 'b1',
  startTime: iso(de),
  endTime: a && iso(a),
  updatedAt: VISTO,
  ...mas,
})
const checada = (mas: Partial<TimeEntry> = {}) =>
  ({
    id: 'te1',
    staffId: 'raul',
    clockInTime: iso('09:00'),
    clockOutTime: iso('18:00'),
    totalHours: 5,
    notes: null,
    breaks: [descanso('14:00:20', '18:00')],
    ...mas,
  }) as TimeEntry

function montar(entry: TimeEntry, puedeCorregir = true) {
  const client = new QueryClient()
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  const ui = (e: TimeEntry) => (
    <QueryClientProvider client={client}>
      <Descansos entry={e} venueId="v1" venueTimezone={TZ} staffName="Raúl" puedeCorregir={puedeCorregir} />
    </QueryClientProvider>
  )
  const { rerender } = render(ui(entry))
  return { invalidar, refrescar: (e: TimeEntry) => rerender(ui(e)) }
}
const escribe = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const elige = (motivo: string) => fireEvent.click(screen.getByLabelText(`break.reasons.${motivo}`))
const guardar = () => screen.getByText('break.save')

const ahoraDeVerdad = Settings.now
afterEach(() => {
  Settings.now = ahoraDeVerdad
})
beforeEach(() => {
  Settings.now = () => AHORA
  vi.clearAllMocks()
  corregir.mockResolvedValue({ timeEntryId: 'te1', totalHours: 8.5, breakMinutes: 30, repetida: false })
})

describe('la lista', () => {
  it('enseña cada descanso; sin permiso, sin «Corregir»; el que se quitó sólo deja su nota', () => {
    const nota = 'Descanso quitado por Ana el 15/12/2026: 11:00 a 11:20. Lo marcó por error'
    montar(
      checada({
        notes: `Llegó en bici\n${nota}`,
        breaks: [descanso('14:00', null), descanso('11:00', '11:00', { id: 'b0', corregidoAt: VISTO })],
      }),
      false,
    )
    expect(screen.getAllByText(/^break\.label/)).toHaveLength(1)
    expect(screen.getByText('break.label: 14:00 → break.unfinished')).toBeInTheDocument()
    expect(screen.getByText(nota)).toBeInTheDocument()
    expect(screen.queryByText('Llegó en bici')).toBeNull()
    expect(screen.queryByText('break.fix')).toBeNull()
  })
})

describe('corregir', () => {
  it('🔴 olvidó terminarlo: manda las horas como se ven (al minuto), el motivo y la versión que se vio; y refresca la lista', async () => {
    const { invalidar } = montar(checada())
    fireEvent.click(screen.getByText('break.fix'))
    expect(guardar()).toBeDisabled() // sin cambiar nada
    escribe('break.end', '14:30')
    expect(screen.getByText(/break\.result.*\\"minutes\\":30/)).toBeInTheDocument()
    expect(guardar()).toBeDisabled() // falta el motivo
    elige('forgot')
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(corregir).toHaveBeenCalledWith('v1', 'te1', 'b1', {
        visto: VISTO,
        despues: { startTime: iso('14:00'), endTime: iso('14:30') },
        motivo: 'break.reasons.forgot',
      }),
    )
    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['attendance'] }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('🔴 la lista se refresca debajo: se corrige contra lo que se leyó al abrir, no contra lo que llegó después', async () => {
    const { refrescar } = montar(checada())
    fireEvent.click(screen.getByText('break.fix'))
    refrescar(checada({ breaks: [descanso('14:00', '15:00', { updatedAt: '2026-12-16T01:00:00.000Z' })] }))
    escribe('break.end', '14:30')
    elige('late')
    fireEvent.click(guardar())
    await waitFor(() => expect(corregir).toHaveBeenCalledTimes(1))
    expect(corregir.mock.calls[0][3]).toMatchObject({ visto: VISTO })
  })

  it('🔴 tres toques mandan uno', async () => {
    let contestar!: () => void
    corregir.mockImplementation(() => new Promise(r => (contestar = () => r({} as never))) as never)
    montar(checada())
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.end', '14:30')
    elige('forgot')
    const boton = guardar()
    fireEvent.click(boton)
    fireEvent.click(boton)
    fireEvent.submit(boton.closest('form')!)
    await waitFor(() => expect(corregir).toHaveBeenCalled())
    await act(async () => contestar())
    expect(corregir).toHaveBeenCalledTimes(1)
  })

  it('turno de noche: la hora que se escribe después de la medianoche es del día siguiente', async () => {
    montar(
      checada({
        clockInTime: iso('20:00'),
        clockOutTime: iso('04:00', '2026-12-16'),
        breaks: [descanso('23:30', null, { endTime: iso('04:00', '2026-12-16') })],
      }),
    )
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.start', '00:15')
    escribe('break.end', '00:45')
    elige('late')
    fireEvent.click(guardar())
    await waitFor(() => expect(corregir).toHaveBeenCalled())
    expect(corregir.mock.calls[0][3].despues).toEqual({ startTime: iso('00:15', '2026-12-16'), endTime: iso('00:45', '2026-12-16') })
  })

  it('en turno: el fin no puede quedar después de ahora, y dice cuándo salen sus horas', () => {
    montar(checada({ clockOutTime: null, totalHours: null, breaks: [descanso('14:00', null)] }))
    fireEvent.click(screen.getByText('break.fix'))
    elige('forgot')
    escribe('break.end', '21:00')
    expect(screen.getByRole('alert')).toHaveTextContent('break.outsideOpen')
    expect(guardar()).toBeDisabled()
    escribe('break.end', '14:30')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/break\.stillIn/)).toBeInTheDocument()
    expect(guardar()).toBeEnabled()
  })

  it('el suyo no lo corrige: lo dice y no deja mandar', () => {
    montar(checada({ staffId: 'gerente' }))
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.end', '14:30')
    elige('forgot')
    expect(screen.getByText('break.own')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    expect(screen.getByText('break.remove')).toBeDisabled()
  })
})

describe('quitar', () => {
  it('🔴 promete las horas que van a quedar: 6:00:12 a 14:00:40 son 8 h 1 min, aunque lo guardado venga redondeado', () => {
    montar(
      checada({
        clockInTime: iso('06:00:12'),
        clockOutTime: iso('14:00:40'),
        totalHours: 6.84,
        breaks: [descanso('10:00', '10:50'), descanso('12:00', '12:20', { id: 'b2' })],
      }),
    )
    fireEvent.click(screen.getAllByText('break.fix')[0])
    fireEvent.click(screen.getByText('break.remove'))
    expect(screen.getByText(/break\.worked/)).toHaveTextContent('\\"hours\\":7,\\"minutes\\":40')
  })

  it('pide confirmarlo aparte y manda null', async () => {
    montar(checada())
    fireEvent.click(screen.getByText('break.fix'))
    fireEvent.click(screen.getByText('break.remove'))
    expect(corregir).not.toHaveBeenCalled()
    expect(screen.getByText(/^break\.removeTitle/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('break.remove'))
    await waitFor(() => expect(corregir).toHaveBeenCalledTimes(1))
    expect(corregir.mock.calls[0][3]).toEqual({ visto: VISTO, despues: null, motivo: 'break.reasons.mistake' })
  })
})

describe('si no se pudo', () => {
  const intentar = async (error: unknown) => {
    corregir.mockRejectedValue(error)
    montar(checada())
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.end', '14:30')
    elige('forgot')
    fireEvent.click(guardar())
    await waitFor(() => expect(toast).toHaveBeenCalled())
  }

  it('🔴 cambió mientras lo veía: lo dice y cierra, para que se vuelva a leer', async () => {
    await intentar({ response: { status: 409, data: { code: 'DESCANSO_CAMBIO', message: 'Ese descanso cambió' } } })
    expect(toast).toHaveBeenCalledWith({ title: 'Ese descanso cambió', variant: 'destructive' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('sin respuesta: conserva lo escrito y se puede repetir', async () => {
    await intentar(new Error('Network Error'))
    expect(toast).toHaveBeenCalledWith({ title: 'add.noAnswer', variant: 'destructive' })
    expect(screen.getByLabelText('break.end')).toHaveValue('14:30')
    await waitFor(() => expect(guardar()).toBeEnabled())
  })
})
