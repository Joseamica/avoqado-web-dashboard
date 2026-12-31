import type { DateRangeOfHours } from '@/services/reservation.service'
import type { DaySchedule, OperatingHours, SpecialDate } from '@/types/reservation'

type Rango = DaySchedule['ranges'][number]

/** Cierra «antes» de abrir (18:00 a 02:00): cierra al día siguiente. */
export const cierraAlDiaSiguiente = ({ open, close }: Rango) => !!open && !!close && close < open

/** Qué está mal en los horarios de un día. Un horario a medio escribir todavía no es un error (`estaCompleto`). */
export function errorDelDia(ranges: Rango[]): 'invalidTime' | 'hoursOverlap' | null {
  const escritos = ranges.filter(r => r.open && r.close)
  if (escritos.some(r => r.open === r.close)) return 'invalidTime'
  const seEnciman = (a: Rango, b: Rango) => a.open < b.open && (cierraAlDiaSiguiente(a) || b.open < a.close)
  return escritos.some((a, i) => escritos.some((b, j) => i !== j && (seEnciman(a, b) || (i < j && a.open === b.open))))
    ? 'hoursOverlap'
    : null
}

export const estaCompleto = (ranges: Rango[]) => ranges.length > 0 && ranges.every(r => r.open && r.close)

const DIAS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

const otroDia = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)

/**
 * ¿Ese día no tiene ninguna hora? El horario de su fecha le gana al de su día de la semana, y la noche de ayer cuenta: si cierra a las 2:00, su
 * 1:00 se reserva en este día aunque no abra. `fecha` es la que toca en el calendario.
 */
export function diaCerrado(fecha: Date, semana?: OperatingHours, fechas: SpecialDate[] = []): boolean {
  const iso = [fecha.getFullYear(), fecha.getMonth() + 1, fecha.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const horario = (dia: string) => fechas.find(f => f.date === dia) ?? semana?.[DIAS[new Date(`${dia}T12:00:00Z`).getUTCDay()]]
  const suyo = horario(iso)
  if (suyo ? suyo.enabled : !semana) return false
  const ayer = horario(otroDia(iso, -1))
  return !ayer?.enabled || !ayer.ranges?.some(r => cierraAlDiaSiguiente(r) && r.close !== '00:00')
}

/** Los días que el SERVIDOR deja guardar o quitar de una vez. */
const DIAS_DE_UNA_VEZ = 92

/** Unas vacaciones se guardan un renglón por día: aquí se enseñan como se pusieron, «del 24 al 31», y cada renglón se puede quitar completo. */
export function juntarSeguidas(fechas: SpecialDate[]): Array<DaySchedule & { from: string; to: string }> {
  const juntas: Array<DaySchedule & { from: string; to: string }> = []
  for (const { date, enabled, ranges } of fechas) {
    const ultima = juntas[juntas.length - 1]
    const sigue =
      ultima &&
      otroDia(ultima.to, 1) === date &&
      date < otroDia(ultima.from, DIAS_DE_UNA_VEZ) &&
      ultima.enabled === enabled &&
      JSON.stringify(ultima.ranges) === JSON.stringify(ranges)
    if (sigue) ultima.to = date
    else juntas.push({ from: date, to: date, enabled, ranges })
  }
  return juntas
}

/** Lo que se le manda al SERVIDOR: el mismo horario de una fecha a otra, o quitarlo. */
export type CambioDeFecha = DateRangeOfHours & { remove?: boolean }

/** ¿La lista del SERVIDOR ya trae ese cambio, en todos sus días? */
export function yaQuedo({ from, to = from, remove, enabled, ranges = [] }: CambioDeFecha, fechas: SpecialDate[]): boolean {
  const suyas = fechas.filter(f => f.date >= from && f.date <= to)
  if (remove) return suyas.length === 0
  const horas = (rangos: Rango[]) => rangos.map(r => `${r.open}-${r.close}`).join()
  const dias = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
  return suyas.length === dias && suyas.every(f => f.enabled === enabled && horas(f.ranges) === horas(ranges))
}
