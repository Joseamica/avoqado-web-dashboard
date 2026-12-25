import { useTranslation } from 'react-i18next'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'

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

/** La leyenda junto a la fecha: con un horario ya aplicado que pasa de medianoche, el día del reporte es ese horario y no el del corte. */
export function LeyendaDelDia({ inicio, fin }: { inicio?: string; fin?: string }) {
  const { t } = useTranslation('reports')
  if (!inicio || !fin || inicio <= fin) return <LeyendaDelCorte />
  return (
    <p className="text-xs text-muted-foreground">
      {t('salesByItem.controls.hoursFilter.dayOfTheSchedule', { start: inicio, end: fin })}
    </p>
  )
}
