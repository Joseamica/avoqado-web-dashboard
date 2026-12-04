/**
 * Resumen de ventas · comparar con otro periodo (carril F2, hz:fefa11b6:D7). El SERVIDOR calcula el rango, las cifras y el cambio; aquí
 * sólo se decide cómo se dice: la ventana exacta de cada lado y el color del cambio según el sentido del renglón.
 */
import { DateTime } from 'luxon'
import { fechaDelNegocio, finDelDia, inicioDelDia } from '@/components/fechasDelSelector'

/** Qué es mejor para el dueño cuando la cifra sube. */
export type Sentido = 'subeBien' | 'subeMal' | 'neutro'
export type Tono = 'mejora' | 'empeora' | 'neutro' | 'igual'

export function tonoDelCambio(sentido: Sentido, difference: number): Tono {
  if (difference === 0) return 'igual'
  if (sentido === 'neutro') return 'neutro'
  return difference > 0 === (sentido === 'subeBien') ? 'mejora' : 'empeora'
}

export interface Rango {
  startDate: string
  endDate: string
}

/** De principio a fin de días enteros. `hora` (hz:117e7d39:D6): con 4, cada día va de las 4:00 a las 3:59:59.999 del otro. */
export function sonDiasCompletos(r: Rango, zona: string, hora = 0): boolean {
  const a = new Date(r.startDate)
  const b = new Date(r.endDate)
  return +a === +inicioDelDia(fechaDelNegocio(a, zona, hora), hora) && +b === +finDelDia(fechaDelNegocio(b, zona, hora), hora)
}

/** Un día con cambio de horario: la misma hora puede existir dos veces, y se escribe con su desfase (UTC−8). */
const conDesfase = (d: DateTime) =>
  d.offset !== d.minus({ hours: 24 }).offset || d.offset !== d.plus({ hours: 24 }).offset ? ` (UTC${d.toFormat('Z').replace('-', '−')})` : ''

/**
 * La ventana exacta de un lado. Con `conHoras` (alguno de los dos lados no es de días completos): fecha y hora de inicio y de fin. Si no,
 * sólo las fechas: las de su día de negocio con `hora` (hz:117e7d39:D6: el 5-dic-2026 de 4:00 a 3:59:59.999 del 6 es
 * «sáb 5 dic»). El año sólo si no es el de `hoy`.
 */
export function ventanaDelPeriodo(r: Rango, zona: string, conHoras: boolean, locale: string, hoy: Date = new Date(), hora = 0): string {
  const instante = (iso: string) => DateTime.fromISO(iso, { zone: zona })
  const dia = (iso: string) => (conHoras ? instante(iso) : fechaDelNegocio(new Date(iso), zona, hora))
  const a = dia(r.startDate).setLocale(locale)
  const b = dia(r.endDate).setLocale(locale)
  const anioDeHoy = DateTime.fromJSDate(hoy).setZone(zona).year
  const conAnio = a.year !== anioDeHoy || b.year !== anioDeHoy
  const fecha = (d: DateTime) => d.toFormat(conAnio ? 'ccc d LLL yyyy' : 'ccc d LLL')
  const reloj = (d: DateTime) => d.toLocaleString(DateTime.TIME_SIMPLE) + conDesfase(d)
  if (conHoras) {
    return a.hasSame(b, 'day') ? `${fecha(a)}, ${reloj(a)} – ${reloj(b)}` : `${fecha(a)}, ${reloj(a)} – ${fecha(b)}, ${reloj(b)}`
  }
  if (a.hasSame(b, 'day')) return fecha(a)
  return `${fecha(a)} – ${fecha(b)}`
}
