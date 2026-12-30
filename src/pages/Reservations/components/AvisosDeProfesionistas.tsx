import { AlertTriangle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { CitasSinNadie } from '@/types/reservation'
import { useVenueDateTime } from '@/utils/datetime'

import { PersonaDeLaCita } from './PersonaDeLaCita'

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
export function AvisoDeCitasSinNadie({ venueId, citas, puedeAsignar }: { venueId: string; citas: CitasSinNadie; puedeAsignar: boolean }) {
  const { t } = useTranslation('reservations')
  const { formatDate, formatTime } = useVenueDateTime()
  const [puestas, setPuestas] = useState<Record<string, { id: string; nombre: string }>>({})
  const faltan = citas.reservations.filter(c => !puestas[c.id]).length
  const lasDemas = citas.total - citas.reservations.length
  return (
    <Aviso
      role="alert"
      titulo={
        faltan > 0
          ? t('settings.staffing.appointmentsWithoutStaff', { count: faltan + lasDemas })
          : t(lasDemas > 0 ? 'settings.staffing.appointmentsNextBatch' : 'settings.staffing.appointmentsReady')
      }
    >
      <ul className="max-h-80 divide-y divide-amber-500/30 overflow-y-auto">
        {citas.reservations.map(c => {
          const cliente = c.customerName ?? t('unnamedGuest')
          return (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span>{[`${formatDate(c.startsAt)} ${formatTime(c.startsAt)}`, cliente, c.serviceName].filter(Boolean).join(' · ')}</span>
              {c.status === 'CHECKED_IN' ? (
                <span className="text-xs">{t('settings.staffing.appointmentInProgress')}</span>
              ) : (
                <PersonaDeLaCita
                  venueId={venueId}
                  cita={c}
                  cliente={cliente}
                  persona={puestas[c.id] ?? null}
                  puedeCambiar={puedeAsignar}
                  prendiendo
                  alGuardar={persona => setPuestas(antes => ({ ...antes, [c.id]: persona }))}
                />
              )}
            </li>
          )
        })}
      </ul>
    </Aviso>
  )
}
