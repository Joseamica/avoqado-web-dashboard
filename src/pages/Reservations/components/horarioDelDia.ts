import type { DaySchedule, OperatingHours, SpecialDate } from '@/types/reservation'

type Rango = DaySchedule['ranges'][number]

/** Cierra «antes» de abrir (18:00 a 02:00): cierra al día siguiente. */
export const cierraAlDiaSiguiente = ({ open, close }: Rango) => !!open && !!close && close < open

/** Qué está mal en los horarios de un día. Un horario a medio escribir todavía no es un error (`estaCompleto`). */
export function errorDelDia(ranges: Rango[]): 'invalidTime' | 'overlapping' | null {
  const escritos = ranges.filter(r => r.open && r.close)
  if (escritos.some(r => r.open === r.close)) return 'invalidTime'
  const seEnciman = (a: Rango, b: Rango) => a.open < b.open && (cierraAlDiaSiguiente(a) || b.open < a.close)
  return escritos.some((a, i) => escritos.some((b, j) => i !== j && (seEnciman(a, b) || (i < j && a.open === b.open))))
    ? 'overlapping'
    : null
}

export const estaCompleto = (ranges: Rango[]) => ranges.length > 0 && ranges.every(r => r.open && r.close)

const DIAS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

/** ¿Ese día no abre? El horario de su fecha le gana al de su día de la semana. `fecha` es la que toca en el calendario. */
export function diaCerrado(fecha: Date, semana?: OperatingHours, fechas: SpecialDate[] = []): boolean {
  const iso = [fecha.getFullYear(), fecha.getMonth() + 1, fecha.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const suyo = fechas.find(f => f.date === iso)
  if (suyo) return !suyo.enabled
  return !!semana && !semana[DIAS[fecha.getDay()]]?.enabled
}

const masUno = (fecha: string) => new Date(Date.parse(`${fecha}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Unas vacaciones se guardan un renglón por día: aquí se enseñan como se pusieron, «del 24 al 31». */
export function juntarSeguidas(fechas: SpecialDate[]): Array<DaySchedule & { from: string; to: string }> {
  const juntas: Array<DaySchedule & { from: string; to: string }> = []
  for (const { date, enabled, ranges } of fechas) {
    const ultima = juntas[juntas.length - 1]
    const sigue =
      ultima && masUno(ultima.to) === date && ultima.enabled === enabled && JSON.stringify(ultima.ranges) === JSON.stringify(ranges)
    if (sigue) ultima.to = date
    else juntas.push({ from: date, to: date, enabled, ranges })
  }
  return juntas
}
