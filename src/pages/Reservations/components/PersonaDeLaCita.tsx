import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { AvisoDeCarga } from '@/components/AvisoDeCarga'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { NoCerrarMientras } from '@/components/ui/no-cerrar-mientras'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { esRespuestaDudosa } from '@/lib/respuestaDudosa'
import reservationService from '@/services/reservation.service'
import teamService from '@/services/team.service'

import { buildStaffSelectionOptions, isStaffAwareSettings, type StaffSelectionOption } from '../create-reservation-staff'

interface Cita {
  id: string
  productId: string | null
}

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
  prendiendo,
  alGuardar,
}: {
  venueId: string
  cita: Cita
  cliente: string
  persona: { id: string; nombre: string } | null
  puedeCambiar: boolean
  /** Se está por prender «Personal disponible»: ya cuenta quién hace cada servicio. */
  prendiendo?: boolean
  alGuardar?: (persona: { id: string; nombre: string }) => void
}) {
  const { t } = useTranslation('reservations')
  const [abierta, setAbierta] = useState(false)
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span className={persona ? undefined : 'text-yellow-700 dark:text-yellow-300'}>{persona?.nombre ?? t('noStaff')}</span>
      {puedeCambiar && (
        <Button
          type="button"
          variant="link"
          className="h-6 p-0 text-xs underline"
          onClick={() => setAbierta(true)}
          aria-label={t(persona ? 'person.changeFor' : 'person.chooseFor', { name: cliente })}
        >
          {t(persona ? 'person.change' : 'person.choose')}
        </Button>
      )}
      {abierta && (
        <ElegirPersona
          venueId={venueId}
          cita={cita}
          cliente={cliente}
          deAhora={persona?.id ?? ''}
          prendiendo={prendiendo}
          alGuardar={alGuardar}
          onClose={() => setAbierta(false)}
        />
      )}
    </span>
  )
}

function ElegirPersona({
  venueId,
  cita,
  cliente,
  deAhora,
  prendiendo = false,
  alGuardar,
  onClose,
}: {
  venueId: string
  cita: Cita
  cliente: string
  deAhora: string
  prendiendo?: boolean
  alGuardar?: (persona: { id: string; nombre: string }) => void
  onClose: () => void
}) {
  const { t } = useTranslation('reservations')
  const { t: tCommon } = useTranslation()
  const { toast } = useToast()
  const queryClient = useQueryClient()
  const campo = useId()
  const [elegida, setElegida] = useState(deAhora)
  const enviando = useRef(false) // dos toques seguidos llegan antes de que el botón se apague

  const equipo = useQuery({
    queryKey: ['team', venueId, 'active'],
    queryFn: () => teamService.getTeamMembers(venueId, 1, 100),
    staleTime: 60_000,
  })
  const ajustes = useQuery({
    queryKey: ['reservation-settings', venueId],
    queryFn: () => reservationService.getSettings(venueId),
    staleTime: 60_000,
  })
  // Quién hace el servicio sólo cuenta donde se agenda por profesionista; en los demás, como al crear la cita, puede cualquiera.
  const porProfesionista =
    prendiendo ||
    (!!ajustes.data &&
      isStaffAwareSettings({
        capacityMode: ajustes.data.scheduling.capacityMode,
        showStaffPicker: ajustes.data.publicBooking.showStaffPicker,
      }))
  const hacen = useQuery({
    queryKey: ['reservation-product-staff', venueId, cita.productId],
    queryFn: () => reservationService.getProductStaff(venueId, cita.productId!),
    enabled: porProfesionista && !!cita.productId,
    staleTime: 60_000,
  })
  const opciones = buildStaffSelectionOptions({ members: equipo.data?.data ?? [], mapping: porProfesionista ? hacen.data : undefined })
  const nadie = !!equipo.data && opciones.every(o => o.disabled)
  const cargando = equipo.isLoading || ajustes.isLoading || hacen.isLoading

  const guardar = useMutation({
    mutationFn: (assignedStaffId: string) => reservationService.updateReservation(venueId, cita.id, { assignedStaffId }),
    networkMode: 'always', // sin red falla y lo dice, en vez de quedarse en «Guardando…»
    onSuccess: (_, staffId) => {
      const nombre = nombreDe(opciones.find(o => o.staffId === staffId) ?? { staffId })
      toast({ title: t('person.success', { staff: nombre, name: cliente }) })
      alGuardar?.({ id: staffId, nombre })
      onClose()
    },
    onError: (error: any) => {
      // Repetirlo no hace daño (queda la misma persona): se dice que no se supo y la cita se vuelve a leer.
      if (esRespuestaDudosa(error)) {
        toast({ title: t('person.unknownOutcome'), variant: 'destructive' })
        return onClose()
      }
      // Se queda abierta: el SERVIDOR dice por qué no puede (ya tiene otra cita, no trabaja a esa hora) y se elige a otra.
      toast({ title: error?.response?.data?.message ?? t('toasts.error'), variant: 'destructive' })
    },
    onSettled: () => {
      enviando.current = false
      queryClient.invalidateQueries({ queryKey: ['reservation', venueId, cita.id] })
      queryClient.invalidateQueries({ queryKey: ['reservations', venueId] })
      queryClient.invalidateQueries({ queryKey: ['reservation-calendar', venueId] })
    },
  })

  return (
    <Dialog open onOpenChange={abierto => !abierto && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <NoCerrarMientras guarda={guardar.isPending} />
        <DialogHeader>
          <DialogTitle>{t('person.title', { name: cliente })}</DialogTitle>
          <DialogDescription>{t('person.description')}</DialogDescription>
        </DialogHeader>
        {cargando ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-2">
            <AvisoDeCarga query={equipo} hayDatos={equipo.data !== undefined} />
            {equipo.data && (
              <>
                <Label htmlFor={campo}>{t('form.fields.staff')}</Label>
                <Select value={elegida} onValueChange={setElegida} disabled={guardar.isPending}>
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
                {nadie && <p className="text-xs text-destructive">{t('form.staffMappingRequired')}</p>}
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
              if (enviando.current) return
              enviando.current = true
              guardar.mutate(elegida)
            }}
            disabled={guardar.isPending || !elegida || elegida === deAhora}
          >
            {guardar.isPending ? t('detail.changeClass.saving') : tCommon('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
