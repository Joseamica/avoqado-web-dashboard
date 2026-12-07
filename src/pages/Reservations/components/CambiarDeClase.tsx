import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { DateTime } from 'luxon'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { FullScreenModal } from '@/components/ui/full-screen-modal'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useToast } from '@/hooks/use-toast'
import { llaveNueva } from '@/lib/llaveDeEnvio'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { cn } from '@/lib/utils'
import type { LayoutConfig } from '@/pages/Menu/Services/ClassLayoutEditor'
import classSessionService, { type ClassSession } from '@/services/classSession.service'
import reservationService from '@/services/reservation.service'
import type { Reservation } from '@/types/reservation'
import { useVenueDateTime } from '@/utils/datetime'

import { claveDeDuda } from '../reagendar'

/** Lugares ocupados por OTRAS reservas en esa clase. */
export function lugaresOcupados(session: ClassSession | undefined, reservationId: string): Set<string> {
  return new Set((session?.reservations ?? []).filter(r => r.id !== reservationId).flatMap(r => r.spotIds ?? []))
}

/** Cupo que de verdad queda: con mapa, también los lugares prendidos que nadie tiene (Codex r1 #5). */
export function cupoDeLaClase(session: ClassSession, reservationId: string, layout: LayoutConfig | null): number {
  const prendidos = (layout?.spots ?? []).filter(s => s.enabled).map(s => s.id)
  if (prendidos.length === 0) return session.available
  const ocupados = lugaresOcupados(session, reservationId)
  return Math.min(session.available, prendidos.filter(id => !ocupados.has(id)).length)
}

/** Los lugares de antes sólo vienen marcados si el mapa los sigue ofreciendo, alcanzan para las personas y están libres ahí. */
export function lugaresIniciales(layout: LayoutConfig | null, previos: string[], ocupados: Set<string>, personas: number): string[] {
  const prendidos = new Set((layout?.spots ?? []).filter(s => s.enabled).map(s => s.id))
  const sirven = previos.length === personas && previos.every(id => prendidos.has(id) && !ocupados.has(id))
  return sirven ? previos : []
}

/**
 * hz:ea4f509b:D2 · «Reagendar» de una reserva de CLASE: se elige otra clase del mismo servicio y, si tiene mapa, sus lugares.
 * El SERVIDOR cancela la reserva de ahora y crea la nueva en un paso (sin multa; sus clases del paquete y su depósito pasan a la
 * nueva); el panel se va a la reserva nueva. Antes usaba el reagendado de citas y la reserva se quedaba en la clase vieja.
 *
 * Un solo envío (r13, como Square): si la respuesta es dudosa (sin respuesta, plazo vencido, 5xx o 429), la ventana se cierra y
 * `onDudosa` enseña la ficha releída con «No supimos si el cambio quedó». La pantalla nunca deduce el resultado ni lo reenvía sola: si
 * RECEPCIÓN lo repite y ya había quedado, el SERVIDOR lo frena. Quien la usa la monta con `key={reservation.id}`: otra ficha es otra
 * ventana (Codex r11 #1). Lo que toca la pantalla (cerrar, ir a otra ficha) va en los callbacks de `mutate`, que React Query no llama si
 * la ventana ya no está: el resultado no saca a RECEPCIÓN de otra ficha, también con StrictMode (Codex r12 #7).
 */
export function CambiarDeClase({
  open,
  onClose,
  onDudosa,
  venueId,
  reservation,
}: {
  open: boolean
  onClose: () => void
  onDudosa: (reservationId: string) => void
  venueId: string
  reservation: Reservation
}) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { fullBasePath } = useCurrentVenue()
  const { formatDate, formatTime, venueTimezone } = useVenueDateTime()
  const [sessionId, setSessionId] = useState<string | null>(null)
  // Codex r5 #6: la hora de la clase que vio RECEPCIÓN al elegirla. Si la movieron mientras, el SERVIDOR contesta 409 CLASS_TIME_CHANGED.
  const [horaVista, setHoraVista] = useState<string>()
  const [spots, setSpots] = useState<string[]>([])
  const enviando = useRef(false)
  // hz:ea4f509b:D2 (dirección B; Codex r8 B#9, r9 #5 y r11 #1): la llave es de la FIRMA del cambio (la reserva, la clase, la hora que se
  // vio y los lugares), como en la página de reservas. Lo mismo, la misma llave; otra reserva, clase, hora o lugares, otra llave.
  const llave = useRef<{ firma: string; llave: string } | null>(null)

  const personas = reservation.partySize
  const productName = reservation.product?.name ?? ''
  const layout = reservation.product?.layoutConfig ?? null
  const conMapa = (layout?.spots ?? []).some(s => s.enabled)
  const hoy = DateTime.now().setZone(venueTimezone)
  const dateFrom = hoy.toISODate() ?? ''
  const dateTo = hoy.plus({ days: 30 }).toISODate() ?? ''

  const sessionsQuery = useQuery({
    queryKey: ['class-sessions', venueId, 'cambiar-de-clase', reservation.productId, dateFrom],
    queryFn: () =>
      classSessionService.getClassSessions(venueId, { dateFrom, dateTo, productId: reservation.productId!, status: 'SCHEDULED' }),
    enabled: open && !!reservation.productId,
    retry: 1,
    refetchOnWindowFocus: false,
  })
  const sessions = useMemo(
    () => (sessionsQuery.data ?? []).filter(s => s.id !== reservation.classSessionId && new Date(s.startsAt).getTime() > Date.now()),
    [sessionsQuery.data, reservation.classSessionId],
  )
  const elegida = sessions.find(s => s.id === sessionId)
  const ocupados = lugaresOcupados(elegida, reservation.id)
  // Si otro tomó un lugar marcado y la lista se volvió a leer, ese lugar deja de contar (Codex r1 #5).
  const marcados = spots.filter(id => !ocupados.has(id))

  const elegirClase = (s: ClassSession) => {
    setSessionId(s.id)
    setHoraVista(s.startsAt)
    setSpots(conMapa ? lugaresIniciales(layout, reservation.spotIds ?? [], lugaresOcupados(s, reservation.id), personas) : [])
  }
  const tocarLugar = (id: string) => {
    setSpots(antes => {
      const prev = antes.filter(x => !ocupados.has(x))
      return prev.includes(id) ? prev.filter(x => x !== id) : personas === 1 ? [id] : prev.length < personas ? [...prev, id] : prev
    })
  }

  const releer = () => {
    queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservation.id] })
    queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
    queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId] })
    queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
  }

  type Pedido = { reservationId: string; cuerpo: Parameters<typeof reservationService.rescheduleClass>[2] }
  const mutation = useMutation({
    // El cuerpo se arma una vez al tocar «Cambiar» (`confirmar`): folio, clase, hora, lugares y llave.
    mutationFn: ({ reservationId, cuerpo }: Pedido) => reservationService.rescheduleClass(venueId, reservationId, cuerpo),
    // Sin red no espera a que vuelva: falla y se dice (no «Guardando…» eterno).
    networkMode: 'always',
    // Aquí sólo lo que no depende de la ventana: el aviso de que quedó y la caché.
    onSuccess: () => {
      toast({ title: t('detail.changeClass.success') })
      releer()
    },
    onMutate: () => ({ enviadoEn: Date.now() }),
    onError: (error, { reservationId }, contexto) => {
      // Dudosa: esto corre aunque la ventana ya no esté (Codex r13 #3). Queda el aviso de ESE folio y su ficha se lee desde cero: la que
      // esté abierta, o la que se abra después, nunca enseña la de antes con sus botones.
      if (esRespuestaDudosa(error)) {
        // Codex r14 #2: si después del envío la ficha ya supo por el SERVIDOR que la reserva está cancelada (la canceló RECEPCIÓN al
        // volver, o el cambio ya se ve), no queda duda: el cambio ya no puede pasar sobre ella. No se borra lo que ya se confirmó.
        const ficha = queryClient.getQueryState<Reservation>(['reservation', venueId, reservationId])
        const yaSeSabe = ficha?.data?.status === 'CANCELLED' && !!contexto && ficha.dataUpdatedAt >= contexto.enviadoEn
        if (!yaSeSabe) {
          queryClient.setQueryData(claveDeDuda(venueId, reservationId), true)
          queryClient.resetQueries({ queryKey: ['reservation', venueId, reservationId] })
        }
        return releer()
      }
      // El SERVIDOR contestó: otro pudo tomar el lugar o el cupo, prender el mapa o cambiar la reserva mientras tanto. Se vuelven a leer
      // la lista Y la reserva (Codex r2 #7) para enseñar lo de ahora, sin suponer nada.
      queryClient.invalidateQueries({ queryKey: ['class-sessions', venueId, 'cambiar-de-clase'] })
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, reservation.id] })
    },
  })
  // Lo que toca la pantalla: sólo si la ventana sigue montada (React Query no llama estos si ya no está).
  const alContestar = {
    onSuccess: (nueva: Reservation) => {
      onClose()
      navigate(`${fullBasePath}/reservations/${nueva.id}`, { replace: true })
    },
    onError: (error: any, { reservationId }: Pedido) => {
      if (esRespuestaDudosa(error)) return onDudosa(reservationId)
      toast({ title: tCommon('error'), description: error?.response?.data?.message || t('toasts.error'), variant: 'destructive' })
      const data = error?.response?.data
      const codigo = data?.code ?? data?.errorCode ?? data?.error?.code
      // La clase elegida cambió de hora: se suelta la elección y la lista (ya releída) enseña la hora nueva para volver a elegir.
      if (codigo === 'CLASS_TIME_CHANGED') {
        setSessionId(null)
        setSpots([])
      }
      // Esa llave ya se usó con otros datos: el siguiente toque es otro cambio, con otra llave.
      if (codigo === 'CHANGE_KEY_REUSED') llave.current = null
      // Ya no está como antes (otro la cambió, o RECEPCIÓN lo repitió y ya había quedado): el panel se va a la reserva vigente.
      if (codigo === 'RESERVATION_CHANGED') {
        onClose()
        if (data?.details?.reservationId) navigate(`${fullBasePath}/reservations/${data.details.reservationId}`, { replace: true })
      }
    },
    onSettled: () => {
      enviando.current = false
    },
  }
  // Con «Sin cupo» en la fila, el botón no puede seguir vivo por los lugares marcados (Codex r2 #8).
  const listo = !!elegida && cupoDeLaClase(elegida, reservation.id, layout) >= personas && (!conMapa || marcados.length === personas)
  const confirmar = () => {
    if (!listo) return
    // La llave se arma ANTES del candado y nunca truena (sin `randomUUID`, `getRandomValues`): un fallo aquí no deja el botón muerto
    // (Codex r12 #8).
    const lugares = conMapa ? marcados : []
    const firma = JSON.stringify([reservation.id, sessionId, horaVista, [...lugares].sort()])
    if (llave.current?.firma !== firma) llave.current = { firma, llave: llaveNueva() }
    if (enviando.current) return
    enviando.current = true
    const cuerpo = {
      classSessionId: sessionId!,
      spotIds: conMapa ? lugares : undefined,
      expectedStartsAt: horaVista,
      changeKey: llave.current.llave,
    }
    mutation.mutate({ reservationId: reservation.id, cuerpo }, alContestar)
  }

  return (
    <FullScreenModal
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={t('detail.changeClass.title')}
      contentClassName="bg-muted/30"
      actions={
        <Button onClick={confirmar} disabled={!listo || mutation.isPending} data-tour="reservation-change-class-confirm">
          {mutation.isPending ? t('detail.changeClass.saving') : t('detail.changeClass.confirm')}
        </Button>
      }
    >
      <div className="mx-auto max-w-2xl space-y-6 p-6">
        <section className="space-y-3 rounded-2xl border border-border/50 bg-card p-6">
          <h3 className="font-semibold">{t('detail.changeClass.pickClass')}</h3>
          <p className="text-sm text-muted-foreground">
            {t('detail.changeClass.current', { when: `${formatDate(reservation.startsAt)} · ${formatTime(reservation.startsAt)}` })}
          </p>
          {/* Antes de elegir: qué hace el cambio (cancela y crea la nueva, sin multa). Abajo de una lista larga nadie lo leía. */}
          <p className="text-xs text-muted-foreground">{t('detail.changeClass.noNotice')}</p>
          {sessionsQuery.isLoading ? (
            <div className="h-24 animate-pulse rounded-lg bg-muted" />
          ) : sessionsQuery.isError ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-input p-3 text-sm">
              <span>{t('detail.changeClass.loadError')}</span>
              <Button variant="outline" size="sm" onClick={() => sessionsQuery.refetch()}>
                {t('detail.changeClass.retry')}
              </Button>
            </div>
          ) : sessions.length === 0 ? (
            <p className="rounded-lg border border-input p-3 text-sm text-muted-foreground">
              {t('detail.changeClass.empty', { product: productName })}
            </p>
          ) : (
            <div className="space-y-2" role="radiogroup">
              {sessions.map(s => {
                const cupo = cupoDeLaClase(s, reservation.id, layout)
                const llena = cupo < personas
                const coach = s.assignedStaff ? `${s.assignedStaff.firstName} ${s.assignedStaff.lastName}`.trim() : null
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={s.id === sessionId}
                    disabled={llena}
                    onClick={() => elegirClase(s)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-input p-3 text-left hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50',
                      s.id === sessionId && 'border-primary bg-primary/5',
                    )}
                  >
                    <span>
                      <span className="block font-medium">
                        {formatDate(s.startsAt)} · {formatTime(s.startsAt)}–{formatTime(s.endsAt)}
                      </span>
                      {coach && (
                        <span className="block text-xs text-muted-foreground">{t('detail.changeClass.coach', { name: coach })}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {llena ? t('detail.changeClass.full') : t('detail.changeClass.spotsLeft', { count: cupo })}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        {conMapa && elegida && layout && (
          <section className="space-y-3 rounded-2xl border border-border/50 bg-card p-6">
            <h3 className="font-semibold">{t('detail.changeClass.pickSpots', { count: personas })}</h3>
            <p className="text-sm text-muted-foreground">{t('detail.changeClass.spotsHint')}</p>
            <div className="mx-auto grid max-w-xs gap-1" style={{ gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))` }}>
              {Array.from({ length: layout.rows }).map((_, row) =>
                Array.from({ length: layout.cols }).map((_, col) => {
                  const spot = layout.spots.find(x => x.row === row && x.col === col)
                  if (!spot || !spot.enabled) return <div key={`${row}-${col}`} aria-hidden className="aspect-square" />
                  const ocupado = ocupados.has(spot.id)
                  const marcado = marcados.includes(spot.id)
                  return (
                    <button
                      key={spot.id}
                      type="button"
                      aria-pressed={marcado}
                      aria-label={spot.label}
                      disabled={ocupado}
                      onClick={() => tocarLugar(spot.id)}
                      className={cn(
                        'flex aspect-square cursor-pointer items-center justify-center rounded-md border border-input bg-background text-[10px] font-medium tabular-nums disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground',
                        marcado && 'border-primary bg-primary text-primary-foreground',
                      )}
                    >
                      {spot.label}
                    </button>
                  )
                }),
              )}
            </div>
          </section>
        )}
      </div>
    </FullScreenModal>
  )
}
