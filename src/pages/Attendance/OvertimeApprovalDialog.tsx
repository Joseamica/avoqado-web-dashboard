import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga, BotonReintentar } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { attendanceService, type AttendanceReport, type AttendanceReportRow, type PayrollSummaryRow } from '@/services/attendance.service'
import { useVenueDateTime } from '@/utils/datetime'

/**
 * Autorizar horas extra, día por día.
 *
 * Decisión del founder (29-ago-2026): las horas extra no se pagan por el solo hecho de que el
 * reloj las midiera. Este panel es donde alguien las firma.
 *
 * 🔴 Es día por día A PROPÓSITO, sin botón de "autorizar todo el periodo". Un botón así
 * convierte la autorización en un trámite de un clic y deja de ser un control — que es
 * exactamente lo que se quiso evitar al pedirla.
 */

interface Props {
  venueId: string
  startDate: string
  endDate: string
  persona: PayrollSummaryRow | null
  onClose: () => void
}

/** 150 → "2h 30m". */
function hm(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  if (!h) return `${m}m`
  return m ? `${h}h ${m}m` : `${h}h`
}

/** Lo que el gerente tenía enfrente cuando tocó un día: eso es lo que firma, aunque el reporte se refresque debajo. */
interface Visto {
  valor: string
  revision: string | null
  huella: string | null
}
interface Envio {
  staffVenueId: string
  date: string
  minutes: number
  revision: string | null
  huella: string | null
}

export function OvertimeApprovalDialog(props: Props) {
  const { persona, onClose } = props
  return (
    <Dialog open={!!persona} onOpenChange={abierto => !abierto && onClose()}>
      {/* Nace de nuevo cada vez que se abre: ni lo tecleado ni el aviso de un envío pasan a la siguiente persona. */}
      {persona && <Dias key={persona.staffVenueId} {...props} persona={persona} />}
    </Dialog>
  )
}

function Dias({ venueId, startDate, endDate, persona }: Props & { persona: PayrollSummaryRow }) {
  const { t } = useTranslation('attendance')
  const { formatCalendarDate } = useVenueDateTime()
  const queryClient = useQueryClient()

  // Los días que el gerente ya tocó, mientras no queden guardados.
  const [tocados, setTocados] = useState<Record<string, Visto>>({})
  const [errorDe, setErrorDe] = useState<Record<string, string>>({})

  // Misma clave que usa el reporte de puntualidad: si ya se cargó, esto no pide nada.
  const claveDelReporte = ['attendance', 'report', venueId, startDate, endDate]
  const reporte = useQuery({
    queryKey: claveDelReporte,
    queryFn: () => attendanceService.getReport(venueId, startDate, endDate),
  })
  const { data } = reporte

  const dias = (data?.rows ?? [])
    .filter(r => r.staffVenueId === persona.staffVenueId && r.overtimeMinutes > 0)
    .sort((a, b) => a.date.localeCompare(b.date))

  const claveDelEnvio = ['attendance', 'overtime-approval', venueId]
  const autorizar = useMutation({
    mutationKey: claveDelEnvio,
    mutationFn: ({ staffVenueId, date, minutes, revision, huella }: Envio) =>
      attendanceService.approveOvertime(venueId, staffVenueId, {
        date,
        minutesApproved: minutes,
        // 🔴 La revisión que se tenía ENFRENTE. Sin ella el servidor rechaza corregir una
        // autorización que ya existe, para que dos gerentes no se pisen en silencio.
        ...(revision ? { expectedUpdatedAt: revision } : {}),
        // 🔴 Y la JORNADA que se tenía enfrente. Son dos carreras distintas: aquélla protege
        // de otro gerente firmando a la vez; ésta, de que alguien edite la CHECADA entre que
        // se abre este panel y se toca «Autorizar». Sin ella la firma se estampaba sobre las
        // horas nuevas y nacía «vigente» sin que nadie las hubiera mirado.
        ...(huella ? { expectedSourceFingerprint: huella } : {}),
      }),
    onSuccess: (quedo, { staffVenueId, date, revision, huella }) => {
      setTocados(({ [date]: _guardado, ...demas }) => demas)
      // Lo que contestó el servidor se pinta ya, con su revisión: se puede corregir sin esperar al reporte. Sólo si el renglón sigue
      // como cuando se firmó: una respuesta tardía no revive lo que otra persona ya cambió.
      if (!quedo.updatedAt) return
      queryClient.setQueryData<AttendanceReport>(
        claveDelReporte,
        r =>
          r && {
            ...r,
            rows: r.rows.map(f =>
              f.staffVenueId === staffVenueId &&
              f.date === date &&
              f.overtimeFingerprint === huella &&
              f.overtimeApprovedUpdatedAt === revision
                ? { ...f, overtimeApprovedMinutes: quedo.minutesApproved, overtimeApprovedUpdatedAt: quedo.updatedAt! }
                : f,
            ),
          },
      )
    },
    onSettled: () => {
      // El reporte y la nómina leen lo mismo: los dos se refrescan, también tras un error (pudo haber quedado). Sin esperarlos:
      // un reporte lento no debe tapar lo que ya contestó el servidor.
      queryClient.invalidateQueries({ queryKey: claveDelReporte })
      queryClient.invalidateQueries({ queryKey: ['attendance', 'payroll', venueId, startDate, endDate] })
    },
  })
  // 🔴 Un envío en camino sobrevive a cerrar la ventana: mientras no conteste no se manda otro, ni de otra persona.
  const enCamino = useMutationState({
    filters: { mutationKey: claveDelEnvio, status: 'pending' },
    select: m => m.state.variables as Envio,
  })
  const error = autorizar.error as any
  const status = error?.response?.status
  // 🔴 Cambió lo que tenía enfrente (otra persona autorizó, o se editó la checada): hay que cerrar y volver a abrir, para que
  // un segundo toque no firme horas que nadie miró. El servidor no contesta 409 si lo que hay es este mismo envío.
  const cambio = status === 409
  const ocupado = enCamino.length > 0 || cambio

  // 🔴 Lo que dice el campo es lo que se manda. Prellenado con lo MEDIDO cuando nadie lo ha
  // revisado: el caso normal es autorizar lo que se trabajó, y obligarlo a teclearlo cada vez
  // empuja a aprobar sin mirar.
  const visto = (dia: AttendanceReportRow): Visto =>
    tocados[dia.date] ?? {
      valor: String(dia.overtimeApprovedMinutes ?? dia.overtimeMinutes),
      revision: dia.overtimeApprovedUpdatedAt,
      huella: dia.overtimeFingerprint,
    }
  const tocar = (dia: AttendanceReportRow, cambios: Partial<Visto> = {}) =>
    setTocados(b => ({ ...b, [dia.date]: { ...visto(dia), ...b[dia.date], ...cambios } }))

  function guardar(dia: AttendanceReportRow) {
    const { date, overtimeMinutes: medidos } = dia
    const { valor, revision, huella } = visto(dia)
    const minutes = valor === '' ? NaN : Number(valor)
    if (!Number.isInteger(minutes) || minutes < 0) {
      setErrorDe(e => ({ ...e, [date]: t('payroll.overtime.approve.invalid') }))
      return
    }
    if (minutes > medidos) {
      // Se avisa ANTES de mandar: el servidor también lo rechaza, pero hacer el viaje para
      // enseñar un error que ya se sabía es peor experiencia.
      setErrorDe(e => ({ ...e, [date]: t('payroll.overtime.approve.tooMuch', { max: medidos }) }))
      return
    }
    setErrorDe(e => ({ ...e, [date]: '' }))
    tocar(dia)
    autorizar.mutate({ staffVenueId: persona.staffVenueId, date, minutes, revision, huella })
  }

  return (
    <DialogContent className="max-w-xl">
      <DialogHeader>
        <DialogTitle>{t('payroll.overtime.approve.title', { name: persona.name })}</DialogTitle>
        <DialogDescription>{t('payroll.overtime.approve.help')}</DialogDescription>
      </DialogHeader>

      {data === undefined && !falloDeCarga(reporte) && <p className="text-sm text-muted-foreground">{t('loading')}</p>}

      {data === undefined && falloDeCarga(reporte) && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-destructive">{t('loadError.title')}</p>
          <BotonReintentar query={reporte} />
        </div>
      )}

      {data !== undefined && <AvisoDeCarga query={reporte} hayDatos />}

      {data !== undefined && dias.length === 0 && <p className="text-sm text-muted-foreground">{t('payroll.overtime.approve.empty')}</p>}

      {dias.length > 0 && (
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {dias.map(dia => {
            const autorizados = dia.overtimeApprovedMinutes
            const sinRevisar = autorizados === null
            return (
              <div key={dia.date} className="rounded-md border border-input p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">{formatCalendarDate(dia.date)}</div>
                    <div className="text-xs text-muted-foreground">
                      {t('payroll.overtime.approve.measured', { amount: hm(dia.overtimeMinutes) })}
                      {/* 🔴 «autorizadas 0m» se lee raro para un día NEGADO — se vio mirando la
                            pantalla, no en una prueba. Un cero tiene su propia frase. */}
                      {!sinRevisar &&
                        ` · ${
                          autorizados === 0
                            ? t('payroll.overtime.approve.denied')
                            : t('payroll.overtime.approve.current', { amount: hm(autorizados) })
                        }`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={dia.overtimeMinutes}
                      className="h-8 w-24"
                      aria-label={t('payroll.overtime.approve.minutesLabel')}
                      // Mientras guarda no se teclea otra cosa: no iba en el envío.
                      disabled={ocupado}
                      value={visto(dia).valor}
                      onChange={e => tocar(dia, { valor: e.target.value })}
                    />
                    {/* 🔴 La unidad, visible. Sin esto el renglón dice «El reloj marcó 3h» a la
                          izquierda y «180» a la derecha: dos unidades distintas en la misma línea,
                          y el gerente tiene que adivinar cuál es cuál. Se vio MIRANDO la pantalla. */}
                    <span className="text-xs text-muted-foreground">{t('payroll.overtime.approve.minutesUnit')}</span>
                    <Button size="sm" className="cursor-pointer" disabled={ocupado} onClick={() => guardar(dia)}>
                      {enCamino.some(e => e.staffVenueId === persona.staffVenueId && e.date === dia.date)
                        ? t('common:saving')
                        : sinRevisar
                          ? t('payroll.overtime.approve.action')
                          : t('payroll.overtime.approve.change')}
                    </Button>
                  </div>
                </div>
                {errorDe[dia.date] && <p className="mt-1.5 text-xs text-destructive">{errorDe[dia.date]}</p>}
              </div>
            )
          })}
        </div>
      )}

      {autorizar.isError && (
        <p role="alert" className="text-sm text-destructive">
          {/* 🔴 Un 409 no es "falló, reintenta": es "alguien más lo cambió y tu pantalla está
                vieja". Decir lo genérico invitaría a apretar otra vez y volver a perder. Y sin
                respuesta no se sabe si quedó: se dice, y repetirlo es seguro. */}
          {cambio
            ? t('payroll.overtime.approve.conflict')
            : !status || status >= 500
              ? t('payroll.overtime.approve.unconfirmed')
              : (error.response.data?.message ?? t('payroll.overtime.approve.failed'))}
        </p>
      )}
    </DialogContent>
  )
}
