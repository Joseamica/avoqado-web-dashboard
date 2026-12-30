import { useQueries, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { BotonReintentar } from '@/components/AvisoDeCarga'
import { falloDeCarga } from '@/lib/falloDeCarga'
import type { CitasSinNadie } from '@/types/reservation'
import { useVenueDateTime } from '@/utils/datetime'

import { citaDeAhora, PersonaDeLaCita, nombreDelCliente } from './PersonaDeLaCita'

function Aviso({ role, titulo, children }: { role: 'status' | 'alert'; titulo: string; children?: ReactNode }) {
  return (
    <div
      role={role}
      className="space-y-3 rounded-md border border-amber-500/40 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-950/40"
    >
      <p className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>{titulo}</span>
      </p>
      {children}
    </div>
  )
}

/** hz:15ec4b14:D14: agendando por profesionista, un servicio que nadie atiende no ofrece horas en línea, y el SERVIDOR no deja prenderlo así. */
export function AvisoDeServiciosSinNadie({ servicios }: { servicios: Array<{ id: string; name: string }> }) {
  const { t } = useTranslation('reservations')
  const services = servicios
    .slice(0, 5)
    .map(s => s.name)
    .join(', ')
  const demas = servicios.length - 5
  return (
    <Aviso
      role="status"
      titulo={
        demas > 0
          ? t('settings.staffing.servicesWithoutStaffMore', { services, count: demas })
          : t('settings.staffing.servicesWithoutStaff', { services })
      }
    />
  )
}

/** Las citas próximas sin nadie que frenaron el último «Guardar»: aquí mismo se les pone a alguien, sin perder lo que no se ha guardado. */
export function AvisoDeCitasSinNadie({
  venueId,
  citas,
  desde,
  puedeAsignar,
}: {
  venueId: string
  citas: CitasSinNadie
  /** Cuándo lo dijo el SERVIDOR: lo leído después (al abrir «Asignar») manda sobre esta lista. */
  desde: number
  puedeAsignar: boolean
}) {
  const { t } = useTranslation('reservations')
  const { formatDate, formatTime } = useVenueDateTime()
  const queryClient = useQueryClient()
  const leidas = useQueries({
    queries: citas.reservations.map(c => ({
      ...citaDeAhora(venueId, c.id),
      enabled: (q: { state: { dataUpdatedAt: number } }) => q.state.dataUpdatedAt > desde,
      gcTime: Infinity, // la lista sigue diciendo lo que contestó el SERVIDOR: lo leído después no se puede olvidar antes que ella
      notifyOnChangeProps: 'all' as const, // la marca de «vieja» no es parte del resultado: se repinta cuando empieza o termina de releerse
    })),
  })
  const filas = citas.reservations.map((c, i) => {
    const ahora = leidas[i].dataUpdatedAt > desde ? leidas[i].data : undefined
    const persona = ahora?.assignedStaff ?? null
    // Marcada como vieja (se perdió la respuesta, o falló releerla) hasta que llega una lectura buena: ni la fila ni el encabezado afirman lo de antes.
    const sinSaber = !!ahora && !!queryClient.getQueryState(citaDeAhora(venueId, c.id).queryKey)?.isInvalidated
    const enDuda =
      sinSaber &&
      (falloDeCarga(leidas[i]) ? (
        <span className="flex flex-wrap items-center gap-2 text-xs">
          {t('settings.staffing.appointmentUnknown')}
          <BotonReintentar query={leidas[i]} />
        </span>
      ) : (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ))
    const serviceName = ahora?.services?.map(s => s.name).join(' + ') || c.serviceName // pudo cambiar de servicio mientras tanto
    return {
      ...c,
      startsAt: ahora?.startsAt ?? c.startsAt,
      status: ahora?.status ?? c.status,
      customerName: ahora ? nombreDelCliente(ahora) : c.customerName,
      serviceName,
      persona,
      sinSaber,
      enDuda,
    }
  })
  const faltan = filas.filter(c => !c.persona && !c.sinSaber && ['PENDING', 'CONFIRMED', 'CHECKED_IN'].includes(c.status)).length
  const lasDemas = citas.total - citas.reservations.length
  return (
    <Aviso
      role="alert"
      titulo={
        faltan > 0
          ? t(puedeAsignar ? 'settings.staffing.appointmentsWithoutStaff' : 'settings.staffing.appointmentsWithoutStaffNoAccess', {
              count: faltan + lasDemas,
            })
          : t(
              filas.some(c => c.sinSaber)
                ? 'settings.staffing.appointmentsUnknown'
                : lasDemas > 0
                  ? 'settings.staffing.appointmentsNextBatch'
                  : 'settings.staffing.appointmentsReady',
            )
      }
    >
      <ul className="max-h-80 divide-y divide-amber-500/30 overflow-y-auto">
        {filas.map(c => {
          const cliente = c.customerName || t('unnamedGuest')
          return (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span>{[`${formatDate(c.startsAt)} ${formatTime(c.startsAt)}`, cliente, c.serviceName].filter(Boolean).join(' · ')}</span>
              {!['PENDING', 'CONFIRMED'].includes(c.status) ? (
                <span className="text-xs">
                  {c.status === 'CHECKED_IN' ? t('settings.staffing.appointmentInProgress') : t(`status.${c.status}`)}
                </span>
              ) : (
                <PersonaDeLaCita
                  venueId={venueId}
                  cita={c}
                  cliente={cliente}
                  persona={c.persona && { id: c.persona.id, nombre: [c.persona.firstName, c.persona.lastName].filter(Boolean).join(' ') }}
                  puedeCambiar={puedeAsignar}
                  prendiendo
                  enDuda={c.enDuda}
                />
              )}
            </li>
          )
        })}
      </ul>
    </Aviso>
  )
}
