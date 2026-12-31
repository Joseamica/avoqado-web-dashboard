import { DateTime } from 'luxon'
import { useTranslation } from 'react-i18next'
import { useVenueDateTime, zonaValida } from '@/utils/datetime'
import { getIntlLocale } from '@/utils/i18n-locale'

/**
 * Los días de un encargo (entrega, vigencia) son de calendario, 'YYYY-MM-DD': no se corren con la zona de la sucursal, que aquí sólo dice qué día es
 * hoy. Se leen cortos, «14 feb», o con el mes completo; con el año, sólo si no es el de hoy.
 */
export function useDias() {
  const { t, i18n } = useTranslation('workOrders')
  const { venueTimezone } = useVenueDateTime()
  const locale = getIntlLocale(i18n.language)
  const hoy = DateTime.now().setZone(zonaValida(venueTimezone)).toISODate()!
  const leer = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' }).setLocale(locale)

  const dia = (iso: string, month: 'short' | 'long' = 'short') =>
    leer(iso).toLocaleString({ day: 'numeric', month, ...(iso.slice(0, 4) !== hoy.slice(0, 4) && { year: 'numeric' }) })
  /** «14 feb, 5:30 p.m.», «14 feb» o «sin fecha». */
  const entrega = ({ promisedOn, promisedTime }: { promisedOn: string | null; promisedTime: string | null }) => {
    if (!promisedOn) return t('detail.delivery.none')
    if (!promisedTime) return dia(promisedOn)
    return t('detail.delivery.dayTime', {
      day: dia(promisedOn),
      time: leer(`${promisedOn}T${promisedTime}`).toLocaleString(DateTime.TIME_SIMPLE),
    })
  }
  return { hoy, dia, entrega }
}
