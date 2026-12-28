/** hz:dfe25992:D33: un bar que cierra a las 2 de la mañana no podía guardar su horario («Introduce una hora válida»). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

import { EditAvailabilityDialog } from '../EditAvailabilityDialog'

const cerrado = { enabled: false, ranges: [] }
const dia = (d: string) => `settings.operatingHours.days.${d}`
async function abrir(sabado: unknown = cerrado) {
  svc.getSettings.mockResolvedValue({
    operatingHours: {
      monday: cerrado, tuesday: cerrado, wednesday: cerrado, thursday: cerrado, saturday: sabado, sunday: cerrado,
      friday: { enabled: true, ranges: [{ open: '18:00', close: '23:00' }] },
    },
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <EditAvailabilityDialog open onOpenChange={() => {}} />
    </QueryClientProvider>,
  )
  return (await screen.findByDisplayValue('23:00')) as HTMLInputElement
}
const listo = () => screen.getByRole('button', { name: 'availability.done' })

describe('EditAvailabilityDialog · cierre de madrugada', () => {
  beforeEach(() => {
    svc.updateSettings.mockReset().mockResolvedValue({})
  })

  it('viernes de 18:00 a 2:00: dice a qué hora de qué día cierra y se guarda', async () => {
    fireEvent.change(await abrir(), { target: { value: '02:00' } })
    expect(screen.getByText(`availability.overnight|${dia('friday')}|2:00|${dia('saturday').toLowerCase()}`)).toBeInTheDocument()
    expect(screen.queryByText('availability.invalidTime')).toBeNull()
    fireEvent.click(listo())
    await waitFor(() => expect(svc.updateSettings).toHaveBeenCalledTimes(1))
    expect(svc.updateSettings.mock.calls[0][1].operatingHours.friday).toEqual({ enabled: true, ranges: [{ open: '18:00', close: '02:00' }] })
  })

  it('si se encima con lo que abre el sábado, dice con cuál y no deja guardar', async () => {
    fireEvent.change(await abrir({ enabled: true, ranges: [{ open: '01:00', close: '05:00' }] }), { target: { value: '02:00' } })
    expect(screen.getByText(`availability.overlapping|${dia('friday')}||${dia('saturday').toLowerCase()}`)).toBeInTheDocument()
    expect(listo()).toBeDisabled()
  })

  it('abrir y cerrar a la misma hora sigue sin poderse', async () => {
    fireEvent.change(await abrir(), { target: { value: '18:00' } })
    expect(screen.getByText('availability.invalidTime')).toBeInTheDocument()
    expect(listo()).toBeDisabled()
  })
})
