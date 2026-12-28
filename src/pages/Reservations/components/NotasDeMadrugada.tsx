import { useTranslation } from 'react-i18next'

import { overnightNotes, type DayKey } from '@/pages/OnlineOrdering/lib/hours'
import type { OperatingHours } from '@/types/reservation'

/** «viernes: cierra a las 2:00 del sábado», para que quien quiso poner 14:00 y puso 2:00 lo note (hz:dfe25992:D33). */
export function NotasDeMadrugada({ hours, day }: { hours: OperatingHours; day?: DayKey }) {
  const { t } = useTranslation('reservations')
  return overnightNotes(hours)
    .filter(n => !day || n.day === day)
    .map(n => (
      <p key={`${n.day}-${n.close}`} className="text-xs text-muted-foreground">
        {t('availability.overnight', {
          day: t(`settings.operatingHours.days.${n.day}`),
          time: n.close,
          nextDay: t(`settings.operatingHours.days.${n.nextDay}`).toLowerCase(),
        })}
      </p>
    ))
}
