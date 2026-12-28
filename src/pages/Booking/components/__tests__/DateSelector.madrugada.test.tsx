/** hz:dfe25992:D33: la página vieja da cada hora en su fecha verdadera: la madrugada del sábado se elige en el sábado. */
import { render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
const visto = vi.hoisted(() => ({ disabled: [] as any[] }))
vi.mock('@/components/ui/calendar', () => ({
  Calendar: (p: { disabled: any[] }) => {
    visto.disabled = p.disabled
    return null
  },
}))
import { DateSelector } from '../DateSelector'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it.each([
  ['02:00', [0, 1, 2, 3, 4]], // el sábado (6) se puede tocar
  ['00:00', [0, 1, 2, 3, 4, 6]],
  ['23:00', [0, 1, 2, 3, 4, 6]],
])('viernes de 18:00 a %s', (close, cerrados) => {
  const no = { enabled: false, ranges: [] }
  const operatingHours = {
    monday: no, tuesday: no, wednesday: no, thursday: no, saturday: no, sunday: no,
    friday: { enabled: true, ranges: [{ open: '18:00', close }] },
  }
  render(<DateSelector selectedDate={undefined} onSelect={() => {}} maxAdvanceDays={30} timezone="America/Mexico_City" operatingHours={operatingHours} />)
  expect(visto.disabled.find(m => m.dayOfWeek).dayOfWeek).toEqual(cerrados)
})
