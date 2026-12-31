/**
 * «Cambio único» (hz:nube0000:na2e9b25). Antes editaba los renglones del día de la semana y al guardar escribía el horario SEMANAL: cerrar
 * «sólo este lunes» cerraba todos los lunes sin avisar (encargo 44e957). Ahora guarda con fecha, y el horario de la semana no se toca.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/test', venue: { timezone: 'America/Mexico_City' } }),
}))
const toastSpy = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastSpy }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: { count?: number }) => (o?.count === undefined ? key : `${key}:${o.count}`),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/components/ui/time-picker', () => ({
  TimePicker: (p: { value?: string; onChange?: (v: string) => void; disabled?: boolean }) => (
    <input data-testid="hora" value={p.value ?? ''} disabled={p.disabled} onChange={e => p.onChange?.(e.target.value)} />
  ),
}))
const svc = vi.hoisted(() => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  getSpecialDates: vi.fn(),
  previewSpecialDates: vi.fn(),
  setSpecialDates: vi.fn(),
  removeSpecialDates: vi.fn(),
}))
vi.mock('@/services/reservation.service', () => ({ default: svc }))

import { guardados } from '@/api'
import { EditAvailabilityDialog } from '../EditAvailabilityDialog'
import { yaQuedo } from '../horarioDelDia'

const dia = { enabled: true, ranges: [{ open: '09:00', close: '17:00' }] }
const HORARIO = { monday: dia, tuesday: dia, wednesday: dia, thursday: dia, friday: dia, saturday: dia, sunday: dia }

const NADIE = { total: 0, reservations: [] }
const UNA = {
  total: 1,
  reservations: [
    { id: 'r1', confirmationCode: 'RES-1', startsAt: '2099-01-01T18:00:00.000Z', partySize: 1, name: 'Ana', service: 'Corte' },
  ],
}
const cerrado = (date: string) => ({ date, enabled: false, ranges: [] })
const guardar = () => screen.getByRole('button', { name: 'availability.saveDay' })
const elegir = (campo: string, value: string) => fireEvent.change(screen.getByLabelText(campo), { target: { value } })

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <EditAvailabilityDialog open onOpenChange={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function abrirUnSoloDia() {
  const pantalla = abrir()
  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'availability.singleChange' }))
  await screen.findByText('availability.savedDays')
  return pantalla
}

describe('EditAvailabilityDialog — «Cambio único» no reescribe el horario de todas las semanas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    svc.getSettings.mockResolvedValue({ operatingHours: structuredClone(HORARIO) })
    svc.updateSettings.mockResolvedValue({})
    svc.getSpecialDates.mockResolvedValue({ specialDates: [] })
    svc.previewSpecialDates.mockResolvedValue({ specialDates: [], outside: NADIE })
    svc.setSpecialDates.mockResolvedValue({ specialDates: [cerrado('2099-01-01')], outside: NADIE })
    svc.removeSpecialDates.mockResolvedValue({ specialDates: [], outside: NADIE })
  })

  /** Un SERVIDOR que recuerda: lo guardado y si ya reservó Ana. `reservo`: Ana reserva justo antes de que llegue el guardado. */
  function conMemoria(fechas: Array<{ date: string }>, { reservo = false } = {}) {
    let hay = false
    const outside = () => (hay ? UNA : NADIE)
    svc.getSpecialDates.mockImplementation(async () => ({ specialDates: fechas }))
    svc.previewSpecialDates.mockImplementation(async () => ({ specialDates: fechas, outside: outside() }))
    const cambia = (con: (d: any) => Array<{ date: string }>) => async (_v: string, d: any) => {
      fechas = con(d)
      hay = reservo
      return { specialDates: fechas, outside: outside() }
    }
    svc.removeSpecialDates.mockImplementation(cambia(d => fechas.filter(f => f.date !== d.from)))
    svc.setSpecialDates.mockImplementation(cambia(({ from, enabled, ranges }) => [{ date: from, enabled, ranges }]))
    return { cancela: () => (hay = false) }
  }
  const confirmarQuitar = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'availability.remove' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'availability.remove' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'availability.remove' }))
  }

  it('cerrar un día guarda esa fecha y no toca el horario de la semana', async () => {
    await abrirUnSoloDia()
    expect(guardar()).toBeDisabled()
    elegir('availability.day', '2099-01-01')
    await waitFor(() => expect(guardar()).toBeEnabled())
    const boton = guardar()
    fireEvent.click(boton)
    fireEvent.click(boton) // Doble clic: sale uno.
    await waitFor(() => expect(svc.setSpecialDates).toHaveBeenCalledWith('v1', { from: '2099-01-01', enabled: false, ranges: [] }))
    expect(await screen.findByRole('button', { name: 'availability.remove' })).toBeInTheDocument()
    expect(svc.setSpecialDates).toHaveBeenCalledTimes(1)
    expect(svc.updateSettings).not.toHaveBeenCalled()
  })

  it('otro horario: a medio escribir no se guarda, encimado lo dice y de noche sí se puede', async () => {
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    fireEvent.click(screen.getByRole('radio', { name: 'availability.otherHours' }))
    fireEvent.click(screen.getByRole('button', { name: 'settings.operatingHours.addRange' }))
    expect(guardar()).toBeDisabled()
    const horas = () => screen.getAllByTestId('hora')
    fireEvent.change(horas()[2], { target: { value: '16:00' } })
    fireEvent.change(horas()[3], { target: { value: '20:00' } })
    expect(screen.getByText('availability.hoursOverlap')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    fireEvent.change(horas()[2], { target: { value: '18:00' } })
    fireEvent.change(horas()[3], { target: { value: '02:00' } })
    expect(screen.getByText('availability.closesNextDay')).toBeInTheDocument()
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(guardar())
    await waitFor(() =>
      expect(svc.setSpecialDates).toHaveBeenCalledWith('v1', {
        from: '2099-01-01',
        enabled: true,
        ranges: [
          { open: '09:00', close: '17:00' },
          { open: '18:00', close: '02:00' },
        ],
      }),
    )
  })

  it('dice antes de guardar cuántas reservas quedan fuera, y lo sigue diciendo después', async () => {
    svc.previewSpecialDates.mockResolvedValue({ specialDates: [], outside: UNA })
    svc.setSpecialDates.mockResolvedValue({ specialDates: [cerrado('2099-01-01')], outside: UNA })
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    expect(await screen.findByText('availability.outsideDay:1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Ana · Corte · RES-1/ })).toHaveAttribute('href', '/venues/test/reservations/r1')
    fireEvent.click(guardar())
    expect(await screen.findByText('availability.alreadySaved')).toBeInTheDocument()
    expect(await screen.findByText('availability.outsideDay:1')).toBeInTheDocument()
  })

  it('🔴 no deja guardar hasta saber cuántas quedan fuera; si no se pudo contar se reintenta, y si las reglas no lo dejan enseña el motivo', async () => {
    let contesta!: (v: unknown) => void
    svc.previewSpecialDates.mockReturnValueOnce(new Promise(r => (contesta = r)))
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    expect(await screen.findByText('availability.counting')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    contesta({ specialDates: [], outside: NADIE })
    await waitFor(() => expect(guardar()).toBeEnabled())

    svc.previewSpecialDates.mockRejectedValueOnce(new Error('Network Error'))
    elegir('availability.day', '2099-01-03')
    expect(await screen.findByText('availability.countFailed')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    await waitFor(() => expect(guardar()).toBeEnabled())

    svc.previewSpecialDates.mockRejectedValueOnce({ response: { status: 409, data: { message: 'La noche se encima' } } })
    elegir('availability.day', '2099-01-02')
    expect(await screen.findByText('La noche se encima')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
  })

  it('🔴 un conteo viejo no sirve: al volver de la otra pestaña se cuenta otra vez, y si falla no deja guardar y ofrece reintentar', async () => {
    svc.previewSpecialDates.mockResolvedValue({ specialDates: [], outside: UNA })
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    await waitFor(() => expect(guardar()).toBeEnabled())
    svc.previewSpecialDates.mockRejectedValueOnce({ response: { status: 500, data: { message: 'Ocurrió un error inesperado' } } })
    fireEvent.mouseDown(screen.getByRole('tab', { name: /availability\.recurringSchedule/ }))
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'availability.singleChange' }))
    expect(await screen.findByText('availability.countFailed')).toBeInTheDocument()
    expect(screen.queryByText('availability.outsideDay:1')).toBeNull()
    expect(guardar()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    await waitFor(() => expect(guardar()).toBeEnabled())
  })

  it('🔴 un conteo que venía en camino al irse a la otra pestaña no cuenta: al volver se pide otro', async () => {
    let elDeAntes!: (v: unknown) => void
    svc.previewSpecialDates.mockReturnValueOnce(new Promise(r => (elDeAntes = r)))
    svc.previewSpecialDates.mockResolvedValue({ specialDates: [], outside: UNA })
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    expect(await screen.findByText('availability.counting')).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByRole('tab', { name: /availability\.recurringSchedule/ }))
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'availability.singleChange' }))
    elDeAntes({ specialDates: [], outside: NADIE })
    await waitFor(() => expect(guardar()).toBeEnabled())
    expect(screen.getByText('availability.outsideDay:1')).toBeInTheDocument()
  })

  it('🔴 lo que quedó fuera al quitar sale siempre, aparte de lo que se está por guardar', async () => {
    conMemoria([{ date: '2099-01-01', ...dia }], { reservo: true })
    await abrirUnSoloDia()
    await confirmarQuitar()
    expect(await screen.findByText('availability.alreadySaved')).toBeInTheDocument()
    expect(screen.getAllByText('availability.outsideDay:1')).toHaveLength(1)
    // Elegir otra fecha u otro horario no lo esconde.
    elegir('availability.day', '2099-03-03')
    fireEvent.click(screen.getByRole('radio', { name: 'availability.otherHours' }))
    expect(screen.getByText('availability.alreadySaved')).toBeInTheDocument()
  })

  it.each(['guardar', 'quitar'])(
    '🔴 se recarga la página antes de que conteste el SERVIDOR (%s): al volver a abrir dice quién quedó fuera',
    async cual => {
      const servidor = conMemoria(cual === 'quitar' ? [{ date: '2099-01-01', ...dia }] : [], { reservo: true })
      const [metodo] = [cual === 'quitar' ? svc.removeSpecialDates : svc.setSpecialDates]
      const guarda = metodo.getMockImplementation()!
      metodo.mockImplementation(async (...a: any[]) => {
        await guarda(...a)
        return new Promise(() => {}) // sí quedó; la respuesta nunca llega
      })
      const primera = await abrirUnSoloDia()
      if (cual === 'quitar') await confirmarQuitar()
      else {
        elegir('availability.day', '2099-01-01')
        await waitFor(() => expect(guardar()).toBeEnabled())
        fireEvent.click(guardar())
      }
      await waitFor(() => expect(metodo).toHaveBeenCalled())
      primera.unmount()
      const segunda = await abrirUnSoloDia()
      expect(await screen.findByText('availability.alreadySaved')).toBeInTheDocument()
      expect(screen.getByText('availability.outsideDay:1')).toBeInTheDocument()
      // Ya la movió o la canceló: el aviso se va solo.
      segunda.unmount()
      servidor.cancela()
      await abrirUnSoloDia()
      await waitFor(() => expect(screen.queryByText('availability.counting')).toBeNull())
      expect(screen.queryByText('availability.alreadySaved')).toBeNull()
    },
  )

  it('🔴 si el SERVIDOR rechaza el guardado, no dice «Ya está guardado» de ese día y conserva el aviso del anterior', async () => {
    conMemoria([{ date: '2099-01-01', ...dia }], { reservo: true })
    await abrirUnSoloDia()
    await confirmarQuitar()
    await screen.findByText('availability.alreadySaved')
    svc.setSpecialDates.mockRejectedValueOnce({ response: { status: 409, data: { message: 'Se encima con la noche anterior.' } } })
    elegir('availability.day', '2099-02-02')
    await waitFor(() => expect(guardar()).toBeEnabled())
    svc.previewSpecialDates.mockClear()
    fireEvent.click(guardar())
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title: 'Se encima con la noche anterior.', variant: 'destructive' }))
    expect(await screen.findByText('availability.alreadySaved')).toBeInTheDocument()
    expect(svc.previewSpecialDates).toHaveBeenCalledWith('v1', { from: '2099-01-01', to: '2099-01-01', remove: true }, expect.anything())
  })

  it('🔴 se recargó y la lista se leyó antes de que llegara el guardado: al saberse, se lee otra vez y sale el aviso', async () => {
    sessionStorage.setItem('cambio-unico:v1', JSON.stringify([{ from: '2099-01-01', enabled: false, ranges: [] }]))
    let seSupo!: () => void
    vi.spyOn(guardados, 'alSaberse').mockImplementationOnce(fn => {
      seSupo = () => fn({ tipo: 'hecho', bien: true, numero: '1', desde: 0, que: '' })
      return () => {}
    })
    svc.previewSpecialDates.mockResolvedValue({ specialDates: [], outside: UNA })
    await abrirUnSoloDia()
    await screen.findByText('availability.noSavedDays')
    expect(screen.queryByText('availability.alreadySaved')).toBeNull()
    svc.getSpecialDates.mockResolvedValue({ specialDates: [cerrado('2099-01-01')] })
    seSupo()
    expect(await screen.findByText('availability.alreadySaved')).toBeInTheDocument()
  })

  it('sólo dice que quedó si la lista trae todos sus días, con ese horario', () => {
    const lista = ['2099-12-31', '2100-01-01', '2100-01-02'].map(cerrado)
    const vacaciones = { from: '2099-12-31', to: '2100-01-02', enabled: false, ranges: [] }
    expect(yaQuedo(vacaciones, lista)).toBe(true)
    expect(yaQuedo({ ...vacaciones, to: '2100-01-03' }, lista)).toBe(false)
    expect(yaQuedo({ ...vacaciones, ...dia }, lista)).toBe(false)
    expect(yaQuedo({ from: '2100-01-02', to: '2100-01-05', remove: true }, lista)).toBe(false)
    expect(yaQuedo({ from: '2100-01-03', remove: true }, lista)).toBe(true)
  })

  it('🔴 volver a lo que se había elegido cuenta de nuevo: no usa el conteo que venía en camino', async () => {
    let elDeAntes!: (v: unknown) => void
    svc.previewSpecialDates.mockReturnValueOnce(new Promise(r => (elDeAntes = r)))
    svc.previewSpecialDates.mockResolvedValue({ specialDates: [], outside: UNA })
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    await waitFor(() => expect(svc.previewSpecialDates).toHaveBeenCalledTimes(1))
    elegir('availability.until', '2099-01-02')
    await waitFor(() => expect(svc.previewSpecialDates).toHaveBeenCalledTimes(2))
    elegir('availability.until', '')
    elDeAntes({ specialDates: [], outside: NADIE })
    await waitFor(() => expect(guardar()).toBeEnabled())
    expect(svc.previewSpecialDates).toHaveBeenCalledTimes(3)
    expect(screen.getByText('availability.outsideDay:1')).toBeInTheDocument()
  })

  it('🔴 quitar un día vuelve a contar el que se está por cerrar: la noche del vecino lo cambia', async () => {
    svc.getSpecialDates.mockResolvedValue({ specialDates: [cerrado('2099-01-01')] })
    svc.previewSpecialDates.mockImplementation(async (_v: string, p: { remove?: boolean }) => ({
      specialDates: [],
      outside: p.remove || svc.removeSpecialDates.mock.calls.length ? NADIE : UNA,
    }))
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-02')
    expect(await screen.findByText('availability.outsideDay:1')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'availability.remove' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'availability.remove' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'availability.remove' }))
    await waitFor(() => expect(svc.removeSpecialDates).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('availability.outsideDay:1')).toBeNull())
    await waitFor(() => expect(guardar()).toBeEnabled())
  })

  it.each([
    ['guardó', () => Promise.resolve({ specialDates: [cerrado('2099-01-01')], outside: NADIE })],
    ['se perdió la respuesta', () => Promise.reject(new Error('timeout'))],
  ])('🔴 la primera lectura de la lista llega tarde (%s): no borra lo que ya se guardó', async (_n, contesta) => {
    let laDeAntes!: (v: unknown) => void
    svc.getSpecialDates.mockReturnValueOnce(new Promise(r => (laDeAntes = r)))
    svc.getSpecialDates.mockResolvedValue({ specialDates: [cerrado('2099-01-01')] })
    svc.setSpecialDates.mockImplementationOnce(contesta)
    await abrirUnSoloDia()
    elegir('availability.day', '2099-01-01')
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(guardar())
    expect(await screen.findByRole('button', { name: 'availability.remove' })).toBeInTheDocument()
    laDeAntes({ specialDates: [] })
    await new Promise(r => setTimeout(r, 30))
    expect(screen.getByRole('button', { name: 'availability.remove' })).toBeInTheDocument()
  })

  it('si se pierde la respuesta, lo elegido sigue ahí para volver a intentar y la lista dice si sí quedó', async () => {
    svc.setSpecialDates.mockRejectedValueOnce(new Error('timeout'))
    await abrirUnSoloDia()
    await screen.findByText('availability.noSavedDays')
    svc.getSpecialDates.mockResolvedValue({ specialDates: [cerrado('2099-01-01')] })
    elegir('availability.day', '2099-01-01')
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(guardar())
    await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title: 'toasts.error', variant: 'destructive' }))
    expect(screen.getByLabelText('availability.day')).toHaveValue('2099-01-01')
    expect(guardar()).toBeEnabled()
    expect(await screen.findByRole('button', { name: 'availability.remove' })).toBeInTheDocument()
  })

  it('unas vacaciones salen en un renglón y se quitan juntas, tras confirmarlo', async () => {
    svc.getSpecialDates.mockResolvedValue({ specialDates: ['2099-12-31', '2100-01-01', '2100-01-02'].map(cerrado) })
    await abrirUnSoloDia()
    const quitar = await screen.findAllByRole('button', { name: 'availability.remove' })
    expect(quitar).toHaveLength(1)
    fireEvent.click(quitar[0])
    expect(svc.removeSpecialDates).not.toHaveBeenCalled()
    expect(screen.getByText('availability.removeNote')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'availability.remove' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'availability.remove' }))
    await waitFor(() => expect(svc.removeSpecialDates).toHaveBeenCalledWith('v1', { from: '2099-12-31', to: '2100-01-02' }))
    expect(await screen.findByText('availability.noSavedDays')).toBeInTheDocument()
  })

  it('🔴 con «Quitar» abierto, si el renglón se parte quita sólo los días que enseña', async () => {
    svc.getSpecialDates.mockResolvedValue({ specialDates: ['2099-01-01', '2099-01-02', '2099-01-03'].map(cerrado) })
    await abrirUnSoloDia()
    fireEvent.click(await screen.findByRole('button', { name: 'availability.remove' }))
    svc.setSpecialDates.mockResolvedValue({
      specialDates: [cerrado('2099-01-01'), { date: '2099-01-02', ...dia }, cerrado('2099-01-03')],
      outside: NADIE,
    })
    elegir('availability.day', '2099-01-02')
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(guardar())
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'availability.remove' })).toHaveLength(3))
    const confirmar = () => screen.getAllByRole('button', { name: 'availability.remove' })[0]
    await waitFor(() => expect(confirmar()).toBeEnabled())
    fireEvent.click(confirmar())
    await waitFor(() => expect(svc.removeSpecialDates).toHaveBeenCalledWith('v1', { from: '2099-01-01', to: '2099-01-01' }))
  })

  it('🔴 guardar un día no borra lo que se estaba cambiando en la semana', async () => {
    svc.getSettings.mockImplementation(async () => ({
      operatingHours: structuredClone(HORARIO),
      specialDates: svc.setSpecialDates.mock.calls.length ? [cerrado('2099-01-01')] : [],
    }))
    await abrirUnSoloDia()
    fireEvent.mouseDown(screen.getByRole('tab', { name: /availability\.recurringSchedule/ }))
    fireEvent.click((await screen.findAllByRole('checkbox'))[0])
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'availability.singleChange' }))
    elegir('availability.day', '2099-01-01')
    await waitFor(() => expect(guardar()).toBeEnabled())
    fireEvent.click(guardar())
    await waitFor(() => expect(svc.getSettings).toHaveBeenCalledTimes(2))
    await screen.findByRole('button', { name: 'availability.remove' })
    fireEvent.mouseDown(screen.getByRole('tab', { name: /availability\.recurringSchedule/ }))
    expect((await screen.findAllByRole('checkbox'))[0]).toHaveAttribute('data-state', 'unchecked')
  })

  it('abre directo en el horario semanal, que avisa que se repite cada semana', async () => {
    abrir()
    expect(await screen.findByRole('tab', { name: /availability\.recurringSchedule/ })).toHaveAttribute('data-state', 'active')
    expect(screen.getByText('availability.recurringNote')).toBeInTheDocument()
    expect(screen.getByText('settings.operatingHours.days.monday')).toBeInTheDocument()
    // No hay renglones con fecha (los de la semana del «Cambio único»), ni el botón de «restablecer semana».
    expect(screen.queryByText('availability.resetWeek')).toBeNull()
  })

  it('cerrar el lunes en el horario semanal guarda el horario semanal con el lunes cerrado', async () => {
    abrir()
    await screen.findByText('settings.operatingHours.days.monday')
    const casillas = screen.getAllByRole('checkbox')
    fireEvent.click(casillas[0]) // lunes
    fireEvent.click(screen.getByRole('button', { name: 'availability.done' }))
    await waitFor(() => expect(svc.updateSettings).toHaveBeenCalledTimes(1))
    const [venueId, body] = svc.updateSettings.mock.calls[0]
    expect(venueId).toBe('v1')
    expect(body.operatingHours.monday.enabled).toBe(false)
    expect(body.operatingHours.tuesday.enabled).toBe(true)
  })
})
