import { DateTime } from 'luxon'

/**
 * El selector de fechas habla dos idiomas. El calendario y las casillas trabajan con DÍAS: una fecha a la medianoche
 * del NAVEGADOR (así los pintan react-day-picker y DateInput). Las pantallas le pasan y esperan INSTANTES del día del
 * NEGOCIO (`getLast7Days(tz)`, `mesEnCurso(tz)`…) y los mandan al servidor con `toISOString()`.
 * Mezclarlos corría el rango un día con la computadora en otra zona (D1, 28-oct): en Madrid, elegir «1–8 oct» para un
 * negocio en México mandaba hasta el 7-oct 23:59 y el 8 se perdía; y el botón pintaba el día de Madrid.
 */

/**
 * hz:117e7d39:D6 — el día de negocio: con `hora` h, el día D va de D h:00 a D+1 h:00 − 1 ms en la zona del negocio (las pantallas
 * de la fase 1 pasan `HORA_DE_CORTE`; las demás, nada, y con 0 es el día del calendario de siempre). Una hora que no existe se
 * recorre a la siguiente; una que se repite toma la primera (`set` parte del offset de la medianoche).
 */
export const inicioDelDia = (fecha: DateTime, hora = 0): DateTime => fecha.startOf('day').set({ hour: hora })

/** El último instante del día de negocio de la fecha: un milisegundo antes de que empiece el siguiente. */
export const finDelDia = (fecha: DateTime, hora = 0): DateTime => inicioDelDia(fecha.plus({ days: 1 }), hora).minus({ milliseconds: 1 })

/** La fecha (en la zona) del día de negocio que contiene el instante: antes de las `hora` todavía es el día anterior. */
export function fechaDelNegocio(instante: Date, zona: string, hora = 0): DateTime {
  const t = DateTime.fromJSDate(instante).setZone(zona)
  const dia = t.startOf('day')
  return +t < +inicioDelDia(dia, hora) ? dia.minus({ days: 1 }) : dia
}

/** Los días de negocio enteros de `desde` a `hasta` (fechas en la zona), como instantes. */
export const diasEnteros = (desde: DateTime, hasta: DateTime, hora = 0): { from: Date; to: Date } => ({
  from: inicioDelDia(desde, hora).toJSDate(),
  to: finDelDia(hasta, hora).toJSDate(),
})

/** El día del negocio de un instante, como medianoche del navegador (lo que pintan el calendario y el botón). */
export function diaDelNegocio(instante: Date, zona: string, hora = 0): Date {
  const dt = fechaDelNegocio(instante, zona, hora)
  return new Date(dt.year, dt.month - 1, dt.day)
}

const delDia = (dia: Date, zona: string) =>
  DateTime.fromObject({ year: dia.getFullYear(), month: dia.getMonth() + 1, day: dia.getDate() }, { zone: zona })

/** Del primer instante del primer día al último del último, en la zona del negocio. Un solo día elegido es ese día entero. */
export function instantesDelNegocio(rango: { from: Date; to?: Date }, zona: string, hora = 0): { from: Date; to: Date } {
  return diasEnteros(delDia(rango.from, zona), delDia(rango.to ?? rango.from, zona), hora)
}

/** Mismo rango de días, extremo por extremo: «1–7 oct» y «sólo el 1» NO son el mismo (antes «Aplicar» ignoraba el segundo). */
export function mismoRango(a: { from: Date; to?: Date } | undefined, b: { from: Date; to?: Date } | undefined): boolean {
  if (!a || !b) return a === b
  return mismoDia(a.from, b.from) && mismoDia(a.to, b.to)
}

/** El mismo día del calendario (año, mes y día del navegador). */
export function mismoDia(a: Date | undefined, b: Date | undefined): boolean {
  if (!a || !b) return a === b
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** El día entero anterior al del instante, en la zona del negocio («vs día anterior»). */
export function diaAnteriorDelNegocio(instante: Date, zona: string, hora = 0): { start: string; end: string } {
  const ayer = fechaDelNegocio(instante, zona, hora).minus({ days: 1 })
  return { start: inicioDelDia(ayer, hora).toJSDate().toISOString(), end: finDelDia(ayer, hora).toJSDate().toISOString() }
}

/**
 * ¿Nadie tiene el foco? Al cerrarse el selector, el foco vuelve a su botón sólo si quedó en el cuerpo de la página (el atajo que se tocó
 * ya se quitó) o dentro del propio selector; si ya está en otro control u otro menú, se queda ahí.
 */
export function focoSinDueno(activo: Element | null, contenido: Element | null): boolean {
  return !activo || activo === document.body || !!contenido?.contains(activo)
}
