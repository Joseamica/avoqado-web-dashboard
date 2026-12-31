import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { type ReactNode, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAccess } from '@/hooks/use-access'
import { useToast } from '@/hooks/use-toast'
import { falloDeCarga } from '@/lib/falloDeCarga'
import { nombreCompleto } from '@/lib/nombreCompleto'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import { equipoCompleto } from '@/pages/Attendance/equipo'
import reservationService from '@/services/reservation.service'
import { Currency } from '@/utils/currency'
import { useVenueDateTime } from '@/utils/datetime'

import type { Reservation, ReservationSettings } from '@/types/reservation'
import {
  buildStaffSelectionOptions,
  getReservationConflictCode,
  isStaffAwareSettings,
  type StaffSelectionOption,
} from '../create-reservation-staff'

/** Asignar pide editar la cita y leer al equipo. Quién hace cada servicio pide además ver el menú, sólo donde se agenda por profesionista. */
export const puedeAsignarPersona = (can: (permiso: string) => boolean, porProfesionista = false) =>
  ['reservations:update', 'teams:read', ...(porProfesionista ? ['menu:read'] : [])].every(p => can(p))

const ajustesDeCitas = (venueId: string) => ({
  queryKey: ['reservation-settings', venueId],
  queryFn: () => reservationService.getSettings(venueId),
  staleTime: 60_000,
})

const agendaPorProfesionista = (ajustes: ReservationSettings) =>
  isStaffAwareSettings({ capacityMode: ajustes.scheduling.capacityMode, showStaffPicker: ajustes.publicBooking.showStaffPicker })

/** Para la ficha de una cita. Los ajustes sólo se leen por quien no puede ver el menú: es al único al que le cambian la respuesta. */
export function usePuedeAsignarPersona(venueId: string | null | undefined): boolean {
  const { can } = useAccess()
  const sinMenu = puedeAsignarPersona(can) && !can('menu:read')
  const ajustes = useQuery({ ...ajustesDeCitas(venueId!), enabled: sinMenu && !!venueId })
  return puedeAsignarPersona(can) && (!sinMenu || (!!ajustes.data && !agendaPorProfesionista(ajustes.data)))
}

const serviciosDe = (cita: Reservation) => (cita.productIds?.length ? cita.productIds : cita.productId ? [cita.productId] : [])

/** hz:db4e970e:D1: ya llegó (o ya se completó): no se agenda a nadie, se corrige quién la atendió. */
export const citaYaAtendida = (cita: Pick<Reservation, 'status'>) => ['CHECKED_IN', 'COMPLETED'].includes(cita.status)

/** La cita como está ahora; la misma llave que su ficha. */
export const citaDeAhora = (venueId: string, id: string) => ({
  queryKey: ['reservation', venueId, id],
  queryFn: () => reservationService.getReservation(venueId, id),
})

/** Como lo dice la ficha de la cita. */
export const nombreDelCliente = (cita: Reservation) => nombreCompleto(cita.customer) || cita.guestName

const nombreDe = (p: Pick<StaffSelectionOption, 'firstName' | 'lastName' | 'staffId'>) =>
  [p.firstName, p.lastName].filter(Boolean).join(' ') || p.staffId

/**
 * hz:15ec4b14:D14: quién atiende una cita y, con permiso, «Asignar» o «Cambiar» a su misma hora. En la ficha de la cita y en Ajustes, donde
 * prender «Personal disponible» pide que ninguna cita próxima se quede sin nadie.
 */
export function PersonaDeLaCita({
  venueId,
  cita,
  cliente,
  persona,
  puedeCambiar,
  yaLlego = false,
  prendiendo,
  enDuda,
}: {
  venueId: string
  cita: { id: string }
  cliente: string
  persona: { id: string; nombre: string } | null
  puedeCambiar: boolean
  yaLlego?: boolean
  /** Se está por prender «Personal disponible»: ya cuenta quién hace cada servicio. */
  prendiendo?: boolean
  /** No se sabe quién la atiende (se está releyendo, o no se pudo): va en lugar del nombre y del botón. La ventana abierta no se cierra por eso. */
  enDuda?: ReactNode
}) {
  const { t } = useTranslation('reservations')
  const [abierta, setAbierta] = useState(false)
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {enDuda || <span className={persona ? undefined : 'text-yellow-700 dark:text-yellow-300'}>{persona?.nombre ?? t('noStaff')}</span>}
      {puedeCambiar && !enDuda && (
        <Button
          type="button"
          variant="link"
          className="h-6 p-0 text-xs underline"
          onClick={() => setAbierta(true)}
          aria-label={t(yaLlego ? 'person.changeAttendedFor' : persona ? 'person.changeFor' : 'person.chooseFor', { name: cliente })}
        >
          {t(persona ? 'person.change' : 'person.choose')}
        </Button>
      )}
      {abierta && (
        <ElegirPersona
          venueId={venueId}
          citaId={cita.id}
          cliente={cliente}
          llegada={yaLlego}
          prendiendo={prendiendo}
          onClose={() => setAbierta(false)}
        />
      )}
    </span>
  )
}

function ElegirPersona({
  venueId,
  citaId,
  cliente,
  llegada,
  prendiendo = false,
  onClose,
}: {
  venueId: string
  citaId: string
  cliente: string
  llegada: boolean
  prendiendo?: boolean
  onClose: () => void
}) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const { formatDate, formatTime } = useVenueDateTime()
  const queryClient = useQueryClient()
  const campo = useId()
  // Con la cita que se veía al empezar a elegir: la lista se relee sola, y mandar lo último leído pisaba a quien otra persona acababa de poner.
  const [marcada, setMarcada] = useState<{ staffId: string; vista: Reservation }>()
  const enviando = useRef(false) // dos toques seguidos llegan antes de que el botón se apague

  // Se lee al abrir: mientras la lista estaba a la vista, otra persona pudo moverla o ponerle a alguien.
  const cita = useQuery({ ...citaDeAhora(venueId, citaId), refetchOnMount: 'always' })
  const deQuien = cita.data ? nombreDelCliente(cita.data) || t('unnamedGuest') : cliente // la lista de Ajustes pudo salir antes de que lo corrigieran
  const deAhora = cita.data?.assignedStaffId ?? ''
  const elegida = marcada?.staffId ?? deAhora
  const equipo = useQuery({ ...equipoCompleto(venueId), staleTime: 60_000 })
  const ajustes = useQuery(ajustesDeCitas(venueId))
  const yaLlego = cita.data ? citaYaAtendida(cita.data) : llegada
  const cuenta = yaLlego ? cita.data?.unpaidOrder : null
  const fija = yaLlego ? cita.data?.staffLocked : null
  // Quién hace el servicio sólo cuenta donde se agenda por profesionista; en los demás, como al crear la cita, puede cualquiera. Y si ya la
  // atendieron, fue quien fue.
  const porProfesionista = !yaLlego && (prendiendo || (!!ajustes.data && agendaPorProfesionista(ajustes.data)))
  const servicios = cita.data ? serviciosDe(cita.data) : []
  const hacen = useQueries({
    queries: servicios.map(id => ({
      // Con su propia llave: en Ajustes, «Profesionistas por servicio» lee lo mismo, y releerlo desde aquí le borraba lo que llevaba sin guardar.
      queryKey: ['reservation-product-staff', venueId, id, 'al-asignar'],
      // La lectura se cancela al cerrar: si no, al volver a abrir se usaba la de antes, sin lo que la dueña acababa de guardar.
      queryFn: ({ signal }: { signal: AbortSignal }) => reservationService.getProductStaff(venueId, id, { signal }),
      enabled: porProfesionista,
      refetchOnMount: 'always' as const,
    })),
  })
  // Quien la atiende hace TODOS sus servicios, menos los que ya no piden profesionista: uno apagado no sale en «Profesionistas por servicio».
  const listas = porProfesionista ? hacen.flatMap(h => (h.data && h.data.requiresStaff !== false ? [h.data] : [])) : []
  const mapping = listas.length
    ? { ...listas[0], staff: listas[0].staff.filter(p => listas.every(l => l.staff.some(otra => otra.staffId === p.staffId))) }
    : undefined
  const opciones = buildStaffSelectionOptions({ members: equipo.data?.data ?? [], mapping })
  const nadie = !!equipo.data && opciones.every(o => o.disabled)
  const cadaUnoTieneAAlguien = listas.length > 1 && listas.every(l => l.staff.length > 0) // pero nadie hace todos
  const yaNoPuede = opciones.some(o => o.staffId === elegida && o.disabled)
  const lecturas = [cita, equipo, ajustes, ...hacen]
  const fallo = lecturas.find(falloDeCarga)
  // Sin el dato, sigue cargando: sin saber quién hace el servicio ofrecería a cualquiera.
  const faltaUna = [cita, equipo, ajustes, ...(porProfesionista ? hacen : [])].some(q => !q.data)
  const cargando = !fallo && (faltaUna || (!marcada && [cita, ...hacen].some(q => q.isFetching)))

  // Marca lo leído como viejo y lo vuelve a pedir: hasta que llegue una lectura buena, la lista no afirma quién la atiende.
  const releerla = () => void queryClient.invalidateQueries({ queryKey: ['reservation', venueId, citaId] })

  const guardar = useMutation({
    // Con lo que se vio al elegir: si alguien la movió, le cambió el servicio o ya le puso a otra persona, el SERVIDOR lo dice en vez de pisarlo.
    mutationFn: ({ staffId, vista }: { staffId: string; vista: Reservation }) =>
      reservationService.updateReservation(venueId, citaId, {
        assignedStaffId: staffId,
        expectedStartsAt: vista.startsAt,
        expectedStaffId: vista.assignedStaffId,
        expectedProductIds: serviciosDe(vista),
      }),
    networkMode: 'always', // sin red falla y lo dice, en vez de quedarse en «Guardando…»
    onSuccess: (_, { staffId }) => {
      const quien = opciones.find(o => o.staffId === staffId)!
      releerla() // antes de escribir lo que se guardó, que sí se sabe: escribirlo quita la marca
      queryClient.setQueryData<Reservation>(
        ['reservation', venueId, citaId],
        antes =>
          antes && {
            ...antes,
            assignedStaffId: staffId,
            assignedStaff: { id: staffId, firstName: quien.firstName ?? '', lastName: quien.lastName ?? '' },
          },
      )
      if (cuenta) void queryClient.invalidateQueries({ queryKey: ['order', venueId, cuenta.id] })
      toast({ title: t(yaLlego ? 'person.successAttended' : 'person.success', { staff: nombreDe(quien), name: deQuien }) })
      onClose()
    },
    onError: (error: any) => {
      releerla()
      // Repetirlo no hace daño (queda la misma persona): se dice que no se supo y la cita se vuelve a leer.
      if (esRespuestaDudosa(error)) {
        toast({ title: t('person.unknownOutcome'), variant: 'destructive' })
        return onClose()
      }
      // Se queda abierta: el SERVIDOR dice por qué no puede (ya tiene otra cita, alguien acaba de cambiarla) y se elige a otra.
      toast({ title: error?.response?.data?.message ?? t('toasts.error'), variant: 'destructive' })
      if (getReservationConflictCode(error) === 'APPOINTMENT_CHANGED') setMarcada(undefined) // enseña cómo quedó
    },
    onSettled: () => {
      enviando.current = false
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
      queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
    },
  })

  return (
    <Dialog open onOpenChange={abierto => !abierto && onClose()}>
      <DialogContent hasTitle className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <NoCerrarMientras guarda={guardar.isPending} />
        <DialogHeader>
          <DialogTitle>{t(yaLlego ? 'person.titleAttended' : 'person.title', { name: deQuien })}</DialogTitle>
          <DialogDescription>{t(yaLlego ? 'person.descriptionAttended' : 'person.description')}</DialogDescription>
        </DialogHeader>
        {cargando ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-2">
            <AvisoDeCarga query={fallo ?? null} hayDatos={false} />
            {!fallo && cita.data && (
              <>
                <p className="text-sm text-muted-foreground">
                  {[
                    `${formatDate(cita.data.startsAt)} ${formatTime(cita.data.startsAt)}`,
                    ...(cita.data.services ?? []).map(s => s.name),
                  ].join(' · ')}
                </p>
                <Label htmlFor={campo}>{t('form.fields.staff')}</Label>
                <Select
                  value={elegida}
                  onValueChange={staffId => setMarcada({ staffId, vista: marcada?.vista ?? cita.data })}
                  disabled={guardar.isPending}
                >
                  <SelectTrigger id={campo} aria-label={t('form.fields.staff')}>
                    <SelectValue placeholder={t('form.selectStaff')} />
                  </SelectTrigger>
                  <SelectContent>
                    {opciones.map(o => (
                      <SelectItem key={o.staffId} value={o.staffId} disabled={o.disabled}>
                        {o.disabled ? `${nombreDe(o)} · ${t('person.notEligible')}` : nombreDe(o)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fija && <p className="text-sm text-destructive">{t(`person.locked.${fija.code}`, { folio: fija.orderNumber })}</p>}
                {cuenta && !fija && (
                  <div className="space-y-1 text-sm text-muted-foreground">
                    <p>{t('person.orderMoves', { folio: cuenta.orderNumber })}</p>
                    {!!cuenta.paidCents && cita.data.assignedStaff && (
                      <p>
                        {t('person.paidStays', {
                          amount: Currency(cuenta.paidCents, true),
                          staff: nombreCompleto(cita.data.assignedStaff),
                        })}
                      </p>
                    )}
                  </div>
                )}
                {nadie && (
                  <p className="text-xs text-destructive">
                    {t(cadaUnoTieneAAlguien ? 'person.nobodyDoesAll' : 'form.staffMappingRequired')}
                  </p>
                )}
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={guardar.isPending}>
            {tCommon('cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (enviando.current || !marcada) return
              enviando.current = true
              guardar.mutate(marcada)
            }}
            disabled={guardar.isPending || cargando || !!fallo || !!fija || !marcada || yaNoPuede || elegida === deAhora}
          >
            {guardar.isPending ? t('detail.changeClass.saving') : tCommon('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
