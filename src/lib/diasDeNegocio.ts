import { DateTime, type DurationLikeObject } from 'luxon'
import { cortarALaMismaHora } from '@/utils/dashboard-comparison'

/** La hora en que empieza el día de negocio, la misma del corte de la caja y del SERVIDOR (`BUSINESS_DAY_START_HOUR`). */
export const HORA_DE_CORTE = 4

/**
 * «Ventas por hora laboral» (hz:117e7d39:D5): los días de negocio (4:00 a. m. a 4:00 a. m.) del periodo elegido en el Inicio y de su
 * comparación, en la zona del negocio. Antes de las 4:00 todavía corre el día de negocio de ayer (como el «Today» de Toast): un periodo
 * que llega a hoy se recorre un día, y su comparación con él.
 *
 * `anteriorCorte`: si el periodo de negocio va a la mitad, hasta dónde se lee su comparación, con la MISMA regla que las demás filas del
 * Inicio (`cortarALaMismaHora`, con lo que movió el selector: un mes antes, un año antes…; Codex panel r1 #1). El SERVIDOR sólo lo acota.
 */
export function diasDeNegocio(
  actual: { from: Date; to: Date },
  anterior: { from: Date; to: Date; mover?: DurationLikeObject },
  zona: string,
  ahora: Date,
): { desde: string; hasta: string; anteriorDesde: string; anteriorHasta: string; anteriorCorte?: string } {
  const local = (d: Date) => DateTime.fromJSDate(d).setZone(zona)
  const t = local(ahora)
  const recorre = t.hour < HORA_DE_CORTE && local(actual.to).toISODate()! >= t.toISODate()! ? 1 : 0
  const fecha = (d: Date) => local(d).minus({ days: recorre }).toISODate()!
  const dias = {
    desde: fecha(actual.from),
    hasta: fecha(actual.to),
    anteriorDesde: fecha(anterior.from),
    anteriorHasta: fecha(anterior.to),
  }
  // Las ventanas de negocio: de las 4:00 de la primera fecha a las 4:00 del día siguiente a la última.
  const ventana = (desde: string, hasta: string) => ({
    from: DateTime.fromISO(desde, { zone: zona }).set({ hour: HORA_DE_CORTE }).toJSDate(),
    to: DateTime.fromISO(hasta, { zone: zona }).plus({ days: 1 }).set({ hour: HORA_DE_CORTE }).toJSDate(),
  })
  const ventanaAnterior = { ...ventana(dias.anteriorDesde, dias.anteriorHasta), mover: anterior.mover }
  const leido = cortarALaMismaHora(ventana(dias.desde, dias.hasta), ventanaAnterior, zona, ahora)
  return +leido.to < +ventanaAnterior.to ? { ...dias, anteriorCorte: leido.to.toISOString() } : dias
}
