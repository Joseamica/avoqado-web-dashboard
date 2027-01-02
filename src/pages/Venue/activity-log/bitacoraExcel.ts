import { DateTime } from 'luxon'

import type { VenueActivityLogEntry } from '@/services/venueActivity.service'
import { detalleDelMovimiento, quienLoHizo, tituloDe } from './formatActivity'

/** Excel da por dañado un archivo con una celda de más de 32,767 letras. */
const LETRAS_POR_CELDA = 32_767

/**
 * El Excel de la bitácora (hz:a42a8345:D2): cada renglón dice lo mismo que la pantalla. El código de lo que no tiene nombre va completo; en
 * pantalla se corta porque ahí se puede pasar el ratón.
 */
export function renglonesDelExcel(
  logs: VenueActivityLogEntry[],
  personas: Record<string, string>,
  t: (key: string, opts?: Record<string, unknown>) => string,
  zona: string,
  formatDateTime: (iso: string) => string,
  formatCalendarDate: (iso: string) => string,
): Record<string, string>[] {
  const [cuando, quien, accion, sobreQue, cual, detalles] = ['date', 'performedBy', 'action', 'entity', 'which', 'details'].map(c =>
    t(`activityLog.columns.${c}`),
  )
  return logs.map(log => {
    const detalle = detalleDelMovimiento(log, t, personas, formatDateTime, formatCalendarDate)
      .map(d => `${d.label}: ${d.value}`)
      .join(' | ')
    const id = log.entityId?.trim() ?? ''
    return {
      [cuando]: DateTime.fromISO(log.createdAt).setZone(zona).toFormat('yyyy-MM-dd HH:mm:ss'),
      [quien]: quienLoHizo(log, t) ?? t('activityLog.system'),
      [accion]: tituloDe(log, t),
      [sobreQue]: log.entity ? t(`activityLog.entities.${log.entity}`, { defaultValue: log.entity }) : '',
      [cual]: personas[id] || id,
      [detalles]: detalle.length > LETRAS_POR_CELDA ? `${detalle.slice(0, LETRAS_POR_CELDA - 1)}…` : detalle,
    }
  })
}
