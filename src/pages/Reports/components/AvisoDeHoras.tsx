import { useTranslation } from 'react-i18next'
import { LeyendaDelCorte } from '@/components/LeyendaDelCorte'
import { HORA_DE_CORTE } from '@/lib/diasDeNegocio'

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

const enMinutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/**
 * Qué día lee el SERVIDOR con ese horario, si no es el del corte. La MISMA cuenta que `recorridoDelHorario` (avoqado-server,
 * `sales-by-item.dashboard.service.ts`): si cambia allá, cambia aquí. Un horario al que el corte de las 4:00 le cae dentro es de la
 * fecha donde cae su mayor parte (hz:08222a89:D3); «desde las 00:00» es «desde que empieza el día» y no se mueve.
 */
function diaDelHorario(inicio: string, fin: string) {
  if (inicio > fin) return 'dayOfTheSchedule'
  const corte = HORA_DE_CORTE * 60
  const [desde, hasta] = [enMinutos(inicio), enMinutos(fin)]
  if (desde === 0 || desde >= corte || hasta < corte) return null
  return corte - desde <= hasta + 1 - corte ? 'dayOfTheScheduleSameDay' : 'dayOfTheScheduleNextMorning'
}

/** La leyenda junto a la fecha: con un horario ya aplicado que mueve el día del reporte, el día es ese horario y no el del corte. */
export function LeyendaDelDia({ inicio, fin }: { inicio?: string; fin?: string }) {
  const { t } = useTranslation('reports')
  const dia = inicio && fin && diaDelHorario(inicio, fin)
  if (!dia) return <LeyendaDelCorte />
  return <p className="text-xs text-muted-foreground">{t(`salesByItem.controls.hoursFilter.${dia}`, { start: inicio, end: fin })}</p>
}
