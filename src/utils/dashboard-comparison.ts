import { DateTime, type DurationLikeObject } from 'luxon'
import { diasEnteros, fechaDelNegocio } from '@/components/fechasDelSelector'

export type RangeKind = 'day' | 'week' | 'month' | 'year' | 'custom'

export interface DateRange {
  from: Date
  to: Date
  /** Sólo en un periodo de comparación: cuánto se movió el periodo actual para armarlo (hz:117e7d39:D9, Codex r3 #2). */
  mover?: DurationLikeObject
}

export interface CompareOption {
  /** Stable identifier used for translation key + state */
  id: string
  /** Translation key under `newHome.compareOptions` */
  labelKey: string
  /** Resolved sublabel showing the actual period (e.g. "mar, 5 may") */
  sublabel: string
  /** Computed compare range */
  range: DateRange
  /** Maps to legacy `compareType` field consumed by useDashboardData */
  compareType: 'day' | 'week' | 'month' | 'custom'
}

/**
 * Detect whether the selected range corresponds to a single day, an aligned
 * week (Mon→Sun), a full calendar month, a full calendar year, or a custom range.
 * Tolerates start-of-day/end-of-day boundaries by comparing on the date level.
 * `hora` (hz:117e7d39:D6): cada extremo cuenta como su día de negocio (con 4, el 6 a las 3:59 todavía es el 5).
 */
export function detectRangeKind(range: DateRange, timezone: string, hora = 0): RangeKind {
  const from = fechaDelNegocio(range.from, timezone, hora)
  const to = fechaDelNegocio(range.to, timezone, hora)
  if (!from.isValid || !to.isValid) return 'custom'

  if (from.hasSame(to, 'day')) return 'day'

  const fromStartOfDay = from.startOf('day')
  const toEndOfDay = to.endOf('day')
  const days = Math.round(toEndOfDay.diff(fromStartOfDay, 'days').days)

  if (days >= 6.9 && days < 7.1 && from.weekday === 1 && to.weekday === 7) return 'week'

  if (
    from.day === 1 &&
    to.day === to.daysInMonth &&
    from.hasSame(to, 'month') &&
    from.hasSame(to, 'year')
  )
    return 'month'

  if (from.month === 1 && from.day === 1 && to.month === 12 && to.day === 31 && from.hasSame(to, 'year')) return 'year'

  return 'custom'
}

/**
 * El periodo movido `dur` hacia atrás, en días de negocio enteros (hz:117e7d39:D6, Codex código r1 #6): se mueven las FECHAS de negocio de
 * cada extremo y se rearman sus bordes. Restarle un año a cada instante pasaba el fin del 28-feb-2024 (3:59 del 29) al 28-feb-2023 a las
 * 3:59, antes del inicio, y en un rango que acaba el 28-feb perdía el último día.
 */
const subtract = (range: DateRange, timezone: string, dur: DurationLikeObject, hora: number): DateRange => ({
  ...diasEnteros(fechaDelNegocio(range.from, timezone, hora).minus(dur), fechaDelNegocio(range.to, timezone, hora).minus(dur), hora),
  mover: dur,
})

const formatDayLabel = (date: Date, timezone: string, locale: string): string =>
  DateTime.fromJSDate(date).setZone(timezone).setLocale(locale).toFormat('ccc, d LLL')

const formatMonthLabel = (date: Date, timezone: string, locale: string): string =>
  DateTime.fromJSDate(date).setZone(timezone).setLocale(locale).toFormat('LLL yyyy')

const formatYearLabel = (date: Date, timezone: string): string =>
  DateTime.fromJSDate(date).setZone(timezone).toFormat('yyyy')

const formatRangeLabel = (range: DateRange, timezone: string, locale: string, hora: number): string => {
  const from = fechaDelNegocio(range.from, timezone, hora).setLocale(locale)
  const to = fechaDelNegocio(range.to, timezone, hora).setLocale(locale)
  if (from.hasSame(to, 'year')) return `${from.toFormat('d LLL')} – ${to.toFormat('d LLL yyyy')}`
  return `${from.toFormat('d LLL yyyy')} – ${to.toFormat('d LLL yyyy')}`
}

/**
 * Build the list of comparison options Square-style, varying by the range kind.
 * Each option resolves to a concrete sublabel + compare range based on the
 * current selected range and venue timezone.
 */
export function buildCompareOptions(range: DateRange, timezone: string, locale: string, hora = 0): CompareOption[] {
  const kind = detectRangeKind(range, timezone, hora)

  if (kind === 'day') {
    const weekdayLabel = DateTime.fromJSDate(range.from).setZone(timezone).setLocale(locale).toFormat('cccc')
    const day = subtract(range, timezone, { days: 1 }, hora)
    const weekday = subtract(range, timezone, { weeks: 1 }, hora)
    const weeks4 = subtract(range, timezone, { weeks: 4 }, hora)
    const weeks52 = subtract(range, timezone, { weeks: 52 }, hora)
    const year = subtract(range, timezone, { years: 1 }, hora)
    return [
      { id: 'day', labelKey: 'day', sublabel: formatDayLabel(day.from, timezone, locale), range: day, compareType: 'day' },
      {
        id: 'weekday',
        labelKey: 'weekday',
        sublabel: formatDayLabel(weekday.from, timezone, locale),
        range: weekday,
        compareType: 'week',
        // weekdayLabel is interpolated in the i18n key consumer
      } as CompareOption & { weekdayLabel: string },
      { id: 'weeks4', labelKey: 'weeks4', sublabel: formatDayLabel(weeks4.from, timezone, locale), range: weeks4, compareType: 'custom' },
      { id: 'weeks52', labelKey: 'weeks52', sublabel: formatDayLabel(weeks52.from, timezone, locale), range: weeks52, compareType: 'custom' },
      {
        id: 'year',
        labelKey: 'year',
        sublabel: DateTime.fromJSDate(year.from).setZone(timezone).setLocale(locale).toFormat('d LLL yyyy'),
        range: year,
        compareType: 'custom',
      },
    ].map(opt =>
      opt.id === 'weekday' ? { ...opt, weekdayLabel } : opt,
    ) as CompareOption[]
  }

  if (kind === 'week') {
    const week = subtract(range, timezone, { weeks: 1 }, hora)
    const weeks4 = subtract(range, timezone, { weeks: 4 }, hora)
    const year = subtract(range, timezone, { years: 1 }, hora)
    return [
      { id: 'week', labelKey: 'week', sublabel: formatRangeLabel(week, timezone, locale, hora), range: week, compareType: 'week' },
      {
        id: 'weeks4',
        labelKey: 'weeks4',
        sublabel: formatRangeLabel(weeks4, timezone, locale, hora),
        range: weeks4,
        compareType: 'custom',
      },
      { id: 'year', labelKey: 'year', sublabel: formatRangeLabel(year, timezone, locale, hora), range: year, compareType: 'custom' },
    ]
  }

  if (kind === 'month') {
    // Mes completo contra mes completo: restar a cada punta dejaba noviembre contra el 1–30 de octubre (Codex r5 #3).
    const mesCompleto = (dur: DurationLikeObject): DateRange => {
      const from = fechaDelNegocio(range.from, timezone, hora).minus(dur).startOf('month')
      return { ...diasEnteros(from, from.endOf('month'), hora), mover: dur }
    }
    const month = mesCompleto({ months: 1 })
    const year = mesCompleto({ years: 1 })
    return [
      { id: 'month', labelKey: 'month', sublabel: formatMonthLabel(month.from, timezone, locale), range: month, compareType: 'month' },
      { id: 'year', labelKey: 'year', sublabel: formatMonthLabel(year.from, timezone, locale), range: year, compareType: 'custom' },
    ]
  }

  if (kind === 'year') {
    const year1 = subtract(range, timezone, { years: 1 }, hora)
    const year2 = subtract(range, timezone, { years: 2 }, hora)
    const year3 = subtract(range, timezone, { years: 3 }, hora)
    return [
      { id: 'year', labelKey: 'year', sublabel: formatYearLabel(year1.from, timezone), range: year1, compareType: 'custom' },
      { id: 'years2', labelKey: 'years2', sublabel: formatYearLabel(year2.from, timezone), range: year2, compareType: 'custom' },
      { id: 'years3', labelKey: 'years3', sublabel: formatYearLabel(year3.from, timezone), range: year3, compareType: 'custom' },
    ]
  }

  // custom: previous period of equal length + previous year
  const fromDt = DateTime.fromJSDate(range.from).setZone(timezone)
  const toDt = DateTime.fromJSDate(range.to).setZone(timezone)
  // El conteo va por el día de negocio de cada extremo: del 1 a las 4:00 al 11 a las 3:59 son 10 días, no 11 (hz:117e7d39:D6).
  const desdeDia = fechaDelNegocio(range.from, timezone, hora)
  const days = Math.max(1, Math.round(fechaDelNegocio(range.to, timezone, hora).endOf('day').diff(desdeDia, 'days').days))
  const period: DateRange = {
    from: fromDt.minus({ days }).toJSDate(),
    to: toDt.minus({ days }).toJSDate(),
    mover: { days },
  }
  // Un rango a mano de más de un año menos un año se encimaba con el actual y el día del cruce contaba en los dos lados
  // (hz:38821b26:D3). Como el SERVIDOR en el Resumen de ventas: el comparado termina, a más tardar, un instante antes.
  const yearRaw = subtract(range, timezone, { years: 1 }, hora)
  const year: DateRange = { ...yearRaw, to: new Date(Math.min(+yearRaw.to, +range.from - 1)) }
  return [
    { id: 'period', labelKey: 'period', sublabel: formatRangeLabel(period, timezone, locale, hora), range: period, compareType: 'custom' },
    { id: 'year', labelKey: 'year', sublabel: formatRangeLabel(year, timezone, locale, hora), range: year, compareType: 'custom' },
  ]
}

/**
 * hz:117e7d39:D9 — «hasta la misma hora», la misma definición que el Resumen de ventas (`rangoComparado` del SERVIDOR): si el periodo
 * actual va a la mitad, el anterior se lee sólo hasta el mismo momento, movido lo mismo que el periodo. Un periodo que ya terminó o
 * que no ha empezado se compara completo.
 *
 * Cuánto se movió lo dice el propio rango (`anterior.mover`, que pone `buildCompareOptions`): quien lo armó lo sabe. Deducirlo de
 * los dos rangos falló tres rondas seguidas (Codex r1 #3, r2 #3, r3 #2: 91 días también «cuadran» con 3 meses). Sólo se deduce
 * (años, meses o días del calendario del negocio; si no cuadra ninguno, el tiempo exacto) para un rango que no lo trae: el de
 * arranque del hook («Hoy» contra «Ayer») y los de «Gráficas (Home)», que es legacy.
 */
export function cortarALaMismaHora(actual: DateRange, anterior: DateRange, timezone: string, ahora: Date = new Date()): DateRange {
  if (+ahora <= +actual.from || +ahora >= +actual.to) return anterior
  const movido = +DateTime.fromJSDate(ahora)
    .setZone(timezone)
    .minus(moverDelPeriodo(actual, anterior, timezone))
  // Codex r2 #1: el 29-feb a la 1:30 menos un año es el 28-feb a la 1:30, ANTES de que empiece el 28 de negocio (4:00): el rango salía
  // invertido. Entonces se corta lo mismo que lleva el actual desde su inicio, con tope en su final.
  const corte = movido > +anterior.from ? movido : Math.min(+anterior.from + (+ahora - +actual.from), +anterior.to)
  return corte < +anterior.to ? { from: anterior.from, to: new Date(corte) } : anterior
}

/**
 * Cuánto se movió el periodo actual para armar el de comparación: lo que dice el propio rango (`mover`) o, si no lo trae, lo que se
 * deduce de los dos (años, meses o días del calendario del negocio; si no cuadra ninguno, el tiempo exacto). Lo usan el corte «hasta la
 * misma hora» de arriba y «Ventas por hora laboral» (hz:117e7d39:D5), que se lo manda al SERVIDOR.
 */
export function moverDelPeriodo(actual: DateRange, anterior: DateRange, timezone: string): DurationLikeObject {
  const en = (d: Date) => DateTime.fromJSDate(d).setZone(timezone)
  const [desde, hasta, antes, hastaAntes] = [en(actual.from), en(actual.to), en(anterior.from), en(anterior.to)]
  const anios = desde.year - antes.year
  // La unidad es la que mueve las DOS puntas del periodo (Codex r1 #3: el inicio de «últimos 30 días» también cuadra con «un mes
  // antes», y restar un mes perdía un día). La punta final se prueba en los dos sentidos: un mes completo acaba en el último día
  // de SU mes (30-nov ↔ 31-dic). El inicio tiene que cuadrar de ida y de vuelta (Codex r2 #3): del 31-ene, «un mes después» cae
  // en el 28-feb, pero del 28-feb «un mes antes» es el 28-ene; ahí la unidad son los 28 días.
  const mueve = (m: DurationLikeObject) =>
    +antes.plus(m) === +desde &&
    +desde.minus(m) === +antes &&
    (+hastaAntes.plus(m) === +hasta || +hasta.minus(m) === +hastaAntes)
  return (
    anterior.mover ??
    [
      { years: anios },
      { months: anios * 12 + desde.month - antes.month },
      { days: Math.round(desde.startOf('day').diff(antes.startOf('day'), 'days').days) },
    ].find(mueve) ?? { milliseconds: +desde - +antes }
  )
}

/**
 * hz:38821b26:D2 — el Inicio abierto de un día a otro: si el periodo elegido iba en curso en el paso anterior del reloj (`antes`) y
 * ya terminó, devuelve el que va en curso («Hoy» pasa al día de hoy; lo mismo la semana, el mes y el año completos). `null` si no
 * toca moverlo: uno que ya había terminado cuando se eligió («Ayer»), uno que sigue en curso o un rango a mano.
 * Es la ÚNICA función que decide «el periodo terminó»: si un día el negocio cierra su día a otra hora, se cambia aquí.
 */
export function periodoEnCurso(elegido: DateRange, timezone: string, antes: number, ahora: number, hora = 0): DateRange | null {
  if (antes < +elegido.from || antes > +elegido.to || ahora <= +elegido.to) return null
  const unidad = detectRangeKind(elegido, timezone, hora)
  if (unidad === 'custom') return null
  const hoy = fechaDelNegocio(new Date(ahora), timezone, hora)
  return diasEnteros(hoy.startOf(unidad), hoy.endOf(unidad), hora)
}
