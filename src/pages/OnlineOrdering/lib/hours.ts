import type { DaySchedule, OperatingHours } from '@/types/reservation'

export const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
export type DayKey = (typeof DAY_KEYS)[number]

export type HoursError = 'dayNeedsRange' | 'sameTime' | 'incompleteRange'

/** Mismas reglas que el servidor: día abierto con ≥1 rango, rangos completos y open ≠ close (close < open = madrugada). */
export function validateWeek(hours: OperatingHours | null): HoursError[] {
  if (!hours) return []
  const errors = new Set<HoursError>()
  for (const day of DAY_KEYS) {
    const d = hours[day]
    if (!d?.enabled) continue
    if (d.ranges.length === 0) errors.add('dayNeedsRange')
    for (const r of d.ranges) {
      if (!r.open || !r.close) errors.add('incompleteRange')
      else if (r.open === r.close) errors.add('sameTime')
    }
  }
  return [...errors]
}

/** Días abiertos con un turno al que le falta una hora («+» lo agrega en blanco). */
export const diasSinHora = (hours: OperatingHours): DayKey[] =>
  DAY_KEYS.filter(day => hours[day]?.enabled && hours[day].ranges.some(r => !r.open || !r.close))

/** Lo que conserva un día al apagarse. Un turno a medias ya no se ve y el servidor rechazaría la semana entera (hz:7adb287b:D2). */
export const turnosCompletos = (ranges: DaySchedule['ranges']) => ranges.filter(r => r.open && r.close && r.open !== r.close)

/** Rangos que cierran después de medianoche: «viernes cierra a las 2:00 del sábado». */
export function overnightNotes(hours: OperatingHours | null): { day: DayKey; nextDay: DayKey; close: string }[] {
  if (!hours) return []
  const notes: { day: DayKey; nextDay: DayKey; close: string }[] = []
  DAY_KEYS.forEach((day, i) => {
    const d = hours[day]
    if (!d?.enabled) return
    for (const r of d.ranges) {
      if (r.open && r.close && r.close < r.open) {
        notes.push({ day, nextDay: DAY_KEYS[(i + 1) % 7], close: r.close.replace(/^0/, '') })
      }
    }
  })
  return notes
}

/**
 * Con qué día se enciman los turnos de `day`: él mismo, el siguiente (viernes de 18:00 a 2:00 y el sábado abre a la 1:00) o `null`.
 * Mismo criterio que el servidor para la madrugada: tocar la hora exacta se vale y un día cerrado no estorba (hz:dfe25992:D33).
 */
export function encimadoDelDia(hours: OperatingHours, day: DayKey): DayKey | null {
  if (!hours[day]?.enabled) return null
  const turnos = hours[day].ranges
    .filter(r => r.open && r.close && r.open !== r.close)
    .map(r => ({ open: r.open, close: r.close < r.open ? '24:00' : r.close, madrugada: r.close < r.open ? r.close : '' }))
  if (turnos.some((a, i) => turnos.some((b, j) => i !== j && a.open < b.close && b.open < a.close))) return day
  const siguiente = DAY_KEYS[(DAY_KEYS.indexOf(day) + 1) % 7]
  const abre = hours[siguiente]?.enabled ? hours[siguiente].ranges.filter(r => r.open && r.close) : []
  return turnos.some(a => abre.some(r => r.open < a.madrugada)) ? siguiente : null
}

export const defaultWeek = (): OperatingHours =>
  Object.fromEntries(DAY_KEYS.map(d => [d, { enabled: true, ranges: [{ open: '09:00', close: '22:00' }] }])) as unknown as OperatingHours
