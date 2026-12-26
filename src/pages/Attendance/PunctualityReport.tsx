import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Clock, MinusCircle } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { attendanceService, type AttendanceReportRow, type AttendanceStatus } from '@/services/attendance.service'
import { useVenueDateTime } from '@/utils/datetime'
import { AgregarChecada, type Falta } from './AgregarChecada'

/**
 * Reporte de puntualidad: el cuadrante contra lo que pasó. Desde una «Falta» se agrega la checada que no se marcó.
 *
 * Los días sin novedad no llegan (el servidor ya los omite). Quien no tiene cuadrante sale
 * como «Sin horario» en gris, nunca en rojo: la prueba viva de que nadie está obligado a
 * llenar horarios para usar el reloj.
 */

interface Props {
  venueId: string
  startDate: string
  endDate: string
  puedeAgregar?: boolean
}

export function PunctualityReport({ puedeAgregar, ...props }: Props) {
  const { venueTimezone } = useVenueDateTime()
  // La ventana va FUERA de la tabla: el reporte se relee solo y, si ese día deja de ser «Falta», se llevaba lo escrito.
  const [falta, setFalta] = useState<Falta | null>(null)
  return (
    <>
      <Reporte {...props} onAgregar={puedeAgregar ? setFalta : undefined} />
      {falta && <AgregarChecada venueId={props.venueId} venueTimezone={venueTimezone} falta={falta} alCerrar={() => setFalta(null)} />}
    </>
  )
}

function Reporte({ venueId, startDate, endDate, onAgregar }: Omit<Props, 'puedeAgregar'> & { onAgregar?: (falta: Falta) => void }) {
  const { t } = useTranslation('attendance')
  const { formatCalendarDate, formatTime } = useVenueDateTime()

  const query = useQuery({
    queryKey: ['attendance', 'report', venueId, startDate, endDate],
    queryFn: () => attendanceService.getReport(venueId, startDate, endDate),
    enabled: !!venueId,
  })
  const { data, isLoading, refetch } = query

  const rows = data?.rows ?? []
  const lateCount = rows.filter(r => r.status === 'LATE').length
  const absentCount = rows.filter(r => r.status === 'ABSENT').length

  if (isLoading) return <p className="text-sm text-muted-foreground">{t('loading')}</p>

  // Un 500 NO es "todos llegaron a tiempo": antes `rows` vacío caía en el estado sin novedades
  // y un gerente se quedaba tranquilo con un reporte roto (auditoría Codex fase 2, hallazgo 2).
  // Tampoco sin internet: la consulta se pausa sin error, y `rows` vacío volvía a decir «sin novedades».
  if (data === undefined && falloDeCarga(query)) return <LoadError t={t} onRetry={() => refetch()} />

  if (rows.length === 0) {
    return (
      <>
        <AvisoDeCarga query={query} hayDatos />
        <Card className="border-input">
          <CardContent className="p-8 text-center space-y-1">
            <p className="text-sm font-medium">{t('report.empty.title')}</p>
            <p className="text-sm text-muted-foreground">{t('report.empty.description')}</p>
          </CardContent>
        </Card>
      </>
    )
  }

  return (
    <div className="space-y-3">
      <AvisoDeCarga query={query} hayDatos />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{t('report.grace', { minutes: data?.graceMinutes ?? 10 })}</span>
        {lateCount > 0 && (
          <Badge variant="outline" className="rounded-full">
            {t('report.lateCount', { count: lateCount })}
          </Badge>
        )}
        {absentCount > 0 && (
          <Badge variant="destructive" className="rounded-full">
            {t('report.absentCount', { count: absentCount })}
          </Badge>
        )}
      </div>

      <Card className="border-input">
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">{t('report.cols.person')}</th>
                <th className="px-4 py-3 font-medium">{t('report.cols.date')}</th>
                <th className="px-4 py-3 font-medium">{t('report.cols.expected')}</th>
                <th className="px-4 py-3 font-medium">{t('report.cols.in')}</th>
                <th className="px-4 py-3 font-medium">{t('report.cols.out')}</th>
                <th className="px-4 py-3 font-medium">{t('report.cols.status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={`${row.staffVenueId}-${row.date}`} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-medium">{row.name}</td>
                  <td className="px-4 py-3 tabular-nums text-muted-foreground">{formatCalendarDate(row.date)}</td>
                  <td className="px-4 py-3 tabular-nums text-muted-foreground">
                    {row.expectedStart ? (
                      `${row.expectedStart} – ${row.expectedEnd}`
                    ) : (
                      <span className="text-muted-foreground/70">{t('report.noSchedule')}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{row.clockInTime ? formatTime(row.clockInTime) : '—'}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {row.clockOutTime ? formatTime(row.clockOutTime) : row.clockInTime ? t('stillIn') : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge row={row} t={t} />
                      {onAgregar && row.status === 'ABSENT' && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          data-tour="attendance-add-missing-entry"
                          onClick={() =>
                            onAgregar({
                              staffId: row.staffId,
                              name: row.name,
                              date: row.date,
                              start: row.expectedStart,
                              end: row.expectedEnd,
                            })
                          }
                        >
                          {t('add.button')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}

export function LoadError({ t, onRetry }: { t: (k: string) => string; onRetry: () => void }) {
  return (
    <Card className="border-destructive/40" role="alert">
      <CardContent className="p-8 text-center space-y-2">
        <p className="text-sm font-medium">{t('loadError.title')}</p>
        <p className="text-sm text-muted-foreground">{t('loadError.description')}</p>
        <Button variant="outline" size="sm" className="cursor-pointer" onClick={onRetry}>
          {t('loadError.retry')}
        </Button>
      </CardContent>
    </Card>
  )
}

function StatusBadge({ row, t }: { row: AttendanceReportRow; t: (k: string, o?: Record<string, unknown>) => string }) {
  const s: AttendanceStatus = row.status
  const early =
    row.earlyLeaveMinutes > 0 ? (
      <Badge variant="outline" className="rounded-full gap-1 ml-1">
        {t('report.earlyLeave', { minutes: row.earlyLeaveMinutes })}
      </Badge>
    ) : null

  if (s === 'LATE')
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <Badge variant="outline" className="rounded-full gap-1 border-amber-500/40 text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3 w-3" />
          {t('report.late', { minutes: row.lateMinutes })}
        </Badge>
        {early}
      </span>
    )
  if (s === 'ABSENT')
    return (
      <Badge variant="destructive" className="rounded-full gap-1">
        <MinusCircle className="h-3 w-3" />
        {t('report.absent')}
      </Badge>
    )
  if (s === 'ON_TIME')
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <Badge variant="secondary" className="rounded-full gap-1">
          <CheckCircle2 className="h-3 w-3" />
          {t('report.onTime')}
        </Badge>
        {early}
      </span>
    )
  if (s === 'PENDING')
    return (
      <Badge variant="outline" className="rounded-full gap-1">
        <Clock className="h-3 w-3" />
        {t('report.pending')}
      </Badge>
    )
  // NO_SCHEDULE y DAY_OFF: gris, sin juicio
  return (
    <Badge variant="outline" className="rounded-full text-muted-foreground">
      {s === 'DAY_OFF' ? t('report.dayOff') : t('report.noSchedule')}
    </Badge>
  )
}
