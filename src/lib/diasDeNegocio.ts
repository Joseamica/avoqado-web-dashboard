import { DateTime } from 'luxon'

/** La hora en que empieza el día de negocio, la misma del corte de la caja y del SERVIDOR (`BUSINESS_DAY_START_HOUR`). */
export const HORA_DE_CORTE = 4

/**
 * «Ventas por hora laboral» (hz:117e7d39:D5): los días de negocio (4:00 a. m. a 4:00 a. m.) del periodo elegido en el Inicio y de su
 * comparación, en la zona del negocio. Antes de las 4:00 todavía corre el día de negocio de ayer (como el «Today» de Toast): un periodo
 * que llega a hoy se recorre un día, y su comparación con él. El SERVIDOR arma las ventanas y corta la comparación a la misma hora.
 */
export function diasDeNegocio(
  actual: { from: Date; to: Date },
  anterior: { from: Date; to: Date },
  zona: string,
  ahora: Date,
): { desde: string; hasta: string; anteriorDesde: string; anteriorHasta: string } {
  const local = (d: Date) => DateTime.fromJSDate(d).setZone(zona)
  const t = local(ahora)
  const recorre = t.hour < HORA_DE_CORTE && local(actual.to).toISODate()! >= t.toISODate()! ? 1 : 0
  const fecha = (d: Date) => local(d).minus({ days: recorre }).toISODate()!
  return { desde: fecha(actual.from), hasta: fecha(actual.to), anteriorDesde: fecha(anterior.from), anteriorHasta: fecha(anterior.to) }
}
