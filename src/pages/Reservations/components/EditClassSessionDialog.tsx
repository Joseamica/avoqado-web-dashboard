import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DateTime } from 'luxon'
import { AlertTriangle, Download, Loader2, Trash2, Users, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { TimePicker } from '@/components/ui/time-picker'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useVenueDateTime } from '@/utils/datetime'
import { teamService } from '@/services/team.service'
import classSessionService, { type ClassSessionPerson } from '@/services/classSession.service'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import type { DepositAnswer } from '@/types/reservation'
import { Currency } from '@/utils/currency'
import { LugarEnElMapa } from './LugarEnElMapa'
import { descargarLista, nombreDe, textoDeAccess } from './conQueEntro'
import { PagoDeClaseCard } from './PagoDeClaseCard'
import { QuitarDeLaClase, type PorQuitar } from './QuitarDeLaClase'
import { ReservationStatusBadge } from './ReservationStatusBadge'
import { SessionPassCapField } from './SessionPassCapField'
import { UndoNoShowButton } from './UndoNoShow'

const editSchema = z
  .object({
    date: z.string().min(1, 'La fecha es requerida'),
    startTime: z.string().min(1, 'La hora de inicio es requerida'),
    endTime: z.string().min(1, 'La hora de finalización es requerida'),
    capacity: z.coerce.number().int().min(1, 'El cupo mínimo es 1'),
    assignedStaffId: z.string().optional(),
    internalNotes: z.string().max(2000).optional(),
  })
  .refine(
    data => {
      if (!data.startTime || !data.endTime) return true
      return data.startTime < data.endTime
    },
    { message: 'La hora de finalización debe ser posterior a la de inicio', path: ['endTime'] },
  )

type EditFormData = z.infer<typeof editSchema>

interface EditClassSessionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sessionId: string | null
}

export function EditClassSessionDialog({ open, onOpenChange, sessionId }: EditClassSessionDialogProps) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { venueId, fullBasePath } = useCurrentVenue()
  const { venueTimezone, formatDate, formatTime } = useVenueDateTime()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { can } = useAccess()

  const {
    control,
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    getValues,
    formState: { errors, isDirty, dirtyFields },
  } = useForm<EditFormData>({
    resolver: zodResolver(editSchema),
  })

  // Fetch session data
  const { data: session, isLoading, refetch } = useQuery({
    queryKey: ['class-session', venueId, sessionId],
    queryFn: () => classSessionService.getClassSession(venueId!, sessionId!),
    enabled: open && !!venueId && !!sessionId,
  })

  // Fetch staff
  const { data: staffData } = useQuery({
    queryKey: ['team', venueId, 'active'],
    queryFn: () => teamService.getTeamMembers(venueId!, 1, 100),
    enabled: open && !!venueId,
    staleTime: 60_000,
  })

  // La coach actual SIEMPRE es una opción, aunque la lista del equipo no haya llegado todavía o no la traiga (inactiva, fuera
  // de los primeros 100). Si no, el Select de Radix recibe un valor sin opción, su <select> nativo lo «corrige» a '' y la
  // clase se guardaba SIN coach (QA N1: abrir la clase con ?clase= dejaba la clase en caché antes que el equipo).
  const opcionesStaff = useMemo(() => {
    const lista = (staffData?.data ?? []).map(s => ({ staffId: s.staffId, nombre: `${s.firstName} ${s.lastName}` }))
    const actual = session?.assignedStaff
    if (actual && !lista.some(s => s.staffId === actual.id)) lista.unshift({ staffId: actual.id, nombre: `${actual.firstName} ${actual.lastName}` })
    return lista
  }, [staffData, session])

  // El formulario se llena al ABRIR (o con otra clase), con la hora de fin REAL de la clase. Un refetch con el diálogo
  // abierto (volver a la pestaña) sólo lo actualiza si no hay cambios sin guardar: nunca pisa lo que se está escribiendo.
  const iniciadoPara = useRef<string | null>(null)
  const haySinGuardar = useRef(false)
  haySinGuardar.current = isDirty
  useEffect(() => {
    if (!open) {
      iniciadoPara.current = null
      return
    }
    if (!session || !sessionId) return
    if (iniciadoPara.current === sessionId && haySinGuardar.current) return
    iniciadoPara.current = sessionId
    const start = DateTime.fromISO(session.startsAt, { zone: 'utc' }).setZone(venueTimezone)
    const end = DateTime.fromISO(session.endsAt, { zone: 'utc' }).setZone(venueTimezone)
    reset({
      date: start.toFormat('yyyy-MM-dd'),
      startTime: start.toFormat('HH:mm'),
      endTime: end.toFormat('HH:mm'),
      capacity: session.capacity,
      assignedStaffId: session.assignedStaffId || '',
      internalNotes: session.internalNotes || '',
    })
  }, [open, session, sessionId, reset, venueTimezone])

  // Update mutation
  const updateMutation = useMutation({
    mutationFn: ({ data, cambios }: { data: EditFormData; cambios: { staff: boolean; horario: boolean; cupo: boolean; nota: boolean } }) => {
      const tz = venueTimezone
      const startsAtDt = DateTime.fromISO(`${data.date}T${data.startTime}:00`, { zone: tz })
      const endsAtDt = DateTime.fromISO(`${data.date}T${data.endTime}:00`, { zone: tz })

      if (cambios.horario && (!startsAtDt.isValid || !endsAtDt.isValid)) {
        throw new Error('Fecha/hora inválida')
      }

      // Sólo viaja lo que la persona cambió (el server deja como está lo que no viene): guardar una nota no puede mover
      // la hora de la clase, cambiar el cupo ni quitarle la coach.
      return classSessionService.updateClassSession(venueId!, sessionId!, {
        ...(cambios.horario ? { startsAt: startsAtDt.toUTC().toISO()!, endsAt: endsAtDt.toUTC().toISO()! } : {}),
        ...(cambios.cupo ? { capacity: data.capacity } : {}),
        // Sólo si la persona lo cambió: ningún «Guardar» puede quitarle la coach a la clase por una carrera de carga (el
        // server deja la coach como está cuando el campo no viene).
        ...(cambios.staff ? { assignedStaffId: data.assignedStaffId || null } : {}),
        // La nota también: si un refetch se saltó el reset por otro campo sucio, mandarla pisaría la de otra persona.
        ...(cambios.nota ? { internalNotes: data.internalNotes || null } : {}),
      })
    },
    onSuccess: () => {
      toast({ title: t('classSession.editSuccess', { defaultValue: 'Clase actualizada exitosamente' }) })
      queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
      queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
      queryClient.invalidateQueries({ queryKey: ['class-session', venueId, sessionId] })
      // Cambiar coach, hora o cupo cambia el pago de la clase.
      queryClient.invalidateQueries({ queryKey: ['staff-pay', venueId] })
      onOpenChange(false)
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message ?? t('toasts.error')
      toast({ title: msg, variant: 'destructive' })
    },
  })

  // QA r9 (red lenta): la confirmación de «Cancelar clase» se queda abierta en gris hasta que el SERVIDOR contesta. El candado
  // síncrono evita el segundo envío de un doble clic (`isPending` llega un render tarde).
  const [confirmarCancelar, setConfirmarCancelar] = useState(false)
  const cancelando = useRef(false)
  // hz:ea4f509b:D2 (Codex r12 #6, r13): la clase cuya cancelación quedó sin respuesta. Su editor se vuelve a leer y lo dice.
  const [dudaEn, setDudaEn] = useState<string | null>(null)
  // Codex r11 #3: la confirmación es del editor abierto. Al cerrarlo (o pasar a otra clase) se cierra; reabrirlo no la trae.
  // hz:6dab954e:D2: a quién se va a quitar. La ✕ ya no quita al toque: a la alumna le llega aviso y no se puede deshacer.
  const [porQuitar, setPorQuitar] = useState<PorQuitar | null>(null)
  // Abrir/cerrar va aparte de los datos: al cerrar, la ventana se desvanece todavía con el nombre, no con el hueco.
  const [preguntandoQuitar, setPreguntandoQuitar] = useState(false)
  const quitando = useRef(false)
  useEffect(() => {
    setConfirmarCancelar(false)
    setDudaEn(null)
    setPreguntandoQuitar(false)
  }, [open, sessionId])

  const cuanto = (r: { count: number; total: string }) => ({ count: r.count, amount: Currency(Number(r.total)) })

  // Cancel mutation
  const cancelMutation = useMutation({
    // La clase se fija al tocar «Sí, cancelar». Un solo envío, con plazo; repetirla sobre una ya cancelada contesta la clase.
    mutationFn: (id: string) => classSessionService.cancelClassSession(venueId!, id),
    // Codex r13 #1: sin red no se queda en pausa antes de mandar (el plazo nunca arrancaría): manda, falla y se dice.
    networkMode: 'always',
    // hz:0e9fdf20:D4: cuántas devoluciones anunciaba la ventana al tocar; releída ya cancelada, la clase no dice ninguna.
    onMutate: () => session?.cancelRefunds?.count,
    onSuccess: ({ depositRefunds }, _id, anunciadas) => {
      // Pedidas, no hechas: el banco todavía puede rechazar alguna.
      const description = depositRefunds?.count
        ? t('classSession.cancelRefunding', cuanto(depositRefunds))
        : depositRefunds && anunciadas
          ? t('classSession.cancelRefundedNone')
          : undefined
      toast({ title: t('classSession.cancelSuccess', { defaultValue: 'Clase cancelada' }), ...(description && { description }) })
      queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
      queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
      queryClient.invalidateQueries({ queryKey: ['staff-pay', venueId] })
      setConfirmarCancelar(false)
      onOpenChange(false)
    },
    onError: (err: any, id) => {
      // Sin respuesta, plazo vencido, 5xx o 429: no se sabe si se canceló. La confirmación se cierra y la clase se vuelve a leer DESDE
      // CERO (mientras llega, el «Cargando…» de siempre, nunca la clase de antes con sus botones); el aviso no afirma nada. Si RECEPCIÓN
      // la repite y ya estaba cancelada, el SERVIDOR contesta la clase cancelada.
      if (esRespuestaDudosa(err)) {
        setConfirmarCancelar(false)
        setDudaEn(id)
        queryClient.resetQueries({ queryKey: ['class-session', venueId, id] })
        queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
        queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
        queryClient.invalidateQueries({ queryKey: ['staff-pay', venueId] })
        return
      }
      const msg = err?.response?.data?.message ?? t('toasts.error')
      toast({ title: msg, variant: 'destructive' })
    },
    // Codex r10 #2: el candado se suelta al contestar ESTA mutación (tras un fallo, el segundo toque sí manda).
    onSettled: () => {
      cancelando.current = false
    },
  })

  const preguntarCancelar = (abrir: boolean) => {
    if (cancelMutation.isPending) return
    setConfirmarCancelar(abrir)
    // hz:0e9fdf20:D4: alguien pudo pagar o faltar mientras el editor estaba abierto. Un SERVIDOR anterior no dice nada de ese dinero.
    if (abrir && session?.cancelRefunds) refetch()
  }

  // Remove attendee mutation
  const removeAttendeeMutation = useMutation({
    mutationFn: ({ id, deposit }: { id: string; deposit?: DepositAnswer }) =>
      deposit
        ? classSessionService.removeAttendee(venueId!, sessionId!, id, deposit)
        : classSessionService.removeAttendee(venueId!, sessionId!, id),
    networkMode: 'always', // sin red falla y lo dice, en vez de quedarse en «Quitando…»
    onSettled: () => {
      quitando.current = false
      setPreguntandoQuitar(false)
    },
    onSuccess: () => {
      toast({ title: t('classSession.attendeeRemoved', { defaultValue: 'Asistente eliminado' }) })
      queryClient.invalidateQueries({ queryKey: ['class-session', venueId, sessionId] })
      queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
      // Una reserva menos cambia el conteo de lugares que se pagan.
      queryClient.invalidateQueries({ queryKey: ['staff-pay', venueId] })
    },
    onError: (err: any) => {
      const msg = esRespuestaDudosa(err) ? t('classSession.removeUnknownOutcome') : (err?.response?.data?.message ?? t('toasts.error'))
      toast({ title: msg, variant: 'destructive' })
      // hz:ea4f509b:D2 (Codex r5 #2): si no se pudo, la lista pudo ser vieja (p. ej. a esa persona la cambiaron de clase y el
      // SERVIDOR contesta «La reserva cambió: ahora es…»): se recarga sola en vez de quedarse igual.
      queryClient.invalidateQueries({ queryKey: ['class-session', venueId, sessionId] })
      queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
    },
  })

  const onSubmit = handleSubmit(data =>
    updateMutation.mutate({
      data,
      cambios: {
        staff: !!dirtyFields.assignedStaffId,
        horario: !!(dirtyFields.date || dirtyFields.startTime || dirtyFields.endTime),
        cupo: !!dirtyFields.capacity,
        nota: !!dirtyFields.internalNotes,
      },
    }),
  )
  const isPending = updateMutation.isPending
  const isCancelled = session?.status === 'CANCELLED'
  const isCompleted = session?.status === 'COMPLETED'
  // hz:0e9fdf20:D10: editar la clase, y cancelarla o quitar a alguien, piden permisos distintos en el SERVIDOR.
  const terminada = isCancelled || isCompleted
  const isReadOnly = terminada || !can('reservations:update')
  const puedeCancelar = !terminada && can('reservations:cancel')

  // La hora de fin se recalcula con la duración del producto SÓLO cuando la persona cambia la hora de inicio. Antes se
  // recalculaba en cada carga y, como el guardado siempre mandaba el horario, cualquier «Guardar» acortaba o alargaba en
  // silencio una clase cuya duración ya no era la del producto.
  const productDuration = (session?.product as any)?.duration ?? null
  const editStartTime = watch('startTime')
  const editEndTime = watch('endTime')
  const minutos = (hhmm?: string) => {
    const [h, m] = (hhmm ?? '').split(':').map(Number)
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null
  }
  const cambiarInicio = (time: string) => {
    // El TimePicker avisa aunque se elija la MISMA hora: entonces no hay nada que recalcular ni que mandar.
    if (time === getValues('startTime')) return
    setValue('startTime', time, { shouldDirty: true, shouldValidate: true })
    const inicio = minutos(time)
    if (!productDuration || inicio === null) return
    const fin = inicio + productDuration
    const endTimeStr = `${String(Math.floor(fin / 60) % 24).padStart(2, '0')}:${String(fin % 60).padStart(2, '0')}`
    setValue('endTime', endTimeStr, { shouldDirty: true, shouldValidate: true })
  }
  // La duración que se enseña es la de ESTA clase (inicio → fin), no la del producto.
  const duracionClase = minutos(editEndTime) !== null && minutos(editStartTime) !== null ? minutos(editEndTime)! - minutos(editStartTime)! : productDuration

  // Attendees are stored as reservations on the session. Las «Completada» llegan aparte (no cuentan en el cupo) y también son de la clase.
  const attendees = useMemo(
    () => [...((session?.reservations ?? []) as unknown as ClassSessionPerson[]), ...(session?.completed ?? [])],
    [session],
  )
  const completedHidden = Math.max(0, (session?.completedTotal ?? 0) - (session?.completed?.length ?? 0))
  // D4: las faltas van aparte (no cuentan en el cupo) y se pueden corregir con «Sí llegó» aunque la clase ya haya terminado.
  const noShows = session?.noShows ?? []
  const noShowsHidden = Math.max(0, (session?.noShowsTotal ?? 0) - noShows.length) // la lista llega recortada: «y N más»

  const [descargando, setDescargando] = useState(false)
  const descargar = async () => {
    if (!session) return
    setDescargando(true)
    try {
      await descargarLista(t, session, [...attendees, ...noShows], noShowsHidden + completedHidden, { formatDate, formatTime })
    } catch {
      toast({ title: t('classSession.downloadError'), variant: 'destructive' })
    } finally {
      setDescargando(false)
    }
  }
  /** En otra pestaña: aquí puede haber cambios de la clase sin guardar. */
  const ligaASuReserva = (id: string, nombre: string) => (
    <Link
      to={`${fullBasePath}/reservations/${id}`}
      target="_blank"
      rel="noopener"
      className="block truncate font-medium underline-offset-4 hover:underline"
      data-tour="class-attendee-open"
    >
      {nombre}
    </Link>
  )
  /** Con qué entró (hz:99e19f75:D14): nada si el servidor es anterior y no lo manda. */
  const conQueEntro = (p: ClassSessionPerson) =>
    p.access && (
      <span className={`block text-xs ${p.access.kind === 'NONE' ? 'text-yellow-700 dark:text-yellow-300' : 'text-foreground'}`}>
        {textoDeAccess(t, p.access, p.partySize)}
      </span>
    )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-lg">
        <NoCerrarMientras guarda={isPending} />
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            {isLoading ? (
              tCommon('loading')
            ) : (
              <>
                {session?.product.name}
                {isCancelled && (
                  <Badge variant="destructive" className="ml-2">
                    {t('classSession.statusCancelled', { defaultValue: 'Cancelada' })}
                  </Badge>
                )}
                {isCompleted && (
                  <Badge variant="secondary" className="ml-2">
                    {t('classSession.statusCompleted', { defaultValue: 'Completada' })}
                  </Badge>
                )}
              </>
            )}
          </DialogTitle>
          {/* Para lectores de pantalla; sin ella Radix avisa (el DialogContent del repo no reenvía aria-describedby). */}
          <DialogDescription className="sr-only">{t('classSession.editDescription')}</DialogDescription>
        </DialogHeader>
        {dudaEn !== null && dudaEn === sessionId && (
          <div role="status" className="flex items-start gap-2 rounded-lg border border-input bg-muted p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {t('classSession.cancelUnknownOutcome', { defaultValue: 'No supimos si la clase se canceló; puede tardar unos segundos en verse. Revisa la clase antes de repetirlo.' })}
            </span>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : session ? (
          <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col gap-4">
            {/* Cuerpo desplazable: con la tarjeta de pago y la lista de asistentes el diálogo crecía más que la pantalla y
                «Guardar» quedaba fuera de alcance (QA bloque B, defecto 1). Encabezado y pie quedan fijos. */}
            <div className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-1" data-testid="class-session-body">
              {/* Enrollment summary */}
              <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
                <Users className="h-5 w-5 text-muted-foreground" />
                {/* D108: «0/10 plazas disponibles» se leía como clase llena; son inscritos de su cupo. */}
                <div>
                  <span className="font-medium">
                    {/* Con las «Completada»: al terminar la clase, la lista no puede decir 12 personas y arriba «0/40». */}
                    {session.enrolled + (session.completed ?? []).reduce((n, p) => n + p.partySize, 0)}/{session.capacity}
                  </span>
                  <span className="text-muted-foreground text-sm ml-1.5">
                    {t('classSession.enrolledLabel', { defaultValue: 'inscritos' })}
                  </span>
                </div>
                {session.enrolled >= session.capacity && (
                  <Badge variant="outline" className="ml-auto border-violet-500/40 text-violet-700 dark:text-violet-300">
                    {t('classSession.full')}
                  </Badge>
                )}
              </div>

              {/* Date */}
              <div className="space-y-1.5">
                <Label htmlFor="edit-date">{t('form.fields.date')}</Label>
                <Input
                  id="edit-date"
                  type="date"
                  {...register('date')}
                  disabled={isReadOnly}
                  className={errors.date ? 'border-destructive' : ''}
                />
                {errors.date && <p className="text-xs text-destructive">{errors.date.message}</p>}
              </div>

              {/* Start / End time row */}
              <div className={productDuration ? '' : 'grid grid-cols-2 gap-3'}>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-startTime">{t('form.fields.startTime')}</Label>
                  <Controller
                    control={control}
                    name="startTime"
                    render={({ field }) => (
                      <TimePicker
                        id="edit-startTime"
                        value={field.value || undefined}
                        onChange={cambiarInicio}
                        placeholder="--:--"
                        label=""
                        allowManualInput
                        disabled={isReadOnly}
                        error={!!errors.startTime}
                      />
                    )}
                  />
                  {errors.startTime && <p className="text-xs text-destructive">{errors.startTime.message}</p>}
                  {productDuration && editStartTime && (
                    <p className="text-[11px] text-muted-foreground">
                      {t('classSession.autoEndTime', {
                        defaultValue: 'Duración: {{duration}} min — Termina a las {{endTime}}',
                        duration: duracionClase,
                        endTime: editEndTime,
                      })}
                    </p>
                  )}
                </div>
                {!productDuration && (
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-endTime">{t('form.fields.endTime')}</Label>
                    <Controller
                      control={control}
                      name="endTime"
                      render={({ field }) => (
                        <TimePicker
                          id="edit-endTime"
                          value={field.value || undefined}
                          onChange={time => field.onChange(time)}
                          placeholder="--:--"
                          label=""
                          allowManualInput
                          disabled={isReadOnly}
                          error={!!errors.endTime}
                        />
                      )}
                    />
                    {errors.endTime && <p className="text-xs text-destructive">{errors.endTime.message}</p>}
                  </div>
                )}
              </div>

              {/* Capacity + Staff row */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-capacity">{t('classSession.fields.capacity', { defaultValue: 'Plazas disponibles' })}</Label>
                  <Input
                    id="edit-capacity"
                    type="number"
                    min={Math.max(1, session.enrolled)}
                    {...register('capacity')}
                    disabled={isReadOnly}
                    className={errors.capacity ? 'border-destructive' : ''}
                  />
                  {errors.capacity && <p className="text-xs text-destructive">{errors.capacity.message}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-staff">{t('form.fields.staff')}</Label>
                  <Select
                    value={watch('assignedStaffId') || 'none'}
                    // '' nunca lo elige una persona (Radix no admite ítems con valor vacío): es el <select> nativo de Radix
                    // «corrigiendo» un valor que todavía no tiene opción. Se ignora.
                    onValueChange={v => v !== '' && setValue('assignedStaffId', v === 'none' ? '' : v, { shouldDirty: true })}
                    disabled={isReadOnly}
                  >
                    <SelectTrigger id="edit-staff">
                      <SelectValue placeholder={t('noStaff')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('noStaff')}</SelectItem>
                      {opcionesStaff.map(s => (
                        <SelectItem key={s.staffId} value={s.staffId}>
                          {s.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Lugares para pases de ESTA sesión — sólo si la clase se ofrece a pases (passes ≠ null). Terminada: sólo se ven. */}
              {session.passes &&
                sessionId &&
                venueId &&
                (terminada ? (
                  <p className="text-sm text-muted-foreground">
                    {t('classSession.passes', { taken: session.passes.taken, cap: session.passes.cap })}
                  </p>
                ) : (
                  <SessionPassCapField key={sessionId} venueId={venueId} sessionId={sessionId} passes={session.passes} />
                ))}

              {/* Pago a la coach: sólo con el módulo prendido y staffpay:read. La tarjeta decide y pone su propio
                  separador, para no dejar una línea suelta cuando no se pinta. */}
              {sessionId && <PagoDeClaseCard sessionId={sessionId} conSeparador />}

              {/* Internal notes */}
              <div className="space-y-1.5">
                <Label htmlFor="edit-notes">
                  {t('form.fields.internalNotes')}
                  <span className="text-muted-foreground text-xs ml-1">({tCommon('optional', { defaultValue: 'opcional' })})</span>
                </Label>
                <Textarea
                  id="edit-notes"
                  rows={2}
                  placeholder={t('form.placeholders.internalNotes')}
                  {...register('internalNotes')}
                  disabled={isReadOnly}
                />
              </div>

              {/* Attendees section */}
              {attendees.length + noShows.length > 0 && (
                <>
                  <Separator />
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 pt-2">
                      <Label className="text-sm font-medium">
                        {t('classSession.attendees', { defaultValue: 'Asistentes' })} ({attendees.length + completedHidden})
                      </Label>
                      <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={descargar} disabled={descargando}>
                        {descargando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                        {t('classSession.downloadList')}
                      </Button>
                    </div>
                    <div className="max-h-72 space-y-1.5 overflow-y-auto">
                      {attendees.map(a => {
                        const nombre = nombreDe(t, a)
                        return (
                          <div key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-muted/50 text-sm">
                            <div className="min-w-0">
                              {ligaASuReserva(a.id, nombre)}
                              {a.status !== 'COMPLETED' && (
                                <LugarEnElMapa
                                  venueId={venueId!}
                                  classSessionId={sessionId!}
                                  reserva={a}
                                  nombre={nombre}
                                  layout={session.product.layoutConfig}
                                  puedeCambiar={!isReadOnly}
                                />
                              )}
                              {conQueEntro(a)}
                              {(a.guestPhone || a.customer?.phone) && (
                                <span className="text-xs text-muted-foreground">{a.guestPhone || a.customer?.phone}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {a.partySize > 1 && (
                                <Badge variant="outline" className="text-xs">
                                  {a.partySize}
                                </Badge>
                              )}
                              <div className="flex flex-col items-end gap-0.5">
                                {a.status && <ReservationStatusBadge status={a.status} className="pointer-events-none" />}
                                {a.arrivedAt && <span className="text-xs text-muted-foreground">{formatTime(a.arrivedAt)}</span>}
                              </div>
                              {puedeCancelar && a.status !== 'COMPLETED' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6"
                                  onClick={() => {
                                    setPorQuitar({
                                      id: a.id,
                                      name: nombre,
                                      conPase: !!a.aggregatorBooking,
                                      pagaron: session.cancelRefunds?.count,
                                    })
                                    setPreguntandoQuitar(true)
                                  }}
                                  disabled={removeAttendeeMutation.isPending || isPending}
                                  aria-label={t('classSession.removeAttendee', { defaultValue: 'Quitar de la clase' })}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                    {attendees.some(a => a.access?.kind === 'NONE') && (
                      <p className="text-xs text-muted-foreground">{t('classSession.accessNoneHint')}</p>
                    )}
                  </div>
                </>
              )}

              {/* No Show: debajo de los asistentes, con «Sí llegó» (se oculta solo sin reservations:update). Una falta de un pase
                  se etiqueta y no lleva el botón: se corrige desde la app del proveedor. */}
              {noShows.length > 0 && (
                <>
                  <Separator />
                  <div className="space-y-2">
                    <Label className="text-sm font-medium">
                      {t('undoNoShow.rosterTitle')} ({noShows.length + noShowsHidden})
                    </Label>
                    <div className="space-y-1.5">
                      {noShows.map(n => {
                        const nombre = nombreDe(t, n)
                        return (
                          <div key={n.id} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm">
                            <div className="min-w-0">
                              {ligaASuReserva(n.id, nombre)}
                              {n.access?.kind !== 'NONE' && conQueEntro(n)}
                              {(n.guestPhone || n.customer?.phone) && (
                                <span className="text-xs text-muted-foreground">{n.guestPhone || n.customer?.phone}</span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <Badge variant="outline" className="text-xs">
                                {t('status.NO_SHOW')}
                              </Badge>
                              {n.aggregatorBooking ? (
                                <Badge variant="secondary" className="text-xs" title={t('undoNoShow.passBooking')}>
                                  {t('undoNoShow.pass')}
                                </Badge>
                              ) : (
                                <UndoNoShowButton
                                  venueId={venueId!}
                                  reservationId={n.id}
                                  guestName={nombre}
                                  serviceName={session.product.name}
                                  startsAt={session.startsAt}
                                  classSessionId={sessionId}
                                  size="sm"
                                  variant="outline"
                                />
                              )}
                            </div>
                          </div>
                        )
                      })}
                      {noShowsHidden > 0 && <p className="px-3 text-xs text-muted-foreground">{t('undoNoShow.rosterMore', { count: noShowsHidden })}</p>}
                    </div>
                  </div>
                </>
              )}
            </div>
            <AlertDialog open={preguntandoQuitar} onOpenChange={abierta => !removeAttendeeMutation.isPending && setPreguntandoQuitar(abierta)}>
              <AlertDialogContent>
                {porQuitar && (
                  <QuitarDeLaClase
                    key={porQuitar.id}
                    venueId={venueId!}
                    persona={porQuitar}
                    quitando={removeAttendeeMutation.isPending}
                    onQuitar={deposit => {
                      if (quitando.current) return
                      quitando.current = true
                      removeAttendeeMutation.mutate({ id: porQuitar.id, deposit })
                    }}
                  />
                )}
              </AlertDialogContent>
            </AlertDialog>

            <DialogFooter className="pt-2 flex-col sm:flex-row gap-2">
              {/* Cancel session button (destructive, with confirmation) */}
              {puedeCancelar && (
                <AlertDialog open={confirmarCancelar} onOpenChange={preguntarCancelar}>
                  <AlertDialogTrigger asChild>
                    {/* Codex r11 #3: en gris mientras «Guardar» espera, para no cruzar una edición con una cancelación. */}
                    <Button type="button" variant="destructive" size="sm" className="mr-auto gap-1.5" disabled={isPending}>
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('classSession.cancelSession', { defaultValue: 'Cancelar clase' })}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle className="flex items-center gap-2">
                        <AlertTriangle className="h-5 w-5 text-destructive" />
                        {t('classSession.cancelConfirmTitle', { defaultValue: '¿Cancelar esta clase?' })}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {/* hz:cc60a312:D3: dice los mismos estados que cancela el SERVIDOR (PENDING y CONFIRMED en
                            cancelClassSession); CHECKED_IN y NO_SHOW se quedan, sin devolución. Va como regla y no con números: el
                            conteo del panel puede estar viejo o contar como personas los lugares de un grupo (Codex r1-r3). */}
                        {t('classSession.cancelConfirmRule', {
                          defaultValue:
                            'Se cancelan las reservas «Confirmada» y «Pendiente». Las de «Llegó» y «No se presentó» se quedan como están: esta cancelación no les devuelve la clase de su paquete.',
                        })}{' '}
                        {t('classSession.cancelConfirmEmpty', { defaultValue: 'Esta acción no se puede deshacer.' })}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {!!session.cancelRefunds?.count && (
                      <div className="space-y-2 text-sm">
                        <p>{t('classSession.cancelRefunds', cuanto(session.cancelRefunds))}</p>
                        {session.cancelRefunds.noShowCount > 0 && <p>{t('classSession.cancelRefundsNoShow')}</p>}
                      </div>
                    )}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={cancelMutation.isPending}>{tCommon('cancel')}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={e => {
                          e.preventDefault()
                          if (cancelando.current) return
                          cancelando.current = true
                          cancelMutation.mutate(sessionId!)
                        }}
                        disabled={cancelMutation.isPending}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        {cancelMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                        {cancelMutation.isPending
                          ? t('classSession.cancelling', { defaultValue: 'Cancelando…' })
                          : t('classSession.confirmCancel', { defaultValue: 'Sí, cancelar' })}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}

              <div className="flex gap-2 ml-auto">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
                  {/* D108: «Cancelar» junto a «Cancelar clase» se confundía; este sólo cierra la ventana. */}
                  {tCommon('close', { defaultValue: 'Cerrar' })}
                </Button>
                {!isReadOnly && (
                  <Button type="submit" disabled={isPending || !isDirty}>
                    {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    {t('actions.save')}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        ) : open && sessionId ? (
          // Codex r13 #2 y r14 #1: sin clase y sin estar cargando (la lectura falló, o quedó en pausa sin red tras una duda): se dice y
          // se puede volver a leer, nunca una ventana vacía. La pausa se reanuda sola al volver la red.
          <div className="flex flex-col items-center gap-3 py-8 text-sm text-muted-foreground">
            <span>{t('classSession.loadError', { defaultValue: 'No pudimos cargar la clase.' })}</span>
            <Button type="button" variant="outline" onClick={() => refetch()}>
              {tCommon('retry')}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
