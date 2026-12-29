import { DateTime, Duration, IANAZone } from 'luxon'
import { fechaDelNegocio } from '@/components/fechasDelSelector'
import { moverDelPeriodo, type DateRange } from '@/utils/dashboard-comparison'

/** La hora en que empieza el día de negocio, la misma del corte de la caja y del SERVIDOR (`BUSINESS_DAY_START_HOUR`). */
export const HORA_DE_CORTE = 4

/**
 * hz:117e7d39:D6 — la marca de versión: con ella el SERVIDOR interpreta y agrupa por día de negocio; sin ella, como siempre (así un
 * panel viejo no se mueve). La mandan sólo las peticiones de las pantallas de la fase 1, junto a sus demás parámetros.
 */
export const DIA_DE_NEGOCIO = { diaDeNegocio: '1' } as const

/**
 * «Ventas por hora laboral» (hz:117e7d39:D5): los días de negocio (4:00 a. m. a 4:00 a. m.) del periodo elegido en el Inicio y de su
 * comparación, en la zona del negocio. Cada extremo es SU día de negocio (hz:117e7d39:D6, Codex plan r2 #1): el Inicio ya elige días
 * de negocio, así que a la 1:30 «Hoy» (5-dic 4:00 → 6-dic 3:59:59.999) es el 5 en las dos puntas, sin mirar el reloj.
 *
 * `mover`: cuánto se movió la comparación (ISO 8601: «P1D», «P1M», «P1Y»…), con la MISMA regla que las demás filas del Inicio
 * (`moverDelPeriodo`; Codex panel r1 #1). Con él el SERVIDOR corta las dos lecturas a la misma hora con un solo reloj (r2 #2).
 *
 * `hora`: la del hook (`conDiaDeNegocio` ? `HORA_DE_CORTE` : 0), la misma con que el Inicio armó sus rangos: sin el día de negocio, un
 * «Hoy» de calendario del 6 pide el 6, no el 5 (T8 Minor 3).
 */
export function diasDeNegocio(
  actual: DateRange,
  anterior: DateRange,
  zona: string,
  hora = HORA_DE_CORTE,
): { desde: string; hasta: string; anteriorDesde: string; anteriorHasta: string; mover: string } {
  const fecha = (d: Date) => fechaDelNegocio(d, zona, hora).toISODate()!
  return {
    desde: fecha(actual.from),
    hasta: fecha(actual.to),
    anteriorDesde: fecha(anterior.from),
    anteriorHasta: fecha(anterior.to),
    mover: Duration.fromObject(moverDelPeriodo(actual, anterior, zona)).toISO()!,
  }
}

// Una zona vacía o mal escrita daría «null» en el nombre: ahí, la de Ciudad de México.
const zonaDelArchivo = (zona?: string | null) => (zona && IANAZone.isValidZone(zona) ? zona : 'America/Mexico_City')

/**
 * hz:fe08a09c:D5: los días que enseña el selector, para el nombre del archivo («2026-12-20-2026-12-26»). Nunca `toISOString()`: el
 * rango termina a las 3:59:59.999 del día siguiente y el nombre decía un día de más.
 */
export const rangoParaArchivo = (rango: DateRange, zona?: string | null): string =>
  [rango.from, rango.to].map(d => fechaDelNegocio(d, zonaDelArchivo(zona), HORA_DE_CORTE).toISODate()).join('-')

/** La fecha de hoy en la zona del negocio, para el nombre del archivo: en UTC, después de las 18:00 de México ya era mañana. */
export const hoyParaArchivo = (zona?: string | null): string => DateTime.now().setZone(zonaDelArchivo(zona)).toISODate()!

/**
 * hz:5c5a6715:D2: el día y el mes que Contabilidad trae puestos (gastos, pólizas, IVA, ISR…). Son de CALENDARIO en la zona del negocio:
 * la fecha fiscal no sigue el corte de las 4:00.
 */
export const hoyFiscal = hoyParaArchivo
export const mesFiscal = (zona?: string | null): string => hoyFiscal(zona).slice(0, 7)
