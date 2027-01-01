/** Los descansos de una checada (hz:47a60776:D8 y D7), RENDERIZADOS: horas del NEGOCIO, se manda la versión que se vio y un doble toque manda una. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DateTime, Settings } from 'luxon'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Descansos } from '@/pages/Attendance/Descansos'
import { attendanceService, type TimeEntry, type TimeEntryBreak } from '@/services/attendance.service'

const TZ = 'America/Mexico_City'
vi.mock('@/services/attendance.service', () => ({ attendanceService: { corregirDescanso: vi.fn(), agregarDescanso: vi.fn() } }))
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
const agregar = vi.mocked(attendanceService.agregarDescanso)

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

function montar(entry: TimeEntry, puedeCorregir = true, zona = TZ) {
  const client = new QueryClient()
  const invalidar = vi.spyOn(client, 'invalidateQueries')
  const ui = (e: TimeEntry) => (
    <QueryClientProvider client={client}>
      <Descansos entry={e} venueId="v1" venueTimezone={zona} staffName="Raúl" puedeCorregir={puedeCorregir} />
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
  agregar.mockResolvedValue({ timeEntryId: 'te1', totalHours: 8.5, breakMinutes: 30, repetida: false })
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
    expect(screen.queryByText('break.add')).toBeNull()
  })
})

describe('la comida del turno (hz:c2377907)', () => {
  const comida = (a: string, mas: Partial<TimeEntryBreak> = {}) => checada({ breaks: [descanso('14:05', a, { comida: true, seCerroSola: false, ...mas })] })

  it.each([
    ['la terminó', comida('14:47'), 'break.meal: 14:05 → 14:47'],
    ['no marcó el fin', comida('14:50', { seCerroSola: true }), 'break.meal: 14:05 → 14:50 · break.closedItself'],
  ])('%s', (_caso, entry, dicho) => {
    montar(entry)
    expect(screen.getByText(dicho)).toBeInTheDocument()
  })

  it('sigue comiendo: no enseña una hora que no ha llegado, y al corregirla el fin abre vacío', () => {
    const entry = checada({ clockOutTime: null, totalHours: null, breaks: [descanso('19:40', '20:25', { comida: true, seCerroSola: false })] })
    montar(entry)
    expect(screen.getByText('break.meal: 19:40 → break.eating')).toBeInTheDocument()
    fireEvent.click(screen.getByText('break.fix'))
    expect(screen.getByLabelText('break.start')).toHaveValue('19:40')
    expect(screen.getByLabelText('break.end')).toHaveValue('')
    expect(screen.queryByText(/20:25/)).toBeNull()
  })
})

describe('el que inició y nunca marcó su regreso (hz:47a60776:D7)', () => {
  const sinRegreso = () => checada({ totalHours: 9, breaks: [descanso('14:00:20', '14:00:20', { sinRegreso: true })] })

  it('se lee que no se descontó, no «14:00 → 14:00»', () => {
    montar(sinRegreso(), false)
    expect(screen.getByText('break.label: 14:00, break.noReturn')).toBeInTheDocument()
  })

  // El que no cayó en ningún turno se enseña en el más cercano a su hora, que puede ser el de otro día.
  it.each([
    ['de ayer: dice de qué día es', { clockInTime: iso('14:00') }, iso('10:00', '2026-12-14'), '14/12, 10:00'],
    ['de hoy, antes de su entrada: basta la hora', { clockInTime: iso('14:00') }, iso('10:00'), '10:00'],
    ['de la madrugada de su turno de noche: basta la hora', { clockInTime: iso('22:00', '2026-12-14') }, iso('02:00'), '02:00'],
  ])('%s', (_caso, turno, hora, dicho) => {
    montar(
      checada({ ...turno, clockOutTime: null, breaks: [descanso('14:00', null, { startTime: hora, endTime: hora, sinRegreso: true })] }),
      false,
    )
    expect(screen.getByText(`break.label: ${dicho}, break.noReturn`)).toBeInTheDocument()
  })

  it('🔴 «Corregir» abre con su inicio y sin fin: el gerente sólo pone a qué hora regresó', async () => {
    montar(sinRegreso())
    fireEvent.click(screen.getByText('break.fix'))
    expect(screen.getByLabelText('break.start')).toHaveValue('14:00')
    expect(screen.getByLabelText('break.end')).toHaveValue('')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/14:00, break\.noReturn/, { selector: 'span.block' })).toBeInTheDocument()
    escribe('break.end', '14:30')
    elige('forgot')
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(corregir).toHaveBeenCalledWith('v1', 'te1', 'b1', {
        visto: VISTO,
        despues: { startTime: iso('14:00'), endTime: iso('14:30') },
        motivo: 'break.reasons.forgot',
      }),
    )
  })

  // Buscaba el día alrededor del descanso y no del turno: «Guardar» se quedaba apagado con horas que sí cabían (hz:47a60776:D7).
  it.each(['12:05', '12:00'])('el que es de dos días antes que su turno se corrige con las horas de ese turno (%s)', async inicio => {
    const hora = iso('12:00', '2026-12-13')
    montar(checada({ totalHours: 9, breaks: [descanso('14:00', null, { startTime: hora, endTime: hora, sinRegreso: true })] }))
    fireEvent.click(screen.getByText('break.fix'))
    expect(screen.getByText(/15\/12 · 13\/12, 12:00, break\.noReturn/, { selector: 'span.block' })).toBeInTheDocument()
    escribe('break.start', inicio)
    escribe('break.end', '12:35')
    elige('forgot')
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(corregir).toHaveBeenCalledWith(
        'v1',
        'te1',
        'b1',
        expect.objectContaining({ despues: { startTime: iso(inicio), endTime: iso('12:35') } }),
      ),
    )
  })
})

describe('agregar el que nadie marcó', () => {
  const sinDescansos = (mas: Partial<TimeEntry> = {}) => checada({ totalHours: 9, breaks: [], ...mas })
  const llenar = (de: string, a: string) => {
    escribe('break.start', de)
    escribe('break.end', a)
    elige('unmarked')
  }

  it('🔴 sin ningún descanso sale el botón; dice cuántas horas quedan y manda las horas, el motivo y su llave', async () => {
    const { invalidar } = montar(sinDescansos())
    fireEvent.click(screen.getByText('break.add'))
    expect(screen.getByText(/^break\.addTitle/)).toBeInTheDocument()
    expect(screen.getByLabelText('break.start')).toHaveValue('')
    expect(guardar()).toBeDisabled()
    expect(screen.queryByText('break.remove')).toBeNull() // todavía no hay nada que quitar
    llenar('14:00', '14:30')
    expect(screen.getByText(/break\.worked/)).toHaveTextContent('\\"hours\\":8,\\"minutes\\":30')
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(agregar).toHaveBeenCalledWith('v1', 'te1', {
        llave: expect.stringMatching(/^[\w-]{32,36}$/),
        despues: { startTime: iso('14:00'), endTime: iso('14:30') },
        motivo: 'break.reasons.unmarked',
      }),
    )
    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['attendance'] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(corregir).not.toHaveBeenCalled()
  })

  // Prometía 6 h 55 min y guardaba 6 h 56 min; y en un turno viejo de semanas, más horas de las que caben (Codex, código r16 #3 y #5).
  it.each<[string, Partial<TimeEntry>, number, number]>([
    [
      'lo que dos ya comparten cuenta una vez',
      {
        clockOutTime: iso('17:00'),
        breaks: [descanso('12:00:31', '12:20:14', { id: 'a' }), descanso('12:20:10', '12:35', { id: 'b' })],
      },
      6,
      56,
    ],
    ['nunca más de lo que cabe', { clockInTime: iso('09:00', '2026-11-03') }, 999, 59],
  ])('promete las horas que guarda el servidor: %s', (_, mas, hours, minutes) => {
    montar(sinDescansos(mas))
    fireEvent.click(screen.getByText('break.add'))
    llenar('14:00', '14:30')
    expect(screen.getByText(/break\.worked/)).toHaveTextContent(`"value":"hoursMinutes {\\"hours\\":${hours},\\"minutes\\":${minutes}}"`)
  })

  it('🔴 sin respuesta: conserva lo escrito y repetir manda la MISMA llave; otra ventana, otra', async () => {
    agregar.mockRejectedValueOnce(new Error('Network Error'))
    montar(sinDescansos())
    fireEvent.click(screen.getByText('break.add'))
    llenar('14:00', '14:30')
    fireEvent.click(guardar())
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'add.noAnswer', variant: 'destructive' }))
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(guardar())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByText('break.add'))
    llenar('16:00', '16:10')
    fireEvent.click(guardar())
    await waitFor(() => expect(agregar).toHaveBeenCalledTimes(3))
    const [una, repetida, otra] = agregar.mock.calls.map(c => c[2].llave)
    expect(repetida).toBe(una)
    expect(otra).not.toBe(una)
  })

  it('🔴 ya se había guardado con otras horas: lo dice y cierra, para que se lea cómo quedó', async () => {
    agregar.mockRejectedValue({ response: { status: 409, data: { code: 'DESCANSO_YA_GUARDADO', message: 'Ya se había guardado' } } })
    montar(sinDescansos())
    fireEvent.click(screen.getByText('break.add'))
    llenar('14:00', '15:00')
    fireEvent.click(guardar())
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Ya se había guardado', variant: 'destructive' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('🔴 dice lo que de verdad quedó, con las horas que contestó el servidor: ni una deducción ni las que prometía la ventana', async () => {
    const trabajo = (hours: number, minutes: number) =>
      `break.nowWorked {"value":"hoursMinutes {\\"hours\\":${hours},\\"minutes\\":${minutes}}"}`
    for (const [respuesta, dice] of [
      [{ totalHours: 8.5, repetida: true }, `break.already {"name":"Raúl"}. ${trabajo(8, 30)}`],
      [{ totalHours: 8.5, repetida: false }, `break.added {"name":"Raúl"}. ${trabajo(8, 30)}`],
      // Otra persona movió otro descanso un minuto mientras tanto.
      [{ totalHours: 8.48, repetida: false }, `break.added {"name":"Raúl"}. ${trabajo(8, 29)}`],
      [{ totalHours: 8, repetida: true }, `break.already {"name":"Raúl"}. ${trabajo(8, 0)}`],
      [{ totalHours: null, repetida: false }, 'break.added {"name":"Raúl"}'],
    ] as const) {
      agregar.mockResolvedValueOnce({ timeEntryId: 'te1', breakMinutes: 30, ...respuesta })
      montar(sinDescansos())
      fireEvent.click(screen.getByText('break.add'))
      llenar('14:00', '14:30')
      fireEvent.click(guardar())
      await waitFor(() => expect(toast).toHaveBeenLastCalledWith({ title: dice }))
      cleanup()
    }
  })

  it('🔴 la noche en que se atrasa el reloj: de la segunda 1:30 a las 2:00 son 30 minutos, no hora y media', async () => {
    montar(
      sinDescansos({ clockInTime: '2026-11-01T05:00:00.000Z', clockOutTime: '2026-11-01T11:00:00.000Z', totalHours: 6 }),
      true,
      'America/Tijuana',
    )
    fireEvent.click(screen.getByText('break.add'))
    llenar('01:30', '02:00')
    expect(screen.getByText(/break\.worked/)).toHaveTextContent('\\"hours\\":5,\\"minutes\\":30')
    fireEvent.click(guardar())
    await waitFor(() => expect(agregar).toHaveBeenCalled())
    expect(agregar.mock.calls[0][2].despues).toEqual({ startTime: '2026-11-01T09:30:00.000Z', endTime: '2026-11-01T10:00:00.000Z' })
  })

  it('🔴 esa noche, repetir el de 1:10 a 1:30 que ya había entrado manda las mismas horas: nunca otro en la segunda vuelta', async () => {
    const primera = descanso('01:10', '01:30', { startTime: '2026-11-01T08:10:00.000Z', endTime: '2026-11-01T08:30:00.000Z' })
    montar(
      checada({ clockInTime: '2026-11-01T05:00:00.000Z', clockOutTime: '2026-11-01T11:00:00.000Z', totalHours: 5.67, breaks: [primera] }),
      true,
      'America/Tijuana',
    )
    fireEvent.click(screen.getByText('break.add'))
    llenar('01:10', '01:30')
    fireEvent.click(guardar())
    await waitFor(() => expect(agregar).toHaveBeenCalled())
    expect(agregar.mock.calls[0][2].despues).toEqual({ startTime: '2026-11-01T08:10:00.000Z', endTime: '2026-11-01T08:30:00.000Z' })
  })

  it('turno de noche: las 0:15 son del día siguiente; y fuera de su turno no se manda', async () => {
    montar(sinDescansos({ clockInTime: iso('20:00'), clockOutTime: iso('04:00', '2026-12-16') }))
    fireEvent.click(screen.getByText('break.add'))
    llenar('19:00', '19:30')
    expect(screen.getByRole('alert')).toHaveTextContent('break.outside')
    expect(guardar()).toBeDisabled()
    llenar('00:15', '00:45')
    fireEvent.click(guardar())
    await waitFor(() => expect(agregar).toHaveBeenCalled())
    expect(agregar.mock.calls[0][2].despues).toEqual({ startTime: iso('00:15', '2026-12-16'), endTime: iso('00:45', '2026-12-16') })
  })

  it('se suma a los que ya tiene, y su nota se lee en la lista', () => {
    const nota = 'Descanso agregado por Ana el 15/12/2026: 11:00 a 11:20. No lo marcó'
    montar(checada({ totalHours: 8.67, notes: nota, breaks: [descanso('11:00', '11:20', { corregidoAt: VISTO })] }))
    expect(screen.getByText(nota)).toBeInTheDocument()
    fireEvent.click(screen.getByText('break.add'))
    llenar('14:00', '14:40')
    expect(screen.getByText(/break\.worked/)).toHaveTextContent('\\"hours\\":8,\\"minutes\\":0')
  })

  it('el suyo no lo agrega: lo dice y no deja mandar', () => {
    montar(sinDescansos({ staffId: 'gerente' }))
    fireEvent.click(screen.getByText('break.add'))
    llenar('14:00', '14:30')
    expect(screen.getByText('break.addOwn')).toBeInTheDocument()
    expect(screen.getByLabelText('break.start')).toBeDisabled() // que no lo llene en vano
    expect(guardar()).toBeDisabled()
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

describe('la vista previa y las horas raras', () => {
  it('🔴 con otro descanso que acaba en el mismo minuto, promete lo que el servidor guarda: 8 h 15 min', () => {
    montar(checada({ totalHours: 4.74, breaks: [descanso('14:00:20', '18:00'), descanso('13:45', '14:00:45', { id: 'b2' })] }))
    fireEvent.click(screen.getAllByText('break.fix')[0])
    escribe('break.end', '14:30')
    expect(screen.getByText(/break\.worked/)).toHaveTextContent('\\"hours\\":8,\\"minutes\\":15')
  })

  // Tijuana: el 8-mar-2026 a las 2:00 el reloj se adelanta a las 3:00; el 1-nov-2026 a las 2:00 regresa a la 1:00.
  const TIJUANA = 'America/Tijuana'
  const nocturno = (de: string, a: string, entra: string, sale: string) =>
    montar(
      checada({ clockInTime: entra, clockOutTime: sale, breaks: [{ id: 'b1', startTime: de, endTime: a, updatedAt: VISTO }] }),
      true,
      TIJUANA,
    )

  it('🔴 una hora que no existió esa noche se dice y no se manda otra en su lugar', () => {
    nocturno('2026-03-08T09:30:00.000Z', '2026-03-08T11:00:00.000Z', '2026-03-08T06:00:00.000Z', '2026-03-08T14:00:00.000Z') // 1:30 a 4:00
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.end', '02:30')
    elige('late')
    expect(screen.getByRole('alert')).toHaveTextContent('add.noSuchTime')
    expect(guardar()).toBeDisabled()
    escribe('break.end', '03:10')
    expect(guardar()).toBeEnabled()
  })

  it('🔴 una hora que pasó dos veces es la del descanso, no siempre la primera', async () => {
    nocturno('2026-11-01T09:10:00.000Z', '2026-11-01T12:00:00.000Z', '2026-11-01T05:00:00.000Z', '2026-11-01T14:00:00.000Z') // la 2.ª 1:10 a 4:00
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.start', '01:05')
    escribe('break.end', '01:30')
    elige('late')
    fireEvent.click(guardar())
    await waitFor(() => expect(corregir).toHaveBeenCalled())
    expect(corregir.mock.calls[0][3].despues).toEqual({ startTime: '2026-11-01T09:05:00.000Z', endTime: '2026-11-01T09:30:00.000Z' })
  })

  it('🔴 y el fin también es el del descanso: de 0:50 a la segunda 1:40, puesto en 1:30, sigue siendo la segunda', async () => {
    nocturno('2026-11-01T07:50:00.000Z', '2026-11-01T09:40:00.000Z', '2026-11-01T05:00:00.000Z', '2026-11-01T14:00:00.000Z')
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.end', '01:30')
    elige('late')
    fireEvent.click(guardar())
    await waitFor(() => expect(corregir).toHaveBeenCalled())
    expect(corregir.mock.calls[0][3].despues).toEqual({ startTime: '2026-11-01T07:50:00.000Z', endTime: '2026-11-01T09:30:00.000Z' })
  })

  it('🔴 pero nunca una que ya es después de su salida: salió a la primera 1:55 y el fin de 1:50 se corrige a 1:10', async () => {
    nocturno('2026-11-01T07:50:00.000Z', '2026-11-01T08:50:00.000Z', '2026-11-01T05:00:00.000Z', '2026-11-01T08:55:00.000Z')
    fireEvent.click(screen.getByText('break.fix'))
    escribe('break.end', '01:10')
    elige('late')
    fireEvent.click(guardar())
    await waitFor(() => expect(corregir).toHaveBeenCalled())
    expect(corregir.mock.calls[0][3].despues).toEqual({ startTime: '2026-11-01T07:50:00.000Z', endTime: '2026-11-01T08:10:00.000Z' })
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

  it('🔴 el motivo que se guarda está a la vista al confirmar, y se puede cambiar', async () => {
    montar(checada())
    fireEvent.click(screen.getByText('break.fix'))
    fireEvent.click(screen.getByText('break.remove'))
    expect(screen.getByLabelText('break.reasons.mistake')).toBeChecked()
    elige('other')
    expect(screen.getByText('break.remove').closest('button')).toBeDisabled()
    escribe('break.otherReason', 'No salió a comer')
    fireEvent.click(screen.getByText('break.remove'))
    await waitFor(() => expect(corregir).toHaveBeenCalled())
    expect(corregir.mock.calls[0][3].motivo).toBe('No salió a comer')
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
