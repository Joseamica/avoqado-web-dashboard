import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CalendarDays,
  Check,
  Clock,
  LogIn,
  MapPin,
  Phone,
  Mail,
  User,
  Users,
  X,
  AlertTriangle,
  CalendarClock,
  Loader2,
  Undo2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { detalleNoCargo } from '@/lib/falloDeCarga'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { nombreCompleto } from '@/lib/nombreCompleto'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import { ToastAction } from '@/components/ui/toast'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { useBreadcrumb } from '@/context/BreadcrumbContext'
import { useAccess } from '@/hooks/use-access'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'
import reservationService from '@/services/reservation.service'
import type { DepositAnswer, RescheduleNotificationChannel, Reservation } from '@/types/reservation'
import { avisoSinGuardar, loQueDiceSuBanco } from './avisoDeDevolucion'
import { comoQuedo, depositoAlCancelar, depositoAlNoVenir, palabraDelDeposito, useDestino, yaContestada } from './destinoDelDeposito'
import { useMesaDelGiro } from './mesa-del-giro'
import {
  avisosPosibles,
  claveDeDuda,
  dudaYaResuelta,
  horaDelNegocio,
  horaDelNegocioAUtc,
  horaQueNoExiste,
  minutosEntre,
  ponerHorarioDeHoy,
} from './reagendar'

import { AnticipoCard } from './components/AnticipoCard'
import { CambiarDeClase } from './components/CambiarDeClase'
import { LugarEnElMapa } from './components/LugarEnElMapa'
import { citaYaAtendida, PersonaDeLaCita, puedeAsignarPersona, usePuedeAsignarPersona } from './components/PersonaDeLaCita'
import { DepositoAlCancelar, DepositoAlNoVenir } from './components/DestinoDelDeposito'
import { DevolverDeposito } from './components/DevolverDeposito'
import { PreguntaDelAnticipo } from './components/PreguntaDelAnticipo'
import { ReservationStatusBadge } from './components/ReservationStatusBadge'
import { NoShowPendingBanner, UndoNoShowButton } from './components/UndoNoShow'
import { claveDeCambio, claveDelAnticipo } from './useAccionDelAnticipo'
import { motivoParaAviso } from '@/utils/apiError'

/**
 * hz:ea4f509b:D2 (Codex r12 #4): la ruta `:reservationId` reusa el componente al pasar de una ficha a otra. Con `key` cada reserva es
 * su propia ficha: sus ventanas y su aviso de «No supimos…» no los hereda ni los borra otra.
 */
export default function ReservationDetail() {
  const { reservationId } = useParams<{ reservationId: string }>()
  return <FichaDeReserva key={reservationId} />
}

function FichaDeReserva() {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { t: tGcal } = useTranslation('googleCalendar')
  const { venueId, fullBasePath } = useCurrentVenue()
  const mesa = useMesaDelGiro()
  const { reservationId } = useParams<{ reservationId: string }>()
  const { toast } = useToast()
  const { can } = useAccess()
  const puedeAsignar = usePuedeAsignarPersona(venueId)
  const queryClient = useQueryClient()
  const { formatDate, formatTime, venueTimezone } = useVenueDateTime()
  const { setCustomSegment, clearCustomSegment } = useBreadcrumb()

  // Dialog states
  const [showCancelDialog, setShowCancelDialog] = useState(false)
  const [showNoShowDialog, setShowNoShowDialog] = useState(false)
  // hz:nube0000:na59c6c6: la reserva tal como se veía al preguntar. Si mientras tanto llega otra vez, se deshace ÉSA llegada, no la nueva.
  const [deshacerLlegadaDe, setDeshacerLlegadaDe] = useState<Reservation | null>(null)
  const [showRescheduleDialog, setShowRescheduleDialog] = useState(false)
  // hz:ea4f509b:D2 (Codex r11 #1): la ventana «Cambiar de clase» es de UNA reserva (su folio); otra ficha no la hereda.
  const [cambiarClaseDe, setCambiarClaseDe] = useState<string | null>(null)
  // hz:ea4f509b:D2 (r13): un cambio o una cancelación de ESTA ficha quedó sin respuesta. La ficha se vuelve a leer sin lo de antes en
  // pantalla y lo dice («No supimos si el cambio quedó; puede tardar unos segundos en verse. Revisa la reserva antes de repetirlo.»); la pantalla no deduce nada ni lo reenvía.
  // Codex r13 #3: el aviso de duda de ESTA reserva vive en la caché por folio (lo escribe también la mutación aunque la ventana ya no
  // esté), así que la ficha que se abra después de salir y volver lo enseña igual. Nunca se pide al SERVIDOR.
  // hz:nube0000:na59c6c6: si lo que quedó en duda fue deshacer una llegada, guarda cuál (su `checkedInAt`).
  const { data: huboDuda = false } = useQuery<boolean | string>({
    queryKey: claveDeDuda(venueId, reservationId),
    queryFn: () => false,
    enabled: false,
    staleTime: Infinity,
  })
  const setHuboDuda = (valor: boolean) => queryClient.setQueryData(claveDeDuda(venueId, reservationId), valor)
  const [cancelReason, setCancelReason] = useState('')
  // hz:4088e050:D6: el horario que tenía al abrir la ventana. La ficha se relee sola por detrás: con el de ahora no se notaría el cambio.
  const [horarioAlReagendar, setHorarioAlReagendar] = useState<Pick<Reservation, 'startsAt' | 'endsAt'> | null>(null)
  const [abiertaA, setAbiertaA] = useState(0)
  const [rescheduleStart, setRescheduleStart] = useState('')
  const [rescheduleEnd, setRescheduleEnd] = useState('')
  const [rescheduleMinutes, setRescheduleMinutes] = useState(0)
  const [rescheduleChannel, setRescheduleChannel] = useState<RescheduleNotificationChannel>('none')
  const [rescheduleCustomMessage, setRescheduleCustomMessage] = useState('')

  // Fetch reservation
  const reservationQuery = useQuery({
    queryKey: ['reservation', venueId, reservationId],
    queryFn: () => reservationService.getReservation(venueId, reservationId!),
    enabled: !!reservationId,
    // hz:ea4f509b:D2 (Codex r8 A#7): «En proceso: se termina sola» la termina el SERVIDOR; mientras siga así, la ficha se relee sola.
    // Con un 403 (le quitaron el permiso) deja de consultar; el aviso de carga dice que no tiene permiso (Codex r9 #3).
    // hz:0e9fdf20:D1: igual con el anticipo pedido, mientras el cliente no lo paga.
    refetchInterval: ({ state: { data, error } }) => {
      const faltaPagarlo =
        data?.depositRequestedAt && data.depositStatus === 'PENDING' && (data.status === 'PENDING' || data.status === 'CONFIRMED')
      return !esSinPermiso(error) && (data?.refundStatus === 'PENDING' || faltaPagarlo) ? 30_000 : false
    },
  })
  const { data: reservation, isLoading } = reservationQuery
  const { destino, setDestino, horaVista, alAbrir } = useDestino(reservation?.startsAt)

  // Sin tocarla, es la hora que mandó el SERVIDOR: la noche que se atrasa el reloj la 1:30 pasa dos veces, y se queda en la suya.
  const enUtc = (local: string, guardada?: string) =>
    guardada && local === horaDelNegocio(guardada, venueTimezone) ? guardada : horaDelNegocioAUtc(local, venueTimezone)
  const nuevoInicio = enUtc(rescheduleStart, horarioAlReagendar?.startsAt)
  // Mientras no se escriba otro, el fin es el inicio más lo que dura: de la hora escrita, la noche que se atrasa el reloj salía otra duración.
  const finPorDuracion = nuevoInicio ? new Date(Date.parse(nuevoInicio) + rescheduleMinutes * 60_000).toISOString() : undefined
  const nuevoFin = enUtc(rescheduleEnd, finPorDuracion)
  const finAntesDelInicio = !!nuevoInicio && !!nuevoFin && minutosEntre(nuevoInicio, nuevoFin) <= 0
  const mismoHorario =
    nuevoInicio === horarioAlReagendar?.startsAt &&
    minutosEntre(nuevoInicio, nuevoFin) === minutosEntre(horarioAlReagendar?.startsAt ?? null, horarioAlReagendar?.endsAt ?? null)
  // hz:c4dc4b15:D1: ¿quien la atiende está libre a la hora nueva? Sólo avisa: decide el SERVIDOR al guardar.
  const cambioDeHora = !!nuevoInicio && nuevoInicio !== horarioAlReagendar?.startsAt
  const yaPaso = cambioDeHora && Date.parse(nuevoInicio) < Date.now()
  const diaNuevo = rescheduleStart.slice(0, 10)
  const horariosLibres = useQuery({
    // Cada vez que se abre la ventana se pregunta de nuevo: la lista de la vez pasada, aunque siga en camino, ya no contesta.
    queryKey: ['reservation-availability', venueId, diaNuevo, 'reagendar', reservationId, abiertaA, reservation?.assignedStaffId],
    queryFn: () => reservationService.getAvailability(venueId, { date: diaNuevo, reservationId }),
    enabled: showRescheduleDialog && cambioDeHora && !yaPaso && !!reservation?.assignedStaffId,
    retry: 1,
  })
  // La lista mide lo que la cita dura hoy: si se acorta, podría caber donde no viene. Mientras se pide, o si falló, no se sabe.
  const seAcorta = rescheduleMinutes < minutosEntre(horarioAlReagendar?.startsAt ?? null, horarioAlReagendar?.endsAt ?? null)
  const noViene =
    cambioDeHora &&
    !seAcorta &&
    horariosLibres.fetchStatus === 'idle' && // sin internet queda en pausa, con la lista anterior
    !horariosLibres.isError &&
    horariosLibres.data?.slots.every(slot => minutosEntre(slot.startsAt, nuevoInicio) !== 0)
  const avisoDeHora = yaPaso || noViene ? t(yaPaso ? 'form.timePast' : 'form.timeNotListed', { time: rescheduleStart.slice(11, 16) }) : ''
  // hz:4088e050:D3: al mover el inicio, el fin se mueve igual; cambiar el fin alarga o acorta la cita.
  const cambiarInicio = (local: string) => {
    setRescheduleStart(local)
    const inicio = enUtc(local, horarioAlReagendar?.startsAt)
    if (inicio) setRescheduleEnd(horaDelNegocio(inicio, venueTimezone, rescheduleMinutes))
  }
  const cambiarFin = (local: string) => {
    setRescheduleEnd(local)
    const minutos = minutosEntre(nuevoInicio, enUtc(local, finPorDuracion))
    if (minutos > 0) setRescheduleMinutes(minutos)
  }

  // Sin esto la miga de pan muestra el id crudo de la reserva
  // ("Reservaciones > Cmtcc2l1q0O09c9d2mc6uy4rt"): el fallback solo sabe humanizar el slug
  // de la URL. Mismo patron que Ordenes de compra, Pagos, Turnos, Equipo y Productos.
  useEffect(() => {
    if (reservation?.confirmationCode && reservationId) setCustomSegment(reservationId, reservation.confirmationCode)
    return () => {
      if (reservationId) clearCustomSegment(reservationId)
    }
  }, [reservation?.confirmationCode, reservationId, setCustomSegment, clearCustomSegment])

  const navigate = useNavigate()
  // hz:ea4f509b:D2 (dirección del founder, 7-dic): el panel actúa sobre la reserva que enseña. Si ya cambió de clase mientras
  // tanto (otra pestaña, la clienta desde su liga, el MCP), el SERVIDOR contesta 409 RESERVATION_CHANGED sin tocar nada: se avisa
  // con su texto («La reserva cambió: ahora es …»), se vuelve a leer y el panel se va a la reserva vigente.
  // Lo mismo si otra persona ya la confirmó, completó o canceló: el SERVIDOR dice en qué estado quedó (no es un error de quien toca).
  // hz:0e9fdf20:D1: y si no hubo respuesta, no se sabe si quedó: no es un error. Si falta contestar «¿Qué pasó en la caja?», al releer
  // aparece la pregunta.
  const alFallar = (error: any) => {
    if (esRespuestaDudosa(error)) return quedoEnDuda(reservationId!)
    const data = error?.response?.data
    const yaEsta = data?.code === 'RESERVATION_INVALID_TRANSITION' ? data.details?.status : undefined
    toast(
      yaEsta
        ? { title: t('toasts.alreadyChanged', { status: t(`status.${yaEsta}`) }) }
        : { title: tCommon('error'), description: data?.message || t('toasts.error'), variant: 'destructive' },
    )
    const yaNoEsLaQueVio = ['RESERVATION_CHANGED', 'APPOINTMENT_TIME_CHANGED', 'DEPOSIT_NEEDS_ANSWER', 'DEPOSIT_ALREADY_ANSWERED']
    if (!yaEsta && !yaNoEsLaQueVio.includes(data?.code)) return
    setShowCancelDialog(false)
    setShowNoShowDialog(false)
    queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservationId] })
    queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    const vigente = data?.details?.reservationId
    if (vigente && vigente !== reservationId) navigate(`${fullBasePath}/reservations/${vigente}`, { replace: true })
  }

  // hz:97e5caff:D1: «Falta cobrar $200.00 de su cuenta RES-…»; nada si no debe o si el SERVIDOR no lo dijo.
  const textoSinCobrar = (cuenta: Reservation['unpaidOrder']) =>
    cuenta ? t('detail.unpaidOrder', { amount: Currency(cuenta.amountDueCents, true), folio: cuenta.orderNumber }) : undefined

  // hz:0e9fdf20:D1: mientras se registra qué pasó con el anticipo, el encabezado espera: una llegada que entrara antes abriría una
  // cuenta por lo que ya le cobraron. Al revés también: lo del encabezado lleva `mutationKey` y el anticipo espera.
  const anticipoEnCamino = useIsMutating({ mutationKey: claveDelAnticipo(venueId, reservationId) }) > 0
  const mutationKey = claveDeCambio(venueId, reservationId)

  // Mutations
  const confirmMutation = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: () => reservationService.confirmReservation(venueId, reservationId!),
    onSuccess: () => {
      toast({ title: t('toasts.confirmSuccess') })
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservationId] })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    },
    onError: alFallar,
  })

  const checkInMutation = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: () => reservationService.checkIn(venueId, reservationId!),
    onSuccess: llegada => {
      toast(
        llegada?.orderError
          ? { title: t('toasts.checkInOrderNotOpened'), description: t('toasts.checkInOrderNotOpenedHint'), variant: 'destructive' }
          : { title: t('toasts.checkInSuccess') },
      )
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservationId] })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    },
    onError: alFallar,
  })

  const completeMutation = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: () => reservationService.complete(venueId, reservationId!),
    onSuccess: completada => {
      toast({ title: t('toasts.completeSuccess'), description: textoSinCobrar(completada?.unpaidOrder) })
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservationId] })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    },
    onError: alFallar,
  })

  const noShowMutation = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: (deposit: 'REFUND' | 'KEEP' | undefined) =>
      deposit
        ? reservationService.markNoShow(venueId, reservationId!, undefined, deposit, horaVista)
        : reservationService.markNoShow(venueId, reservationId!),
    onSuccess: (marcada, deposit) => {
      pintarComoQuedo(marcada)
      const title = t('toasts.noShowSuccess')
      toast((deposit && avisoSinGuardar(t, marcada, title, deposit)) || { title })
      setShowNoShowDialog(false)
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservationId] })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    },
    onError: alFallar,
  })

  // Codex r9 #3: la respuesta de cancelar ya dice cómo quedó el depósito («en proceso»): la ficha la enseña y, con ella, arranca la
  // consulta cada 30 s aunque la relectura falle. Codex r10 #3: bajo el folio de ESA reserva (no el de la ruta de ahora). Codex r11 #4:
  // el «Historial» suma lo nuevo que ya trae la respuesta, así nunca dice que sigue confirmada; los nombres los trae la relectura.
  // hz:0e9fdf20:D4: no trae qué más se pregunta; lo de cuando seguía viva ya no vale. Igual al marcar «No se presentó».
  const pintarComoQuedo = (nueva: Reservation) =>
    queryClient.setQueryData<Reservation>(['reservation', venueId, nueva.id], prev => {
      if (!prev) return prev
      const antes = prev.statusLog ?? []
      const statusLog = [...antes, ...(nueva.statusLog ?? []).slice(antes.length)]
      return { ...prev, ...comoQuedo(nueva), ...yaContestada(prev), statusLog }
    })

  // Lo que cambia al cancelar o al cambiar de clase: la ficha, la lista, el horario de clases y el calendario.
  const releerTodo = (id: string) => {
    queryClient.invalidateQueries({ queryKey: ['reservation', venueId, id] })
    queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
    queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
  }
  // Sin respuesta: la ventana se cierra y la ficha se vuelve a leer DESDE CERO (`resetQueries`): mientras llega se ve el «Cargando…» de
  // siempre, nunca la reserva de antes con sus botones (Codex r12 #1). Si RECEPCIÓN lo repite y ya había quedado, el SERVIDOR lo frena.
  const quedoEnDuda = (id: string, enviadoEn?: number, duda: boolean | string = true) => {
    setCambiarClaseDe(null)
    setShowCancelDialog(false)
    setShowNoShowDialog(false)
    setShowRescheduleDialog(false)
    setDeshacerLlegadaDe(null)
    if (!dudaYaResuelta(queryClient, venueId, id, enviadoEn)) {
      queryClient.setQueryData(claveDeDuda(venueId, id), duda)
      queryClient.resetQueries({ queryKey: ['reservation', venueId, id] })
    }
    releerTodo(id)
  }

  const cancelMutation = useMutation({
    mutationKey,
    // El folio y el motivo se fijan al tocar «Confirmar». Un solo envío, con plazo; repetirla sobre una ya cancelada contesta «ya estaba».
    mutationFn: ({ id, motivo, deposit }: { id: string; motivo?: string; deposit?: DepositAnswer }) =>
      deposit
        ? reservationService.cancelReservation(venueId, id, motivo, deposit, horaVista)
        : reservationService.cancelReservation(venueId, id, motivo),
    networkMode: 'always',
    onSuccess: (cancelada, { deposit }) => {
      pintarComoQuedo(cancelada)
      const title = t('toasts.cancelSuccess')
      toast((deposit && avisoSinGuardar(t, cancelada, title, deposit)) || { title })
      setShowCancelDialog(false)
      setCancelReason('')
      releerTodo(cancelada.id)
    },
    onError: alFallar,
  })

  // hz:nube0000:na59c6c6: lo contrario del Check-in. El SERVIDOR cancela también la cuenta sin cobrar que abrió esa llegada; si ya trae
  // un cobro u otra cosa, no deshace nada y el aviso lleva a ella.
  const undoCheckInMutation = useMutation({
    mutationKey,
    mutationFn: ({ id, checkedInAt }: Pick<Reservation, 'id' | 'checkedInAt'>) => reservationService.undoCheckIn(venueId, id, checkedInAt),
    networkMode: 'always',
    onSuccess: ({ outcome, cancelledOrder }, { id }) => {
      toast({
        title: t(outcome === 'ALREADY_UNDONE' ? 'undoCheckIn.alreadyUndone' : 'undoCheckIn.success'),
        description: cancelledOrder ? t('undoCheckIn.orderCancelled', { folio: cancelledOrder.orderNumber }) : undefined,
      })
      setDeshacerLlegadaDe(null)
      releerTodo(id)
    },
    onError: (error: any, { id, checkedInAt }) => {
      if (esRespuestaDudosa(error)) return quedoEnDuda(id, undefined, checkedInAt ?? true)
      const { code, required, message, details } = error.response.data ?? {}
      const porQue =
        code === 'CHECK_IN_UNDO_HAS_PAYMENT'
          ? t('undoCheckIn.hasPayment')
          : code === 'CHECK_IN_UNDO_ORDER_HAS_ITEMS'
            ? t('undoCheckIn.orderChanged', { folio: details?.orderNumber })
            : required === 'orders:cancel-unpaid'
              ? t('undoCheckIn.needsPermission')
              : message || t('toasts.error')
      toast({
        title: t('undoCheckIn.failed'),
        description: porQue,
        variant: 'destructive',
        duration: 15_000,
        action: details?.orderId ? (
          <ToastAction altText={t('undoCheckIn.viewOrder')} asChild>
            <Link to={`${fullBasePath}/orders/${details.orderId}`}>{t('undoCheckIn.viewOrder')}</Link>
          </ToastAction>
        ) : undefined,
      })
      setDeshacerLlegadaDe(null)
      releerTodo(id)
    },
  })

  // D5 (16-nov): lo mismo en Confirmar, Check-in y Completar: `isPending` llega un render tarde y un doble clic mandaba dos POST
  // (dos avisos de «Check-in realizado»). Un candado síncrono para los tres; se suelta cuando la petición termina.
  const transicionEnCurso = useRef(false)
  const unaVez = <V,>(m: { mutate: (v: V, o: { onSettled: () => void }) => void }, variables?: V) => {
    if (transicionEnCurso.current) return
    transicionEnCurso.current = true
    setHuboDuda(false)
    m.mutate(variables as V, {
      onSettled: () => {
        transicionEnCurso.current = false
      },
    })
  }

  // Un doble clic llegaba antes de que el botón se deshabilitara: dos POST y dos WhatsApp al cliente
  // (medido en el banco, 16-nov). El candado se suelta cuando la petición termina.
  const reagendando = useRef(false)
  const reagendar = () => {
    if (reagendando.current) return
    reagendando.current = true
    rescheduleMutation.mutate(undefined, {
      onSettled: () => {
        reagendando.current = false
      },
    })
  }

  const rescheduleMutation = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: () => {
      // La hora del formulario es la del reloj del negocio: se manda como instante UTC (igual que
      // «Crear cita»). Sin esto el SERVIDOR la leía en UTC y la cita quedaba 6 h antes.
      // naa485b3: una hora que no existe por el cambio de horario se dice tal cual (antes la cita se corría en silencio).
      if (horaQueNoExiste(rescheduleStart, venueTimezone) || horaQueNoExiste(rescheduleEnd, venueTimezone)) {
        return Promise.reject(Object.assign(new Error(t('toasts.rescheduleTimeDoesNotExist')), { mensajeLocal: true }))
      }
      if (!nuevoInicio || !nuevoFin) return Promise.reject(Object.assign(new Error(t('toasts.error')), { mensajeLocal: true }))
      return reservationService.reschedule(venueId, reservationId!, {
        startsAt: nuevoInicio,
        endsAt: nuevoFin,
        duration: minutosEntre(nuevoInicio, nuevoFin),
        notificationChannel: rescheduleChannel,
        customMessage: rescheduleCustomMessage.trim() || undefined,
        expectedStartsAt: horarioAlReagendar?.startsAt,
        expectedEndsAt: horarioAlReagendar?.endsAt,
      })
    },
    onSuccess: () => {
      toast({ title: t('toasts.rescheduleSuccess') })
      setShowRescheduleDialog(false)
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservationId] })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    },
    onError: async (error: any) => {
      // External Google Calendar busy-block conflict during reschedule —
      // same defensive shape detection as CreateReservation. See
      // avoqado-server `dashboard/reservation.dashboard.service.ts:886`.
      if (error?.mensajeLocal) {
        toast({ title: tCommon('error'), description: motivoParaAviso(error), variant: 'destructive' })
        return
      }
      if (esRespuestaDudosa(error)) return quedoEnDuda(reservationId!)
      const status = error?.response?.status
      const message = error?.response?.data?.message ?? ''
      const code = error?.response?.data?.code ?? error?.response?.data?.errorCode ?? error?.response?.data?.error?.code
      const isExternalCalendarBusy = code === 'external_calendar_busy' || (status === 409 && /calendario\s+externo/i.test(message))
      if (isExternalCalendarBusy) {
        toast({ title: tGcal('reservationBusyError'), variant: 'destructive' })
        return
      }
      // hz:4088e050:D6: alguien ya la había movido. No se guardó: se dice cómo está hoy y la ficha se relee.
      if (code === 'APPOINTMENT_TIME_CHANGED') {
        toast({ title: message })
        setShowRescheduleDialog(false)
        await ponerHorarioDeHoy(queryClient, venueId, reservationId, error.response.data.details)
        releerTodo(reservationId!)
        return
      }
      toast({ title: tCommon('error'), description: message || t('toasts.error'), variant: 'destructive' })
    },
  })

  // Al releer ya hay otra llegada: aquélla sí se deshizo. Se dice, para que nadie deshaga la verdadera (como en el POS).
  const yaEsOtraLlegada = typeof huboDuda === 'string' && !!reservation?.checkedInAt && reservation.checkedInAt !== huboDuda
  const avisoDeDuda = huboDuda && (
    <div role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-input bg-muted p-3 text-sm">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{t(yaEsOtraLlegada ? 'undoCheckIn.anotherArrival' : 'detail.unknownOutcome')}</span>
    </div>
  )

  if (isLoading) {
    return (
      <div className="p-4 bg-background text-foreground">
        {avisoDeDuda}
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-64 bg-muted rounded" />
          <div className="h-64 bg-muted rounded-xl" />
        </div>
      </div>
    )
  }

  if (detalleNoCargo(reservationQuery)) {
    return (
      <div className="p-4 bg-background text-foreground">
        {avisoDeDuda}
        <AvisoDeCarga query={reservationQuery} hayDatos={false} />
      </div>
    )
  }

  if (!reservation) {
    return (
      <div className="p-4 bg-background text-foreground">
        {avisoDeDuda}
        <p className="text-muted-foreground">{t('emptyState.title')}</p>
      </div>
    )
  }

  const guestName = nombreCompleto(reservation.customer) || reservation.guestName || t('unnamedGuest')

  const guestPhone = reservation.customer?.phone || reservation.guestPhone
  const guestEmail = reservation.customer?.email || reservation.guestEmail

  // D6 (16-nov): quién hizo el cambio, en palabras. El id crudo («cmtw…», «service:kiosk») nunca se enseña.
  const autorDelHistorial = (entry: { by: string | null; byName?: string | null }) =>
    entry.byName || (entry.by === 'service:kiosk' ? t('undoNoShow.kiosk') : null)

  // hz:0e9fdf20:D10: cada acción pide su estado Y el permiso que exige el SERVIDOR; sin él, el botón no sale (antes salía y daba error).
  const puedeModificar = can('reservations:update')
  const puedeCancelar = can('reservations:cancel')
  const canConfirm = puedeModificar && reservation.status === 'PENDING'
  const canCheckIn = puedeModificar && reservation.status === 'CONFIRMED'
  const canComplete = puedeModificar && reservation.status === 'CHECKED_IN'
  // Sin botón donde el SERVIDOR siempre diría que no: la llegada que corrigió un «No Show» y la de un pase.
  const canUndoCheckIn =
    reservation.status === 'CHECKED_IN' && !reservation.noShowCorrection && reservation.checkInMethod !== 'PASS' && puedeModificar
  const canNoShow = puedeModificar && reservation.status === 'CONFIRMED'
  const canUndoNoShow = reservation.status === 'NO_SHOW' // «Sí llegó»: el botón se oculta solo sin reservations:update
  const canCancel = puedeCancelar && ['PENDING', 'CONFIRMED'].includes(reservation.status)
  const canReschedule = puedeModificar && ['PENDING', 'CONFIRMED'].includes(reservation.status)
  const yaLlego = citaYaAtendida(reservation)
  // hz:0e9fdf20:D4: si otra persona la cancela o marca la llegada con la ventana abierta, ya no aplica y se cierra: lo que falte contestar
  // está en la ficha. De verdad, no sólo escondida: al «Deshacer llegada» volvería sola con lo que se había marcado.
  if (showCancelDialog && !canCancel) setShowCancelDialog(false)
  if (showNoShowDialog && !canNoShow) setShowNoShowDialog(false)
  const alCancelar = depositoAlCancelar(reservation.depositDecision, destino)
  const alNoVenir = depositoAlNoVenir(reservation.depositDecision, destino, puedeCancelar)

  const delAnticipo = {
    venueId,
    reservation,
    onCambio: () => {
      setHuboDuda(false)
      releerTodo(reservation.id)
    },
    onDudosa: quedoEnDuda,
  }

  return (
    <div className="p-4 bg-background text-foreground">
      <AvisoDeCarga query={reservationQuery} hayDatos />
      {avisoDeDuda}
      {/* Header: stacks on mobile, side-by-side from md+ */}
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* D111: el nombre de quien reservó es el título; el código, debajo. */}
            <h1 className="text-xl font-bold md:text-2xl">{guestName}</h1>
            <ReservationStatusBadge status={reservation.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground md:text-base">{t('detail.title', { code: reservation.confirmationCode })}</p>
          {/* Asistencia verificada: cómo se demostró la llegada (con su celular, con su teléfono, a mano por quién). */}
          {reservation.checkInMethod && ['CHECKED_IN', 'COMPLETED'].includes(reservation.status) && (
            <p className="mt-1 text-xs text-muted-foreground" data-testid="metodo-de-llegada">
              {reservation.checkInMethod === 'STAFF' || reservation.checkInMethod === 'KIOSK_LIST'
                ? t(`detail.checkInMethodBy.${reservation.checkInMethod}`, {
                    name: [reservation.checkedInBy?.firstName, reservation.checkedInBy?.lastName].filter(Boolean).join(' ') || '—',
                  })
                : t(`detail.checkInMethod.${reservation.checkInMethod}`)}
            </p>
          )}
          {reservation.noShowCorrection && (
            <p className="mt-1 text-xs text-muted-foreground">
              {(() => {
                const { createdAt, actorName, source } = reservation.noShowCorrection
                const when = { date: formatDate(createdAt), time: formatTime(createdAt) }
                // Quién: la persona; sin nombre y desde el kiosco, «el kiosco»; si no hay a quién nombrar, sin «por».
                const actor = actorName || (source === 'KIOSK' ? t('undoNoShow.kiosk') : null)
                return actor ? t('undoNoShow.correctedNote', { ...when, actor }) : t('undoNoShow.correctedNoteNoActor', when)
              })()}
            </p>
          )}
        </div>

        {/* Action buttons: edge-to-edge horizontal scroll on mobile, wrap on md+. */}
        {/* -mx-4 + px-4 lets the scroll area bleed to the viewport edges on mobile */}
        {/* so the last button doesn't look clipped mid-label ("Cancela..."). */}
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:justify-end md:overflow-visible md:px-0 md:pb-0">
          {canConfirm && (
            <Button className="shrink-0" onClick={() => unaVez(confirmMutation)} disabled={anticipoEnCamino || confirmMutation.isPending}>
              {confirmMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
              {t('actions.confirm')}
            </Button>
          )}
          {canCheckIn && (
            <Button className="shrink-0" onClick={() => unaVez(checkInMutation)} disabled={anticipoEnCamino || checkInMutation.isPending}>
              {checkInMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-4 w-4" />}
              {t('actions.checkIn')}
            </Button>
          )}
          {canComplete && (
            <Button className="shrink-0" onClick={() => unaVez(completeMutation)} disabled={anticipoEnCamino || completeMutation.isPending}>
              {completeMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}
              {t('actions.complete')}
            </Button>
          )}
          {canUndoCheckIn && (
            <Button
              variant="outline"
              className="shrink-0"
              disabled={anticipoEnCamino}
              onClick={() => {
                setHuboDuda(false)
                setDeshacerLlegadaDe(reservation)
              }}
            >
              <Undo2 className="mr-2 h-4 w-4" />
              {t('undoCheckIn.button')}
            </Button>
          )}
          {canReschedule && (
            <Button
              variant="outline"
              className="shrink-0"
              disabled={anticipoEnCamino}
              onClick={() => {
                setHuboDuda(false)
                // hz:ea4f509b:D2: una reserva de CLASE se cambia a otra clase (no a otra hora: se quedaba en la clase vieja).
                if (reservation.classSessionId) {
                  setCambiarClaseDe(reservation.id)
                  return
                }
                // Viene marcado el canal por el que de verdad le llega: WhatsApp, correo o, sin datos, ninguno.
                setRescheduleChannel(avisosPosibles(reservation)[0])
                setHorarioAlReagendar(reservation)
                setAbiertaA(Date.now())
                setRescheduleStart(horaDelNegocio(reservation.startsAt, venueTimezone))
                setRescheduleEnd(horaDelNegocio(reservation.endsAt, venueTimezone))
                setRescheduleMinutes(minutosEntre(reservation.startsAt, reservation.endsAt))
                setShowRescheduleDialog(true)
              }}
            >
              <CalendarClock className="mr-2 h-4 w-4" />
              {t('actions.reschedule')}
            </Button>
          )}
          {canNoShow && (
            <Button
              variant="outline"
              className="shrink-0"
              disabled={anticipoEnCamino}
              onClick={() => {
                alAbrir()
                setShowNoShowDialog(true)
              }}
            >
              <AlertTriangle className="mr-2 h-4 w-4" />
              {t('actions.markNoShow')}
            </Button>
          )}
          {canUndoNoShow && (
            <UndoNoShowButton
              venueId={venueId}
              reservationId={reservation.id}
              guestName={guestName}
              serviceName={reservation.product?.name}
              startsAt={reservation.startsAt}
              classSessionId={reservation.classSessionId}
              disabled={anticipoEnCamino}
              onDudosa={quedoEnDuda}
            />
          )}
          {canCancel && (
            <Button
              variant="destructive"
              className="shrink-0"
              disabled={anticipoEnCamino}
              onClick={() => {
                setHuboDuda(false)
                alAbrir()
                // La ficha pudo quedarse abierta: qué se puede contestar depende de la hora, y pudo pagar en ese rato.
                queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservation.id] })
                setShowCancelDialog(true)
              }}
            >
              <X className="mr-2 h-4 w-4" />
              {t('actions.cancel')}
            </Button>
          )}
        </div>
      </div>

      {/* hz:ea4f509b:D2: cambiarla de clase la canceló y creó otra; desde aquí se llega a la de ahora. */}
      {reservation.status === 'CANCELLED' && reservation.changedToReservationId && (
        <div
          role="status"
          className="mb-4 flex flex-col gap-3 rounded-2xl border border-blue-200 bg-blue-50/50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-blue-800 dark:bg-blue-950/20"
        >
          <p className="font-medium">{t('detail.changeClass.changedBanner')}</p>
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link to={`${fullBasePath}/reservations/${reservation.changedToReservationId}`}>{t('detail.changeClass.changedOpen')}</Link>
          </Button>
        </div>
      )}

      {/* hz:97e5caff:D1: discreto mientras la atienden; en ámbar si ya se completó y nadie la cobró. */}
      {reservation.unpaidOrder && ['CHECKED_IN', 'COMPLETED'].includes(reservation.status) && (
        <div
          role="status"
          data-testid="cuenta-sin-cobrar"
          className={cn(
            'mb-4 flex flex-col gap-3 rounded-md border p-3 text-sm sm:flex-row sm:items-center sm:justify-between',
            reservation.status === 'COMPLETED'
              ? 'border-amber-500/40 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-950/40'
              : 'border-input bg-muted',
          )}
        >
          <p className="font-medium">{textoSinCobrar(reservation.unpaidOrder)}</p>
          {can('orders:read') && (
            <Button asChild variant="outline" size="sm" className="shrink-0">
              <Link to={`${fullBasePath}/orders/${reservation.unpaidOrder.id}`}>{t('undoCheckIn.viewOrder')}</Link>
            </Button>
          )}
        </div>
      )}

      <PreguntaDelAnticipo {...delAnticipo} canUndoCheckIn={canUndoCheckIn} />

      <NoShowPendingBanner
        venueId={venueId}
        reservationId={reservation.id}
        correction={reservation.noShowCorrection}
        classSessionId={reservation.classSessionId}
      />

      {/* Content grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
        {/* Main info */}
        <div className="space-y-4 lg:col-span-2 lg:space-y-6">
          {/* Reservation Details */}
          <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
            <h3 className="font-semibold mb-4">{t('detail.sections.reservationInfo')}</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex items-center gap-3">
                <CalendarDays className="h-5 w-5 text-muted-foreground" />
                <div>
                  <div className="text-sm text-muted-foreground">{t('form.fields.date')}</div>
                  <div className="font-medium">{formatDate(reservation.startsAt)}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="h-5 w-5 text-muted-foreground" />
                <div>
                  <div className="text-sm text-muted-foreground">{t('detail.schedule')}</div>
                  <div className="font-medium">
                    {formatTime(reservation.startsAt)} – {formatTime(reservation.endsAt)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Clock className="h-5 w-5 text-muted-foreground" />
                <div>
                  <div className="text-sm text-muted-foreground">{t('form.fields.duration')}</div>
                  <div className="font-medium">
                    {reservation.duration} {t('minutes')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Users className="h-5 w-5 text-muted-foreground" />
                <div>
                  <div className="text-sm text-muted-foreground">{t('form.fields.partySize')}</div>
                  <div className="font-medium">{reservation.partySize}</div>
                </div>
              </div>
              {reservation.classSessionId && reservation.product?.layoutConfig?.spots.some(s => s.enabled) && (
                <div className="flex items-center gap-3">
                  <MapPin className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <div className="text-sm text-muted-foreground">{t('spot.section')}</div>
                    <div className="font-medium">
                      <LugarEnElMapa
                        venueId={venueId}
                        classSessionId={reservation.classSessionId}
                        reserva={reservation}
                        nombre={guestName}
                        layout={reservation.product.layoutConfig}
                        puedeCambiar={puedeModificar && ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(reservation.status)}
                      />
                    </div>
                  </div>
                </div>
              )}
              {reservation.table && (
                <div className="flex items-center gap-3">
                  <MapPin className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <div className="text-sm text-muted-foreground">{mesa.palabra}</div>
                    <div className="font-medium">
                      {t('form.tableCapacity', {
                        name: mesa.nombre(reservation.table.number),
                        capacity: reservation.table.capacity,
                      })}
                    </div>
                  </div>
                </div>
              )}
              {(reservation.assignedStaff || (reservation.productId && !reservation.classSessionId)) && (
                <div className="flex items-center gap-3">
                  <User className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <div className="text-sm text-muted-foreground">{t('form.fields.staff')}</div>
                    <div className="font-medium">
                      <PersonaDeLaCita
                        venueId={venueId}
                        cita={reservation}
                        cliente={guestName}
                        persona={
                          reservation.assignedStaff && {
                            id: reservation.assignedStaff.id,
                            nombre: nombreCompleto(reservation.assignedStaff),
                          }
                        }
                        yaLlego={yaLlego}
                        puedeCambiar={
                          !reservation.classSessionId &&
                          (yaLlego
                            ? puedeAsignarPersona(can) && reservation.staffLocked === null
                            : puedeAsignar && ['PENDING', 'CONFIRMED'].includes(reservation.status))
                        }
                      />
                      {yaLlego && !reservation.classSessionId && puedeAsignarPersona(can) && reservation.staffLocked && (
                        <p className="text-xs font-normal text-muted-foreground">
                          {t(`person.locked.${reservation.staffLocked.code}`, { folio: reservation.staffLocked.orderNumber })}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Services — EVERY booked service, not just the lead one. Multi-service
					    appointments (e.g. "Baby Boomer + Manicure/Pedicure/Spa") keep the full
					    ordered list in reservation.services; each service nests its own picked
					    add-on modifiers (Vagaro-style) so the cashier sees the full breakdown
					    before charging. Falls back to the single `product` for legacy rows. */}
          {(() => {
            const services =
              reservation.services && reservation.services.length > 0
                ? reservation.services
                : reservation.product
                  ? [{ id: reservation.product.id, name: reservation.product.name, price: reservation.product.price, duration: null }]
                  : []
            const mods = reservation.modifiers ?? []
            if (services.length === 0 && mods.length === 0) return null
            const serviceIds = new Set(services.map(s => s.id))
            // Add-ons whose service isn't in the resolved list (defensive — keeps
            // them visible instead of silently dropping like the old bug did).
            const orphanMods = mods.filter(m => !serviceIds.has(m.productId))
            return (
              <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
                <h3 className="font-semibold mb-4">{t('detail.sections.services', 'Servicios')}</h3>
                <ul className="space-y-3">
                  {services.map(s => {
                    const serviceMods = mods.filter(m => m.productId === s.id)
                    return (
                      <li key={s.id} className="space-y-1">
                        <div className="flex justify-between items-baseline gap-2">
                          <span className="font-medium">{s.name}</span>
                          {s.price != null && s.price > 0 && <span className="tabular-nums text-sm">{Currency(s.price)}</span>}
                        </div>
                        {s.duration != null && (
                          <div className="text-xs text-muted-foreground">
                            {s.duration} {t('minutes')}
                          </div>
                        )}
                        {serviceMods.length > 0 && (
                          <ul className="mt-1 space-y-1 border-l border-border/50 pl-3">
                            {serviceMods.map(m => {
                              const lineTotal = m.price * m.quantity
                              const qtyLabel = m.quantity > 1 ? ` × ${m.quantity}` : ''
                              return (
                                <li key={m.id} className="flex justify-between items-baseline gap-2 text-sm text-muted-foreground">
                                  <span>
                                    + {m.name ?? t('unnamed', 'Sin nombre')}
                                    {qtyLabel}
                                  </span>
                                  {lineTotal > 0 && <span className="tabular-nums">+{Currency(lineTotal)}</span>}
                                </li>
                              )
                            })}
                          </ul>
                        )}
                      </li>
                    )
                  })}
                  {orphanMods.map(m => {
                    const lineTotal = m.price * m.quantity
                    const qtyLabel = m.quantity > 1 ? ` × ${m.quantity}` : ''
                    return (
                      <li key={m.id} className="flex justify-between items-baseline gap-2 text-sm">
                        <span>
                          {m.name ?? t('unnamed', 'Sin nombre')}
                          {qtyLabel}
                        </span>
                        {lineTotal > 0 && <span className="font-medium tabular-nums">+{Currency(lineTotal)}</span>}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })()}

          {/* Notes */}
          {(reservation.specialRequests || reservation.internalNotes) && (
            <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
              <h3 className="font-semibold mb-4">{t('detail.sections.notes')}</h3>
              {reservation.specialRequests && (
                <div className="mb-4">
                  <div className="text-sm text-muted-foreground mb-1">{t('form.fields.specialRequests')}</div>
                  <p>{reservation.specialRequests}</p>
                </div>
              )}
              {reservation.internalNotes && (
                <div>
                  <div className="text-sm text-muted-foreground mb-1">{t('form.fields.internalNotes')}</div>
                  <p>{reservation.internalNotes}</p>
                </div>
              )}
            </div>
          )}

          {/* Status Timeline */}
          {reservation.statusLog && reservation.statusLog.length > 0 && (
            <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
              <h3 className="font-semibold mb-4">{t('detail.timeline')}</h3>
              <div className="space-y-3">
                {reservation.statusLog.map((entry, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className="w-2 h-2 mt-2 rounded-full bg-primary" />
                    <div>
                      <div className="font-medium">{t(`status.${entry.status}`)}</div>
                      <div className="text-sm text-muted-foreground">
                        {formatDate(entry.at)} {formatTime(entry.at)}
                        {autorDelHistorial(entry) && ` — ${autorDelHistorial(entry)}`}
                      </div>
                      {entry.reason && <div className="text-sm text-muted-foreground italic">{entry.reason}</div>}
                      {entry.method && <div className="text-sm text-muted-foreground">{t(`detail.checkInMethod.${entry.method}`)}</div>}
                      {entry.correctionOf && (
                        <div className="text-sm text-muted-foreground italic">{t('undoNoShow.timelineCorrection')}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-4 lg:space-y-6">
          {/* Guest Info */}
          <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
            <h3 className="font-semibold mb-4">{t('detail.sections.guestInfo')}</h3>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <User className="h-4 w-4 text-muted-foreground" />
                <span>{guestName}</span>
              </div>
              {guestPhone && (
                <div className="flex items-center gap-3">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <span>{guestPhone}</span>
                </div>
              )}
              {guestEmail && (
                <div className="flex items-center gap-3">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  <span>{guestEmail}</span>
                </div>
              )}
            </div>
          </div>

          {/* Meta info */}
          <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
            <h3 className="font-semibold mb-4">{t('detail.confirmationCode')}</h3>
            <div className="font-mono text-lg text-center p-3 bg-muted rounded-lg">{reservation.confirmationCode}</div>
            <div className="mt-4 space-y-2 text-sm text-muted-foreground">
              <div className="flex justify-between">
                <span>{t('columns.channel')}</span>
                <span>{t(`channel.${reservation.channel}`, { context: mesa.contexto })}</span>
              </div>
              {reservation.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {reservation.tags.map(tag => (
                    <Badge key={tag} variant="secondary" className="text-xs">
                      {tag}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>

          <AnticipoCard {...delAnticipo} />

          {/* Deposit info */}
          {reservation.depositAmount != null && reservation.depositAmount > 0 && !reservation.depositRequestedAt && (
            <div className="rounded-2xl border border-border/50 bg-card p-4 sm:p-6">
              <h3 className="font-semibold mb-4">{t('detail.deposit.title')}</h3>
              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('detail.deposit.amount')}</span>
                  <span className="font-medium">${reservation.depositAmount}</span>
                </div>
                {reservation.depositStatus && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('detail.deposit.status')}</span>
                    <span className="font-medium">
                      {/* D681: «Esperando pago» sólo mientras la reserva sigue activa; cancelada, no llegó o terminada, nadie lo espera. */}
                      {reservation.depositStatus === 'PENDING' && !['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(reservation.status)
                        ? t('detail.deposit.waiting')
                        : // hz:0e9fdf20:D4: con «Pagado» a secas, otro día alguien lo devolvería otra vez.
                          reservation.depositStatus === 'PAID' && reservation.depositSettledAt && !reservation.refundStatus
                          ? t('detail.prepayment.settled')
                          : t(`depositStatus.${reservation.depositStatus}`)}
                    </span>
                  </div>
                )}
                {loQueDiceSuBanco(t, reservation) && <p className="text-sm text-muted-foreground">{loQueDiceSuBanco(t, reservation)}</p>}
                {/* hz:ea4f509b:D2: la devolución pedida al cancelar la termina el SERVIDOR solo; si Stripe no la acepta, el dueño ve por qué. */}
                {reservation.depositStatus === 'PAID' && reservation.refundStatus === 'PENDING' && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{t('detail.deposit.refund')}</span>
                    <span className="font-medium text-right">{t('detail.deposit.refundInProgress')}</span>
                  </div>
                )}
                {reservation.depositStatus === 'PAID' && reservation.refundStatus === 'FAILED' && (
                  <div className="space-y-1">
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{t('detail.deposit.refund')}</span>
                      <span className="font-medium text-destructive text-right">{t('detail.deposit.refundFailed')}</span>
                    </div>
                    {reservation.refundFailedReason && <p className="text-xs text-muted-foreground">{reservation.refundFailedReason}</p>}
                  </div>
                )}
                <DevolverDeposito {...delAnticipo} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Cancel Dialog */}
      {/* QA r9 (red lenta): la confirmación no se cierra al tocar; se queda en gris con «Cancelando…» hasta que el SERVIDOR contesta. */}
      <AlertDialog open={showCancelDialog} onOpenChange={open => !cancelMutation.isPending && setShowCancelDialog(open)}>
        <AlertDialogContent>
          <NoCerrarMientras guarda={cancelMutation.isPending} />
          <AlertDialogHeader>
            <AlertDialogTitle>{t('detail.cancel.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('detail.cancel.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <DepositoAlCancelar reservation={reservation} valor={destino} onCambio={setDestino} disabled={cancelMutation.isPending} />
          <div className="py-4">
            <Label>{t('detail.cancel.reasonLabel')}</Label>
            <Textarea
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              placeholder={t('detail.cancel.reasonPlaceholder')}
              className="mt-2"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelMutation.isPending}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault()
                unaVez(cancelMutation, { id: reservation.id, motivo: cancelReason || undefined, deposit: alCancelar.deposit })
              }}
              disabled={cancelMutation.isPending || alCancelar.falta}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {cancelMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {cancelMutation.isPending ? t('detail.cancel.cancelling') : t('detail.cancel.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* No Show Dialog */}
      <AlertDialog open={showNoShowDialog} onOpenChange={open => !noShowMutation.isPending && setShowNoShowDialog(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('detail.noShow.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('detail.noShow.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <DepositoAlNoVenir
            reservation={reservation}
            puedeDecidir={puedeCancelar}
            valor={destino}
            onCambio={setDestino}
            disabled={noShowMutation.isPending}
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={noShowMutation.isPending}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault()
                unaVez(noShowMutation, alNoVenir.deposit)
              }}
              disabled={noShowMutation.isPending || alNoVenir.falta}
            >
              {noShowMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {noShowMutation.isPending ? t('detail.noShow.marking') : t('actions.markNoShow')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Undo check-in Dialog */}
      <AlertDialog open={!!deshacerLlegadaDe} onOpenChange={() => !undoCheckInMutation.isPending && setDeshacerLlegadaDe(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('undoCheckIn.title', { name: guestName })}</AlertDialogTitle>
            <AlertDialogDescription>
              {deshacerLlegadaDe?.checkedInAt &&
                `${t('undoCheckIn.markedAt', {
                  time: formatTime(deshacerLlegadaDe.checkedInAt),
                  date: formatDate(deshacerLlegadaDe.checkedInAt),
                })} `}
              {t('undoCheckIn.description')}
              {(deshacerLlegadaDe ?? reservation).depositStatus === 'PAID' &&
                !(deshacerLlegadaDe ?? reservation).refundStatus &&
                ` ${t((deshacerLlegadaDe ?? reservation).depositPaidWith ? 'undoCheckIn.depositKeptAtRegister' : 'undoCheckIn.depositKept', palabraDelDeposito(t, deshacerLlegadaDe ?? reservation))}`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={undoCheckInMutation.isPending}>{tCommon('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={e => {
                e.preventDefault()
                if (deshacerLlegadaDe) unaVez(undoCheckInMutation, deshacerLlegadaDe)
              }}
              disabled={undoCheckInMutation.isPending}
            >
              {undoCheckInMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {undoCheckInMutation.isPending ? t('undoCheckIn.undoing') : t('undoCheckIn.button')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {reservation.classSessionId && cambiarClaseDe === reservation.id && (
        <CambiarDeClase
          key={reservation.id}
          open
          onClose={() => setCambiarClaseDe(null)}
          onDudosa={quedoEnDuda}
          venueId={venueId}
          reservation={reservation}
        />
      )}

      {/* Reschedule — FullScreenModal */}
      <FullScreenModal
        open={showRescheduleDialog}
        onClose={() => setShowRescheduleDialog(false)}
        title={t('detail.reschedule.title')}
        actions={
          <Button
            onClick={reagendar}
            disabled={rescheduleMutation.isPending || !rescheduleStart || !rescheduleEnd || mismoHorario || finAntesDelInicio}
          >
            {rescheduleMutation.isPending ? tCommon('loading') : t('detail.reschedule.confirm')}
          </Button>
        }
      >
        <NoCerrarMientras guarda={rescheduleMutation.isPending} />
        <div className="max-w-2xl mx-auto p-6 space-y-6">
          <div className="space-y-2">
            <Label>{t('detail.reschedule.newStartTime')}</Label>
            <Input type="datetime-local" value={rescheduleStart} onChange={e => cambiarInicio(e.target.value)} />
            {avisoDeHora && (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
                {avisoDeHora}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label>{t('detail.reschedule.newEndTime')}</Label>
            <Input type="datetime-local" value={rescheduleEnd} onChange={e => cambiarFin(e.target.value)} />
            {finAntesDelInicio && <p className="text-sm text-destructive">{t('form.validation.endAfterStart')}</p>}
          </div>
          <div className="space-y-3">
            <Label>{t('detail.reschedule.notificationLabel')}</Label>
            <RadioGroup
              value={rescheduleChannel}
              onValueChange={v => setRescheduleChannel(v as RescheduleNotificationChannel)}
              className="grid grid-cols-1 sm:grid-cols-2 gap-2"
            >
              {avisosPosibles(reservation).map(channel => (
                <label
                  key={channel}
                  htmlFor={`reschedule-channel-${channel}`}
                  className="flex items-center gap-3 rounded-lg border border-border/60 p-3 cursor-pointer hover:bg-muted/40"
                >
                  <RadioGroupItem value={channel} id={`reschedule-channel-${channel}`} />
                  <span className="text-sm">{t(`detail.reschedule.channels.${channel}`)}</span>
                </label>
              ))}
            </RadioGroup>
            {avisosPosibles(reservation)[0] === 'none' && (
              <p className="text-sm text-muted-foreground">{t('detail.reschedule.noContact')}</p>
            )}
          </div>
          {rescheduleChannel !== 'none' && (
            <div className="space-y-2">
              <Label>{t('detail.reschedule.customMessageLabel')}</Label>
              <Textarea
                value={rescheduleCustomMessage}
                onChange={e => setRescheduleCustomMessage(e.target.value)}
                placeholder={t('detail.reschedule.customMessagePlaceholder')}
                rows={3}
              />
            </div>
          )}
        </div>
      </FullScreenModal>
    </div>
  )
}
