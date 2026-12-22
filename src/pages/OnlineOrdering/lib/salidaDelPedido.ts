import { DateTime } from 'luxon'
import { useTranslation } from 'react-i18next'

import type { SalidaDelPedido } from '@/types/onlineOrdering'
import { getIntlLocale } from '@/utils/i18n-locale'
import { useVenueDateTime } from '@/utils/datetime'

/**
 * hz:a5bfc2b4:D1 · «Para la salida de hoy, 9:00» / «de mañana, 9:00» / «del 24 dic, 9:00», con la clase si la trae.
 * «Hoy» y «mañana» se comparan por fecha en la zona del negocio, contra `ahora` (la hora del SERVIDOR). Sin hora válida, `null`:
 * quien llama deja el texto de siempre.
 */
export function useTextoDeSalida() {
  const { t, i18n } = useTranslation('onlineOrdering')
  const { formatTime, formatDateISO } = useVenueDateTime()
  const locale = getIntlLocale(i18n?.language)
  return (salida: SalidaDelPedido, ahora: number): string | null => {
    const dia = DateTime.fromISO(formatDateISO(salida.hora))
    if (!dia.isValid) return null
    const hoy = formatDateISO(new Date(ahora))
    const time = formatTime(salida.hora)
    const linea =
      dia.toISODate() === hoy
        ? t('salida.hoy', { time })
        : dia.toISODate() === DateTime.fromISO(hoy).plus({ days: 1 }).toISODate()
          ? t('salida.manana', { time })
          : t('salida.otro', { date: dia.setLocale(locale).toFormat('d LLL'), time })
    return salida.clase ? t('salida.conClase', { linea, clase: salida.clase }) : linea
  }
}

/** hz:a5bfc2b4:D1 · «21 dic» si `hora` no es de hoy (en la zona del negocio, contra `ahora`, la hora del SERVIDOR); si es de hoy, `null`. */
export function useDiaSiNoEsHoy() {
  const { i18n } = useTranslation('onlineOrdering')
  const { formatDateISO } = useVenueDateTime()
  const locale = getIntlLocale(i18n?.language)
  return (hora: string, ahora: number): string | null => {
    const dia = formatDateISO(hora)
    return dia === formatDateISO(new Date(ahora)) ? null : DateTime.fromISO(dia).setLocale(locale).toFormat('d LLL')
  }
}
