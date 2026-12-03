import { DateTime, Duration } from 'luxon'
import { moverDelPeriodo, type DateRange } from '@/utils/dashboard-comparison'

/** La hora en que empieza el día de negocio, la misma del corte de la caja y del SERVIDOR (`BUSINESS_DAY_START_HOUR`). */
export const HORA_DE_CORTE = 4

/**
 * «Ventas por hora laboral» (hz:117e7d39:D5): los días de negocio (4:00 a. m. a 4:00 a. m.) del periodo elegido en el Inicio y de su
 * comparación, en la zona del negocio. Antes de las 4:00 todavía corre el día de negocio de ayer (como el «Today» de Toast): un periodo
 * que llega a hoy se recorre un día, y su comparación con él.
 *
 * `mover`: cuánto se movió la comparación (ISO 8601: «P1D», «P1M», «P1Y»…), con la MISMA regla que las demás filas del Inicio
 * (`moverDelPeriodo`; Codex panel r1 #1). Con él el SERVIDOR corta las dos lecturas a la misma hora con un solo reloj (r2 #2).
 */
export function diasDeNegocio(
  actual: DateRange,
  anterior: DateRange,
  zona: string,
  ahora: Date,
): { desde: string; hasta: string; anteriorDesde: string; anteriorHasta: string; mover: string } {
  const local = (d: Date) => DateTime.fromJSDate(d).setZone(zona)
  const t = local(ahora)
  const recorre = t.hour < HORA_DE_CORTE && local(actual.to).toISODate()! >= t.toISODate()! ? 1 : 0
  const fecha = (d: Date) => local(d).minus({ days: recorre }).toISODate()!
  return {
    desde: fecha(actual.from),
    hasta: fecha(actual.to),
    anteriorDesde: fecha(anterior.from),
    anteriorHasta: fecha(anterior.to),
    mover: Duration.fromObject(moverDelPeriodo(actual, anterior, zona)).toISO()!,
  }
}
