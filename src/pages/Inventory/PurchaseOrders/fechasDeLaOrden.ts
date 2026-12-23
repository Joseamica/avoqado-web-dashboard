import { DateTime } from 'luxon'
import type { DateFilter } from '@/components/filters/DateFilterContent'

/**
 * Las fechas de una orden de compra (la de orden y la de entrega esperada) son DÍAS del negocio (D48, hz:77bc0e80:D48).
 * El asistente guarda la medianoche del negocio; el SERVIDOR (reorden, POS) guarda la hora real; y el asistente viejo
 * guardaba la medianoche UTC del día. Todo se lee con `diaDeLaOrden` para que la lista, el detalle, los filtros y la
 * edición digan el mismo día, esté donde esté el navegador.
 */

export const hoyEn = (zona: string, ahora: Date = new Date()) => DateTime.fromJSDate(ahora).setZone(zona).toISODate() as string

export const inicioDelDiaEn = (dia: string, zona: string) => DateTime.fromISO(dia, { zone: zona }).toUTC().toISO() as string

export function diaDeLaOrden(valor: string | Date | null | undefined, zona: string): string | null {
  if (!valor) return null
  const dt = typeof valor === 'string' ? DateTime.fromISO(valor, { zone: 'utc' }) : DateTime.fromJSDate(valor, { zone: 'utc' })
  if (!dt.isValid) return null
  // ponytail: medianoche UTC exacta = lo que guardaba el asistente viejo, que ya era un día de calendario. Una hora real
  // del SERVIDOR en ese milisegundo exacto saldría un día después; para borrar esta regla, corregir esas filas en la base.
  if (dt.hour === 0 && dt.minute === 0 && dt.second === 0 && dt.millisecond === 0) return dt.toISODate()
  return dt.setZone(zona).toISODate()
}

/** «07/12/2026» (dd/mm/aaaa), como lo enseñaba el detalle de la orden. */
export const formatoDelDiaMx = (dia: string | null) => (dia ? dia.split('-').reverse().join('/') : '-')

/** «7/12/2026» o «12/7/2026», según el idioma del navegador, sin pasar el día por ninguna zona. */
export const formatoDelDia = (dia: string | null) => (dia ? DateTime.fromISO(dia).toLocaleString(DateTime.DATE_SHORT) : '—')

export function cumpleFiltroDeFecha(
  valor: string | Date | null | undefined,
  filtro: DateFilter,
  zona: string,
  ahora: Date = new Date(),
): boolean {
  if (!valor) return false
  if (filtro.operator === 'last') {
    const n = typeof filtro.value === 'number' ? filtro.value : parseInt(String(filtro.value)) || 0
    const corte = new Date(ahora)
    if (filtro.unit === 'hours') corte.setHours(ahora.getHours() - n)
    else if (filtro.unit === 'days') corte.setDate(ahora.getDate() - n)
    else if (filtro.unit === 'weeks') corte.setDate(ahora.getDate() - n * 7)
    else if (filtro.unit === 'months') corte.setMonth(ahora.getMonth() - n)
    return new Date(valor) >= corte
  }
  // Los demás comparan el DÍA que enseña la lista con el día elegido ('YYYY-MM-DD' del calendario).
  const dia = diaDeLaOrden(valor, zona)
  if (!dia) return false
  const desde = String(filtro.value ?? '')
  switch (filtro.operator) {
    case 'on':
      return dia === desde
    case 'before':
      return dia < desde
    case 'after':
      return dia > desde
    case 'between':
      return dia >= desde && dia <= String(filtro.value2 ?? '')
    default:
      return true
  }
}
