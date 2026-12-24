import { useTranslation } from 'react-i18next'

/** Renglón bajo «Hora inicio» y «Hora fin» («HH:mm»): qué falta para aplicar, o que el horario pasa de medianoche. */
export function AvisoDeHoras({ inicio, fin }: { inicio: string; fin: string }) {
  const { t } = useTranslation('reports')
  const pasaDeMedianoche = inicio > fin
  if (inicio && fin && !pasaDeMedianoche) return null
  return (
    <p role="status" className="text-xs text-muted-foreground">
      {t(!inicio || !fin ? 'salesByItem.controls.hoursFilter.missingHour' : 'salesByItem.controls.hoursFilter.endsNextDay')}
    </p>
  )
}
