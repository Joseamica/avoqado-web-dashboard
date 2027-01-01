import type { DaySchedule, SpecialDate } from '@/types/reservation'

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

const otroDia = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)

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

/** ¿La lista del SERVIDOR ya trae ese horario en todos sus días? */
export function estanGuardadas(
  { from, to = from, enabled, ranges }: DaySchedule & { from: string; to?: string },
  fechas: SpecialDate[],
): boolean {
  const suyas = fechas.filter(f => f.date >= from && f.date <= to)
  const horas = (rangos: Rango[]) => rangos.map(r => `${r.open}-${r.close}`).join()
  const dias = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
  return suyas.length === dias && suyas.every(f => f.enabled === enabled && horas(f.ranges) === horas(ranges))
}
