import { useTranslation } from 'react-i18next'

import { diasSinHora } from '@/pages/OnlineOrdering/lib/hours'
import type { OperatingHours } from '@/types/reservation'

/** «viernes: falta una hora», para que quien agregó un turno sepa por qué no puede guardar (hz:7adb287b:D2). */
export function TurnosSinHora({ hours }: { hours: OperatingHours }) {
  const { t } = useTranslation('reservations')
  return diasSinHora(hours).map(day => (
    <p key={day} role="alert" className="text-sm text-destructive">
      {t('availability.missingTime', { day: t(`settings.operatingHours.days.${day}`) })}
    </p>
  ))
}
