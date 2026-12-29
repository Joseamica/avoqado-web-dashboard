import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EditClassSessionDialog } from '../components/EditClassSessionDialog'

const m = vi.hoisted(() => ({ session: vi.fn(), team: vi.fn(), update: vi.fn(), preview: vi.fn(), undo: vi.fn(), remove: vi.fn(), cancel: vi.fn() }))
const toast = vi.hoisted(() => vi.fn())
const access = vi.hoisted(() => ({ allowed: ['reservations:read', 'reservations:update'] as string[] }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    // El título de «Sí llegó» lleva nombre, clase y hora, y «y N más» lleva el número: se ven en la salida para poder afirmarlos.
    t: (k: string, o?: { defaultValue?: string }) =>
      o?.defaultValue ?? ((k === 'undoNoShow.title' || k === 'undoNoShow.rosterMore' || k === 'classSession.removeConfirmTitle') && o ? `${k}:${JSON.stringify(o)}` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: (p: string) => access.allowed.includes(p) }) }))
vi.mock('@/utils/datetime', () => ({
  useVenueDateTime: () => ({
    venueTimezone: 'America/Mexico_City',
    formatTime: (d: string) => d.split('T')[1].substring(0, 5),
    formatDate: (d: string) => d.split('T')[0],
  }),
}))
vi.mock('@/services/reservation.service', () => ({
  default: { previewUndoNoShow: (...a: unknown[]) => m.preview(...a), undoNoShow: (...a: unknown[]) => m.undo(...a) },
}))
vi.mock('../components/PagoDeClaseCard', () => ({ PagoDeClaseCard: () => <div>tarjeta de pago</div> }))
// El TimePicker real llama onChange al elegir de su lista AUNQUE sea la misma hora (time-picker.tsx: handleSelect no
// compara); este doble hace lo mismo con cada cambio, para probar que elegir la misma hora no mueve nada.
vi.mock('@/components/ui/time-picker', () => ({
  TimePicker: ({ id, value, onChange, disabled }: { id?: string; value?: string; onChange?: (t: string) => void; disabled?: boolean }) => (
    <>
      <input id={id} value={value ?? ''} disabled={disabled} onChange={e => onChange?.(e.target.value)} />
      {/* Como elegir de la lista la hora que ya está: onChange con el MISMO valor. */}
      <button type="button" onClick={() => onChange?.(value ?? '')}>
        {`elegir otra vez ${id}`}
      </button>
    </>
  ),
}))
const excel = vi.hoisted(() => vi.fn())
vi.mock('@/utils/export', () => ({ exportToExcel: (...a: unknown[]) => excel(...a) }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: () => m.team() } }))
vi.mock('@/services/classSession.service', () => ({
  default: {
    getClassSession: () => m.session(),
    updateClassSession: (...a: unknown[]) => m.update(...a),
    removeAttendee: (...a: unknown[]) => m.remove(...a),
    cancelClassSession: (...a: unknown[]) => m.cancel(...a),
  },
}))

const ANA = { staffId: 's-ana', firstName: 'Ana', lastName: 'Martínez' }
const clase = (extra: Record<string, unknown> = {}) => ({
  id: 's1',
  startsAt: '2026-09-28T14:00:00.000Z',
  endsAt: '2026-09-28T15:00:00.000Z',
  capacity: 12,
  enrolled: 8,
  status: 'SCHEDULED',
  assignedStaffId: 's-ana',
  assignedStaff: { id: 's-ana', firstName: 'Ana', lastName: 'Martínez' },
  internalNotes: '',
  product: { name: 'Yoga', duration: 60 },
  reservations: Array.from({ length: 8 }, (_, i) => ({ id: `r${i}`, guestName: `Cliente ${i}`, partySize: 1 })),
  ...extra,
})
/** Una promesa que se suelta a mano: el equipo llega DESPUÉS de la clase (la carrera de «Abrir la clase», QA N1). */
function diferida<T>() {
  let soltar: (v: T) => void = () => undefined
  const promesa = new Promise<T>(r => {
    soltar = r
  })
  return { promesa, soltar }
}
const cerrar = vi.fn()
const pintar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <EditClassSessionDialog open onOpenChange={cerrar} sessionId="s1" />
      </QueryClientProvider>,
      { wrapper: MemoryRouter },
    ),
  }
}
const escribirNota = () =>
  fireEvent.change(screen.getByLabelText(/form\.fields\.internalNotes/), { target: { value: 'Llegó tarde la instructora' } })

beforeEach(() => {
  vi.clearAllMocks()
  m.session.mockResolvedValue(clase())
  m.team.mockResolvedValue({ data: [ANA] })
  m.update.mockResolvedValue(clase())
  access.allowed = ['reservations:read', 'reservations:update', 'reservations:cancel']
})

describe('EditClassSessionDialog', () => {
  it('el cuerpo se desplaza y el pie («Guardar») queda fuera de él, siempre a la vista (QA bloque B, defecto 1)', async () => {
    pintar()
    const cuerpo = await screen.findByTestId('class-session-body')
    expect(cuerpo).toHaveClass('overflow-y-auto', 'min-h-0', 'flex-1')
    // El diálogo no pasa de la pantalla.
    expect(screen.getByRole('dialog').className).toMatch(/max-h-\[90dvh\]/)
    // La tarjeta de pago y los asistentes van DENTRO del cuerpo; «Guardar» y «Cancelar», fuera.
    expect(cuerpo).toContainElement(screen.getByText('tarjeta de pago'))
    expect(cuerpo).toContainElement(screen.getByText('Cliente 7'))
    expect(cuerpo).not.toContainElement(screen.getByRole('button', { name: 'actions.save' }))
  })

  it('si el equipo llega DESPUÉS de la clase, el campo muestra a la coach y guardar NO le quita la coach (QA N1)', async () => {
    const equipo = diferida<{ data: (typeof ANA)[] }>()
    m.team.mockReturnValue(equipo.promesa)
    pintar()
    await screen.findByTestId('class-session-body')
    equipo.soltar({ data: [ANA] })
    await waitFor(() => expect(screen.getByRole('combobox', { name: /form\.fields\.staff/ })).toHaveTextContent('Ana Martínez'))
    escribirNota()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo).not.toHaveProperty('assignedStaffId')
    expect(cuerpo.internalNotes).toBe('Llegó tarde la instructora')
  })

  it('aun sin el nombre de la coach en la clase, el valor no se «corrige» a vacío mientras llega el equipo', async () => {
    m.session.mockResolvedValue(clase({ assignedStaff: null }))
    const equipo = diferida<{ data: (typeof ANA)[] }>()
    m.team.mockReturnValue(equipo.promesa)
    pintar()
    await screen.findByTestId('class-session-body')
    equipo.soltar({ data: [ANA] })
    await waitFor(() => expect(screen.getByRole('combobox', { name: /form\.fields\.staff/ })).toHaveTextContent('Ana Martínez'))
  })

  it('una coach que no está en la lista del equipo se sigue viendo, y guardar sin tocar el campo no la manda', async () => {
    m.team.mockResolvedValue({ data: [] })
    pintar()
    await waitFor(() => expect(screen.getByRole('combobox', { name: /form\.fields\.staff/ })).toHaveTextContent('Ana Martínez'))
    escribirNota()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('assignedStaffId')
  })

  it('una clase de 50 min con un producto de 60: abrir y guardar una nota NO toca su horario (ni startsAt ni endsAt)', async () => {
    m.session.mockResolvedValue(clase({ startsAt: '2026-09-28T14:00:00.000Z', endsAt: '2026-09-28T14:50:00.000Z' }))
    pintar()
    await screen.findByTestId('class-session-body')
    await waitFor(() => expect(screen.getByLabelText(/form\.fields\.internalNotes/)).toBeInTheDocument())
    escribirNota()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    const cuerpo = m.update.mock.calls[0][2]
    expect(cuerpo).not.toHaveProperty('startsAt')
    expect(cuerpo).not.toHaveProperty('endsAt')
    expect(cuerpo).not.toHaveProperty('capacity')
  })

  it('cambiar la hora de inicio SÍ recalcula el fin con la duración del producto y manda el horario nuevo', async () => {
    m.session.mockResolvedValue(clase({ startsAt: '2026-09-28T14:00:00.000Z', endsAt: '2026-09-28T14:50:00.000Z' }))
    pintar()
    const inicio = (await screen.findByLabelText(/form\.fields\.startTime/)) as HTMLInputElement
    await waitFor(() => expect(inicio).toHaveValue('08:00'))
    fireEvent.change(inicio, { target: { value: '09:00' } })
    fireEvent.blur(inicio)
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    // 09:00 en CDMX = 15:00 UTC; producto de 60 min ⇒ 16:00 UTC.
    expect(m.update.mock.calls[0][2]).toMatchObject({ startsAt: '2026-09-28T15:00:00.000Z', endsAt: '2026-09-28T16:00:00.000Z' })
  })

  it('elegir la MISMA hora de inicio no recalcula el fin ni manda el horario', async () => {
    m.session.mockResolvedValue(clase({ startsAt: '2026-09-28T14:00:00.000Z', endsAt: '2026-09-28T14:50:00.000Z' }))
    pintar()
    const inicio = (await screen.findByLabelText(/form\.fields\.startTime/)) as HTMLInputElement
    await waitFor(() => expect(inicio).toHaveValue('08:00'))
    fireEvent.click(screen.getByRole('button', { name: 'elegir otra vez edit-startTime' }))
    escribirNota()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('startsAt')
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('endsAt')
  })

  it('la nota sólo viaja si cambió: cambiar sólo el horario no reescribe la nota (otra persona pudo editarla)', async () => {
    m.session.mockResolvedValue(clase({ internalNotes: 'Nota de otra persona' }))
    pintar()
    const inicio = (await screen.findByLabelText(/form\.fields\.startTime/)) as HTMLInputElement
    await waitFor(() => expect(inicio).toHaveValue('08:00'))
    fireEvent.change(inicio, { target: { value: '09:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    expect(m.update.mock.calls[0][2]).toHaveProperty('startsAt')
    expect(m.update.mock.calls[0][2]).not.toHaveProperty('internalNotes')
  })

  it('si la clase se vuelve a pedir con el diálogo abierto, lo que se estaba editando NO se pierde', async () => {
    const { qc } = pintar()
    await screen.findByTestId('class-session-body')
    escribirNota()
    m.session.mockResolvedValue(clase({ internalNotes: 'Nota que llegó del server', capacity: 15 }))
    await qc.refetchQueries({ queryKey: ['class-session', 'v1', 's1'] })
    // La pantalla ya pinta el dato nuevo (cupo 15)…
    await waitFor(() => expect(screen.getByText('8/15')).toBeInTheDocument())
    // …y aun así la nota que se estaba escribiendo sigue ahí.
    expect(screen.getByLabelText(/form\.fields\.internalNotes/)).toHaveValue('Llegó tarde la instructora')
  })

  it('sin cambios sin guardar, un dato nuevo del server sí se muestra', async () => {
    const { qc } = pintar()
    await screen.findByTestId('class-session-body')
    m.session.mockResolvedValue(clase({ internalNotes: 'Nota que llegó del server' }))
    await qc.refetchQueries({ queryKey: ['class-session', 'v1', 's1'] })
    await waitFor(() => expect(screen.getByLabelText(/form\.fields\.internalNotes/)).toHaveValue('Nota que llegó del server'))
  })

  it('quitar la coach A PROPÓSITO («Sin asignar») sí manda null', async () => {
    pintar()
    await waitFor(() => expect(screen.getByRole('combobox', { name: /form\.fields\.staff/ })).toHaveTextContent('Ana Martínez'))
    // El <select> nativo que Radix pone para el formulario: es el camino del cambio que hace la persona.
    const nativo = document.querySelector('select') as HTMLSelectElement
    fireEvent.change(nativo, { target: { value: 'none' } })
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    expect(m.update.mock.calls[0][2]).toHaveProperty('assignedStaffId', null)
  })
// D4 — las faltas viven APARTE de los asistentes (`noShows`): se listan debajo, con «Sí llegó», aunque la clase ya haya terminado.
describe('EditClassSessionDialog — lista de faltas y «Sí llegó»', () => {
  const falta = (extra: Record<string, unknown> = {}) => ({
    id: 'n1',
    confirmationCode: 'RES-N1',
    partySize: 1,
    guestName: 'Karla R.',
    guestPhone: '+5215550001111',
    customer: null,
    noShowAt: '2026-09-28T14:10:00.000Z',
    status: 'NO_SHOW',
    aggregatorBooking: null,
    ...extra,
  })

  it('pinta las faltas debajo de los asistentes con su etiqueta y «Sí llegó», sin tocar el cupo', async () => {
    m.session.mockResolvedValue(clase({ noShows: [falta()] }))
    pintar()

    const cuerpo = await screen.findByTestId('class-session-body')
    const fila = within(cuerpo).getByText('Karla R.').closest('div[class*="rounded-md"]') as HTMLElement
    expect(within(fila).getByText('status.NO_SHOW')).toBeInTheDocument()
    expect(within(fila).getByRole('button', { name: 'undoNoShow.button' })).toBeInTheDocument()
    // Los asistentes y el cupo siguen igual que antes (8/12): una falta no cuenta.
    expect(within(cuerpo).getByText('Cliente 7')).toBeInTheDocument()
    expect(within(cuerpo).getByText('8/12')).toBeInTheDocument()
  })

  it('una clase COMPLETED sigue enseñando las faltas con «Sí llegó» (la corrección se hace después de la clase)', async () => {
    m.session.mockResolvedValue(clase({ status: 'COMPLETED', noShows: [falta()] }))
    pintar()

    expect(await screen.findByRole('button', { name: 'undoNoShow.button' })).toBeInTheDocument()
    // Ya no se puede editar la clase…
    expect(screen.queryByRole('button', { name: 'actions.save' })).toBeNull()
  })

  // hz:0e9fdf20:D10: «Guardar» pide reservations:update; «Cancelar clase» y quitar a alguien, reservations:cancel (como el SERVIDOR).
  it.each([
    ['sólo ver', [], false, false],
    ['editar sin cancelar', ['reservations:update'], true, false],
    ['cancelar sin editar', ['reservations:cancel'], false, true],
    ['los dos', ['reservations:update', 'reservations:cancel'], true, true],
  ] as const)('🔴 con permiso de %s sale sólo lo que el SERVIDOR deja', async (_caso, permisos, edita, cancela) => {
    access.allowed = ['reservations:read', ...permisos]
    pintar()
    await screen.findByText('Cliente 7')

    expect(!!screen.queryByRole('button', { name: 'actions.save' })).toBe(edita)
    expect((screen.getByLabelText(/form\.fields\.internalNotes/) as HTMLTextAreaElement).disabled).toBe(!edita)
    expect(!!screen.queryByRole('button', { name: 'Cancelar clase' })).toBe(cancela)
    expect(screen.queryAllByRole('button', { name: 'Quitar de la clase' })).toHaveLength(cancela ? 8 : 0)
  })

  it('una falta de un pase (aggregatorBooking) lleva la etiqueta «Pase» y NO lleva «Sí llegó»', async () => {
    m.session.mockResolvedValue(clase({ noShows: [falta({ aggregatorBooking: { id: 'a1', provider: 'TOTALPASS' } })] }))
    pintar()

    await screen.findByText('Karla R.')
    expect(screen.getByText('undoNoShow.pass')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'undoNoShow.button' })).toBeNull()
  })

  it('sin reservations:update se ve la falta pero no «Sí llegó»', async () => {
    access.allowed = ['reservations:read']
    m.session.mockResolvedValue(clase({ noShows: [falta()] }))
    pintar()

    await screen.findByText('Karla R.')
    expect(screen.queryByRole('button', { name: 'undoNoShow.button' })).toBeNull()
  })

  it('si hay más faltas que las que trae la lista (noShowsTotal > noShows.length) cierra con «y N más»', async () => {
    m.session.mockResolvedValue(clase({ noShows: [falta(), falta({ id: 'n2', guestName: 'Pedro G.' })], noShowsTotal: 5 }))
    pintar()

    expect(await screen.findByText('undoNoShow.rosterMore:{"count":3}')).toBeInTheDocument()
  })

  it.each([
    ['el total es igual a lo que trae la lista', { noShows: [falta()], noShowsTotal: 1 }],
    ['el servidor no manda el total (server anterior)', { noShows: [falta()] }],
  ])('sin «y N más» cuando %s', async (_caso, extra) => {
    m.session.mockResolvedValue(clase(extra))
    pintar()

    await screen.findByText('Karla R.')
    expect(screen.queryByText(/^undoNoShow\.rosterMore/)).toBeNull()
  })

  it('una clase sin faltas (o de un server anterior, sin `noShows`) no pinta la sección', async () => {
    m.session.mockResolvedValue(clase())
    pintar()

    await screen.findByTestId('class-session-body')
    expect(screen.queryByText('undoNoShow.rosterTitle')).toBeNull()
  })

  it('«Sí llegó» desde la lista confirma, deshace esa reserva y refresca la clase', async () => {
    m.session.mockResolvedValue(clase({ noShows: [falta({ customer: { id: 'c1', firstName: 'Karla', lastName: 'Rodríguez', phone: null } })] }))
    m.preview.mockResolvedValue({ plan: { creditToReconsume: 1, clearFee: false, restoreDeposit: false, pending: [] } })
    m.undo.mockResolvedValue({
      outcome: 'UNDONE',
      reservation: {},
      plan: {},
      correction: { id: 'c1', pending: [], resolvedAt: null },
    })
    const { qc } = pintar()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    fireEvent.click(await screen.findByRole('button', { name: 'undoNoShow.button' }))

    const dialogo = await screen.findByRole('alertdialog')
    expect(m.preview).toHaveBeenCalledWith('v1', 'n1')
    // La confirmación nombra a la persona, la clase y la hora de la CLASE (14:00 UTC en el mock).
    expect(within(dialogo).getByText('undoNoShow.title:{"name":"Karla Rodríguez","className":"Yoga","time":"14:00"}')).toBeInTheDocument()
    fireEvent.click(within(dialogo).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() => expect(m.undo).toHaveBeenCalledWith('v1', 'n1'))
    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['class-session', 'v1', 's1'] }))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['reservation', 'v1', 'n1'] })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['reservations', 'v1'] })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['class-sessions', 'v1'] })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['reservation-calendar', 'v1'] })
  })

  it('🔴 «Sí llegó» sin respuesta: dice que no se supo si quedó, no «error», y relee la clase', async () => {
    m.session.mockResolvedValue(clase({ noShows: [falta()] }))
    m.preview.mockResolvedValue({ plan: { creditToReconsume: 0, clearFee: false, restoreDeposit: false, pending: [] } })
    m.undo.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' })
    const { qc } = pintar()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    fireEvent.click(await screen.findByRole('button', { name: 'undoNoShow.button' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'undoNoShow.confirm' }))

    await waitFor(() => expect(toast.mock.calls).toEqual([[{ title: 'detail.unknownOutcome' }]]))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['class-session', 'v1', 's1'] })
  })
})
})

// hz:ea4f509b:D2 (Codex r5 #2): la «×» con la lista vieja (a esa persona la cambiaron de clase) ya no deja la lista igual.
describe('EditClassSessionDialog — quitar a alguien con la lista vieja', () => {
  it('🔴 409 RESERVATION_CHANGED → avisa con el texto del servidor y la lista se recarga sola', async () => {
    m.remove.mockRejectedValue({
      response: {
        status: 409,
        data: {
          code: 'RESERVATION_CHANGED',
          message: 'La reserva cambió: ahora es Yoga jue 1 de oct, 10:00 (RES-2). Revisa y vuelve a intentarlo.',
        },
      },
    })
    const { qc } = pintar()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    const quitar = await screen.findAllByRole('button', { name: 'Quitar de la clase' })
    fireEvent.click(quitar[0])
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'classSession.removeConfirm' }))

    await waitFor(() => expect(m.remove).toHaveBeenCalledWith('v1', 's1', 'r0'))
    await waitFor(() => expect(invalidar).toHaveBeenCalledWith({ queryKey: ['class-session', 'v1', 's1'] }))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['class-sessions', 'v1'] })
  })
})

// hz:0e9fdf20:D1 — con la clase empezada, quitarla devolvería un anticipo que quizá ya le descontaron en la caja.
describe('EditClassSessionDialog — quitar a alguien con su anticipo sin usar', () => {
  it('409 DEPOSIT_NEEDS_ANSWER → enseña lo que dice el SERVIDOR, y su nombre abre su reserva, que es donde se contesta', async () => {
    const message = 'Cliente 0 trae $300.00 de anticipo y su cita ya empezó. Primero di qué pasó en la caja'
    m.remove.mockRejectedValue({ response: { status: 409, data: { code: 'DEPOSIT_NEEDS_ANSWER', message } } })
    pintar()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Quitar de la clase' }))[0])
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'classSession.removeConfirm' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: message, variant: 'destructive' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.getByRole('link', { name: 'Cliente 0' }).getAttribute('href')).toBe('/venues/mi-negocio/reservations/r0')
  })

  it('el nombre abre su reserva en otra pestaña (los cambios sin guardar de la clase se quedan), también el de una falta', async () => {
    const falta = { id: 'n1', partySize: 1, guestName: 'Karla R.', guestPhone: null, customer: null, status: 'NO_SHOW' }
    m.session.mockResolvedValue(clase({ noShows: [falta] }))
    pintar()
    const ligas = [await screen.findByRole('link', { name: 'Cliente 0' }), screen.getByRole('link', { name: 'Karla R.' })]
    expect(ligas.map(l => [l.getAttribute('href'), l.getAttribute('target')])).toEqual([
      ['/venues/mi-negocio/reservations/r0', '_blank'],
      ['/venues/mi-negocio/reservations/n1', '_blank'],
    ])
  })
})

// hz:6dab954e:D2 — la ✕ quitaba al instante y a la alumna ya le llega aviso: un toque por error no se puede deshacer.
describe('EditClassSessionDialog — la ✕ pregunta antes de quitar', () => {
  const tocarX = async () => {
    fireEvent.click((await screen.findAllByRole('button', { name: 'Quitar de la clase' }))[0])
    return screen.findByRole('alertdialog')
  }

  // hz:fefe1a4f:D4 — la respuesta de «Guardar» cierra el editor y se llevaba esta pregunta, recién abierta.
  it('mientras se guarda la clase no deja empezar a quitar a nadie', async () => {
    const guardado = diferida<ReturnType<typeof clase>>()
    m.update.mockReturnValue(guardado.promesa)
    pintar()
    await screen.findByTestId('class-session-body')
    escribirNota()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
    await waitFor(() => expect(m.update).toHaveBeenCalled())
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Quitar de la clase' })[0]).toBeDisabled())
    await act(async () => guardado.soltar(clase()))
  })

  it('🔴 un toque en la ✕ no quita: pregunta a quién y avisa que le llega mensaje; «cancelar» no manda nada', async () => {
    pintar()
    const confirmacion = await tocarX()

    expect(within(confirmacion).getByText('classSession.removeConfirmTitle:{"name":"Cliente 0"}')).toBeInTheDocument()
    expect(within(confirmacion).getByText('classSession.removeConfirmDescription')).toBeInTheDocument()
    fireEvent.click(within(confirmacion).getByRole('button', { name: 'cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(m.remove).not.toHaveBeenCalled()
  })

  it('🔴 «Sí, quitar»: un solo envío aunque se toque dos veces, en gris hasta que contesta, y luego se cierra', async () => {
    const respuesta = diferida<unknown>()
    m.remove.mockReturnValue(respuesta.promesa)
    pintar()
    const confirmacion = await tocarX()
    const boton = within(confirmacion).getByRole('button', { name: 'classSession.removeConfirm' })
    act(() => {
      boton.click()
      boton.click()
    })

    expect(await within(confirmacion).findByRole('button', { name: 'classSession.removing' })).toBeDisabled()
    expect(m.remove).toHaveBeenCalledTimes(1)
    respuesta.soltar(undefined)
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(cerrar).not.toHaveBeenCalled()
  })

  it('a quien reservó con un pase no se le promete un aviso que no recibe', async () => {
    m.session.mockResolvedValue(clase({ reservations: [{ id: 'r0', guestName: 'Socia', partySize: 1, aggregatorBooking: { id: 'a1' } }] }))
    pintar()
    const confirmacion = await tocarX()
    expect(within(confirmacion).getByText('classSession.removeConfirmDescriptionPass')).toBeInTheDocument()
  })

  it('sin respuesta no se afirma nada: avisa que no se supo y recarga la lista', async () => {
    m.remove.mockRejectedValue({ request: {} })
    const { qc } = pintar()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    fireEvent.click(within(await tocarX()).getByRole('button', { name: 'classSession.removeConfirm' }))

    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'classSession.removeUnknownOutcome', variant: 'destructive' }))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['class-session', 'v1', 's1'] })
  })
})

// QA r9 (WARN, red lenta): «Sí, cancelar» cerraba la confirmación al tocarla. Ahora se queda abierta en gris con «Cancelando…» hasta
// que el SERVIDOR contesta; si falla, sigue abierta con el aviso.
describe('EditClassSessionDialog — «Sí, cancelar» espera a la respuesta', () => {
  const abrirConfirmacion = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar clase' }))
    const confirmacion = await screen.findByRole('alertdialog')
    fireEvent.click(within(confirmacion).getByRole('button', { name: 'Sí, cancelar' }))
    return confirmacion
  }

  it('🔴 mientras contesta: la confirmación sigue abierta, en gris con «Cancelando…» y un solo envío; al contestar se cierra todo', async () => {
    const respuesta = diferida<unknown>()
    m.cancel.mockReturnValue(respuesta.promesa)
    pintar()
    const confirmacion = await abrirConfirmacion()

    const boton = await within(confirmacion).findByRole('button', { name: 'Cancelando…' })
    expect(boton).toBeDisabled()
    fireEvent.click(boton)
    expect(m.cancel).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alertdialog')).toBeDefined()

    respuesta.soltar({ id: 's1', status: 'CANCELLED' })
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))
  })

  it('🔴 si el SERVIDOR contesta que no: sigue abierta con el aviso y se puede volver a intentar', async () => {
    m.cancel.mockRejectedValue({ response: { status: 422, data: { message: 'No se pudo cancelar la clase' } } })
    pintar()
    const confirmacion = await abrirConfirmacion()

    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se pudo cancelar la clase' })))
    expect(screen.getByRole('alertdialog')).toBeDefined()
    expect(within(confirmacion).getByRole('button', { name: 'Sí, cancelar' })).not.toBeDisabled()
    expect(cerrar).not.toHaveBeenCalled()

    // Codex r10 #2: el segundo toque, tras el fallo, sí vuelve a mandar la cancelación.
    m.cancel.mockResolvedValue({ id: 's1', status: 'CANCELLED' })
    fireEvent.click(within(confirmacion).getByRole('button', { name: 'Sí, cancelar' }))
    await waitFor(() => expect(m.cancel).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))
  })

  // hz:ea4f509b:D2 (Codex r12 #6, r13): sin respuesta, con el plazo vencido, un 5xx o un 429, no se sabe si se canceló. Un solo envío;
  // la confirmación se cierra, la clase se vuelve a leer sin lo de antes en pantalla y sale un aviso que no afirma nada.
  it.each([
    ['sin red', { message: 'Network Error' }],
    ['se acabó el plazo', { code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' }],
    ['5xx', { response: { status: 500, data: { message: 'Error interno' } } }],
    ['429', { response: { status: 429, data: { message: 'Demasiadas solicitudes' } } }],
  ])('🔴 %s: la confirmación se cierra, la clase se relee sin datos viejos y dice que no se supo', async (_, error) => {
    m.cancel.mockRejectedValue(error)
    pintar()
    await screen.findByRole('button', { name: 'Cancelar clase' })
    const lectura = diferida<unknown>()
    m.session.mockReturnValue(lectura.promesa)
    await abrirConfirmacion()

    await screen.findByText('No supimos si la clase se canceló; puede tardar unos segundos en verse. Revisa la clase antes de repetirlo.')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(m.cancel).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()
    expect(cerrar).not.toHaveBeenCalled()
    // Mientras llega la lectura nueva, nada de lo de antes: ni sus botones ni sus asistentes.
    expect(screen.queryByRole('button', { name: 'Cancelar clase' })).toBeNull()
    expect(screen.queryByText('Cliente 0')).toBeNull()

    lectura.soltar(clase({ status: 'CANCELLED' }))
    await screen.findByText('Cancelada')
    expect(screen.getByText('No supimos si la clase se canceló; puede tardar unos segundos en verse. Revisa la clase antes de repetirlo.')).toBeTruthy()
  })

  // Codex r13 #1: con el navegador ya sin red, la mutación no puede quedar en pausa antes de mandar (el plazo nunca arrancaría y
  // «Cancelando…» se quedaría con todo en gris, para mandarse sola al volver la red). Manda, falla y se dice.
  it('🔴 con el navegador sin red: manda al tocar, sale de «Cancelando…» y dice que no se supo', async () => {
    m.cancel.mockRejectedValue({ message: 'Network Error' })
    pintar()
    await screen.findByRole('button', { name: 'Cancelar clase' })
    onlineManager.setOnline(false)
    try {
      await abrirConfirmacion()
      await screen.findByText('No supimos si la clase se canceló; puede tardar unos segundos en verse. Revisa la clase antes de repetirlo.')
      expect(m.cancel).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('button', { name: 'Cancelando…' })).toBeNull()
      // Codex r14 #1: la relectura queda en pausa sin red (ni cargando ni con error): el editor no se queda vacío.
      await screen.findByText('No pudimos cargar la clase.')
      expect(screen.getByRole('button', { name: 'retry' })).toBeTruthy()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  // Codex r13 #2: si tras la duda la lectura de la clase también falla, el editor no se queda vacío: lo dice y deja reintentar.
  it('🔴 si la relectura tras la duda falla: «No pudimos cargar la clase.» con «Reintentar», que vuelve a leer', async () => {
    m.cancel.mockRejectedValue({ message: 'Network Error' })
    pintar()
    await screen.findByRole('button', { name: 'Cancelar clase' })
    m.session.mockRejectedValueOnce({ message: 'Network Error' })
    await abrirConfirmacion()

    await screen.findByText('No pudimos cargar la clase.')
    expect(screen.getByText('No supimos si la clase se canceló; puede tardar unos segundos en verse. Revisa la clase antes de repetirlo.')).toBeTruthy()
    m.session.mockResolvedValue(clase({ status: 'CANCELLED' }))
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    await screen.findByText('Cancelada')
    expect(screen.queryByText('No pudimos cargar la clase.')).toBeNull()
  })

  it('🔴 tras cancelar, la confirmación se cierra: la siguiente clase que se abra no la trae abierta (Codex r10 #2)', async () => {
    m.cancel.mockResolvedValue({ id: 's1', status: 'CANCELLED' })
    const { qc, rerender } = pintar()
    await abrirConfirmacion()
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))

    m.session.mockResolvedValue(clase({ id: 's2' }))
    rerender(
      <QueryClientProvider client={qc}>
        <EditClassSessionDialog open onOpenChange={cerrar} sessionId="s2" />
      </QueryClientProvider>,
    )
    await screen.findByRole('button', { name: 'Cancelar clase' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  // Codex r11 #3: la confirmación es de ESTE editor abierto. Cerrarlo (Esc, la X, otra clase) la cierra; al volver a abrir no aparece.
  it('🔴 cerrar el editor con la confirmación abierta la cierra: al volver a abrirlo no aparece', async () => {
    const { qc, rerender } = pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar clase' }))
    await screen.findByRole('alertdialog')

    const con = (open: boolean) => (
      <QueryClientProvider client={qc}>
        <EditClassSessionDialog open={open} onOpenChange={cerrar} sessionId="s1" />
      </QueryClientProvider>
    )
    rerender(con(false))
    rerender(con(true))
    await screen.findByRole('button', { name: 'Cancelar clase' })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(m.cancel).not.toHaveBeenCalled()
  })

  // Codex r11 #3: mientras «Guardar» espera, «Cancelar clase» queda en gris (no se cruzan una edición y una cancelación).
  it('🔴 «Cancelar clase» queda en gris mientras «Guardar» espera', async () => {
    const respuesta = diferida<unknown>()
    m.update.mockReturnValue(respuesta.promesa)
    pintar()
    await screen.findByRole('button', { name: 'Cancelar clase' })
    escribirNota()
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar clase' })).toBeDisabled())
    respuesta.soltar(clase())
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))
  })
})

describe('quién llegó y con qué entró cada persona (hz:99e19f75:D14)', () => {
  const persona = (id: string, guestName: string, extra: Record<string, unknown> = {}) => ({
    id,
    guestName,
    guestPhone: null,
    customer: null,
    confirmationCode: `RES-${id}`,
    partySize: 1,
    status: 'CONFIRMED',
    ...extra,
  })
  const conTodo = () =>
    clase({
      reservations: [
        persona('a', 'Ana', {
          status: 'CHECKED_IN',
          arrivedAt: '2026-09-28T13:52:00.000Z',
          access: { kind: 'CREDIT_PACK', packName: 'Paquete 8 clases', coveredSeats: 1 },
        }),
        persona('b', 'Bety', { access: { kind: 'PASS', provider: 'WELLHUB' }, aggregatorBooking: { id: 'x', provider: 'WELLHUB' } }),
        persona('c', 'Caro', { access: { kind: 'NONE' } }),
      ],
      completed: [persona('d', '=Dani', { status: 'COMPLETED', access: { kind: 'PAID_ORDER' } })],
      completedTotal: 1,
      noShows: [
        persona('e', 'Eli', { status: 'NO_SHOW', noShowAt: null, access: { kind: 'CREDIT_PACK', packName: 'Ilimitado', coveredSeats: 1 } }),
        persona('f', 'Fer', { status: 'NO_SHOW', noShowAt: null, access: { kind: 'NONE' } }),
      ],
      noShowsTotal: 4,
    })

  it('lo dice en cada renglón; la completada ya no desaparece ni se puede quitar', async () => {
    m.session.mockResolvedValue(conTodo())
    pintar()
    expect(await screen.findByText('Paquete 8 clases')).toBeInTheDocument()
    expect(screen.getByText('13:52')).toBeInTheDocument()
    expect(screen.getByText('status.CHECKED_IN')).toBeInTheDocument()
    expect(screen.getByText('Wellhub')).toBeInTheDocument()
    expect(screen.getByText('=Dani')).toBeInTheDocument()
    expect(screen.getByText('status.COMPLETED')).toBeInTheDocument()
    expect(screen.getByText('9/12')).toBeInTheDocument() // 8 activas + 1 completada
    expect(screen.getAllByRole('button', { name: 'Quitar de la clase' })).toHaveLength(3)
    // «Sin pago» sólo de quien tiene su lugar, con su explicación; una falta sin pago no lo dice.
    expect(screen.getAllByText('classSession.access.NONE')).toHaveLength(1)
    expect(screen.getByText('classSession.accessNoneHint')).toBeInTheDocument()
    expect(screen.getByText('Ilimitado')).toBeInTheDocument()
  })

  it('«Descargar lista» baja a todas, también las faltas, y dice cuántas no trae', async () => {
    m.session.mockResolvedValue(conTodo())
    excel.mockResolvedValue(undefined)
    pintar()
    fireEvent.click(await screen.findByRole('button', { name: 'classSession.downloadList' }))
    await waitFor(() => expect(excel).toHaveBeenCalledTimes(1))
    const [filas, nombre] = excel.mock.calls[0]
    expect(nombre).toBe('Yoga 2026-09-28')
    expect(filas.map((f: Record<string, unknown>) => f['classSession.file.person'])).toEqual([
      'Ana',
      'Bety',
      'Caro',
      '=Dani',
      'Eli',
      'Fer',
      undefined,
    ])
    expect(filas[0]).toMatchObject({
      'classSession.file.access': 'Paquete 8 clases',
      'classSession.file.arrivedAt': '13:52',
      'classSession.file.status': 'status.CHECKED_IN',
    })
    expect(filas[6]).toEqual({ 'classSession.file.class': 'classSession.file.missing' }) // 4 faltas y llegaron 2
  })

  it('si el archivo falla, lo dice y el botón vuelve', async () => {
    m.session.mockResolvedValue(conTodo())
    excel.mockRejectedValue(new Error('sin memoria'))
    pintar()
    const boton = await screen.findByRole('button', { name: 'classSession.downloadList' })
    fireEvent.click(boton)
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'classSession.downloadError', variant: 'destructive' }))
    await waitFor(() => expect(boton).toBeEnabled())
  })

  it('con un servidor anterior (sin `access`) la lista se ve como antes', async () => {
    m.session.mockResolvedValue(clase({ reservations: [persona('a', 'Ana')] }))
    pintar()
    expect(await screen.findByText('Ana')).toBeInTheDocument()
    expect(screen.queryByText(/classSession\.access/)).not.toBeInTheDocument()
  })
})
