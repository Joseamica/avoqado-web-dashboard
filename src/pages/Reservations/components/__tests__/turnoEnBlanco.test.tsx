/**
 * hz:7adb287b:D2: «+» agrega un turno en blanco. Si apagaban ese día, el turno en blanco se quedaba y el SERVIDOR rechazaba la semana
 * entera sin decir cuál; con el día prendido, el panel no lo marcaba.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/test', venue: { timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o?.day ? `${key}|${o.day}|${o.time ?? ''}|${o.nextDay ?? ''}` : key) }),
}))
vi.mock('@/components/ui/time-picker', () => ({
  TimePicker: (p: { value?: string; onChange?: (v: string) => void; disabled?: boolean }) => (
    <input value={p.value ?? ''} disabled={p.disabled} onChange={e => p.onChange?.(e.target.value)} />
  ),
}))
const svc = vi.hoisted(() => ({ getSettings: vi.fn(), updateSettings: vi.fn() }))
vi.mock('@/services/reservation.service', () => ({ default: svc }))

import { useState } from 'react'

import type { OperatingHours } from '@/types/reservation'

import { EditAvailabilityDialog } from '../EditAvailabilityDialog'
import { OperatingHoursEditor } from '../OperatingHoursEditor'
import { TurnosSinHora } from '../TurnosSinHora'

const cerrado = { enabled: false, ranges: [] }
const viernes = { enabled: true, ranges: [{ open: '18:00', close: '23:00' }] }
const semana = {
  monday: cerrado, tuesday: cerrado, wednesday: cerrado, thursday: cerrado, friday: viernes, saturday: cerrado, sunday: cerrado,
} as OperatingHours
const falta = 'availability.missingTime|settings.operatingHours.days.friday||'
const vacios = () => screen.getAllByRole('textbox').filter(x => !(x as HTMLInputElement).disabled && !(x as HTMLInputElement).value)

describe('«Editar disponibilidad» con un turno en blanco', () => {
  const VIERNES = 4
  async function abrirYAgregar() {
    svc.updateSettings.mockReset().mockResolvedValue({})
    svc.getSettings.mockResolvedValue({ operatingHours: semana })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <EditAvailabilityDialog open onOpenChange={() => {}} />
      </QueryClientProvider>,
    )
    const fila = (await screen.findByDisplayValue('23:00')).parentElement!
    fireEvent.click(fila.querySelector('button')!) // «+»: con un solo turno no hay «quitar»
    expect(vacios()).toHaveLength(2)
  }
  const listo = () => screen.getByRole('button', { name: 'availability.done' })
  const guardado = async () => {
    fireEvent.click(listo())
    await waitFor(() => expect(svc.updateSettings).toHaveBeenCalledTimes(1))
    return svc.updateSettings.mock.calls[0][1].operatingHours.friday
  }

  it('🔴 si apagan ese día, se guarda sin el turno en blanco y conserva el que sí tenía horas', async () => {
    await abrirYAgregar()
    fireEvent.click(screen.getAllByRole('checkbox')[VIERNES])
    expect(await guardado()).toEqual({ enabled: false, ranges: viernes.ranges })
  })

  it('🔴 con el día prendido dice en cuál falta y no deja guardar hasta completarlo', async () => {
    await abrirYAgregar()
    expect(screen.getByText(falta)).toBeInTheDocument()
    expect(listo()).toBeDisabled()
    fireEvent.change(vacios()[0], { target: { value: '09:00' } })
    expect(listo()).toBeDisabled()
    fireEvent.change(vacios()[0], { target: { value: '12:00' } })
    expect(screen.queryByText(falta)).toBeNull()
    expect(await guardado()).toEqual({ enabled: true, ranges: [...viernes.ranges, { open: '09:00', close: '12:00' }] })
  })
})

// El editor de «Horario del personal», el cuadrante del equipo y la tienda en línea.
describe('el editor semanal compartido', () => {
  let actual: OperatingHours
  function Editor({ inicial = semana }: { inicial?: OperatingHours }) {
    const [hours, setHours] = useState(inicial)
    actual = hours
    return (
      <>
        <OperatingHoursEditor value={hours} onChange={setHours} />
        <TurnosSinHora hours={hours} />
      </>
    )
  }
  const agregar = () => fireEvent.click(screen.getByRole('button', { name: 'settings.operatingHours.addRange' }))

  it('🔴 apagar el día quita el turno en blanco y conserva los demás', () => {
    render(<Editor />)
    agregar()
    fireEvent.click(screen.getAllByRole('switch')[4])
    expect(actual.friday).toEqual({ enabled: false, ranges: viernes.ranges })
  })

  it('dice en qué día falta la hora', () => {
    render(<Editor />)
    expect(screen.queryByText(falta)).toBeNull()
    agregar()
    expect(screen.getByText(falta)).toBeInTheDocument()
  })

  it('un día que sólo tenía el turno en blanco vuelve a prender con las horas de siempre', () => {
    render(<Editor inicial={{ ...semana, friday: { enabled: true, ranges: [{ open: '', close: '' }] } }} />)
    const interruptor = screen.getAllByRole('switch')[4]
    fireEvent.click(interruptor)
    expect(actual.friday).toEqual({ enabled: false, ranges: [] })
    fireEvent.click(interruptor)
    expect(actual.friday).toEqual({ enabled: true, ranges: [{ open: '09:00', close: '22:00' }] })
  })
})
