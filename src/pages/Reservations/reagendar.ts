import { DateTime } from 'luxon'

import type { QueryClient } from '@tanstack/react-query'

import type { RescheduleNotificationChannel, Reservation } from '@/types/reservation'

/**
 * El `<input type="datetime-local">` da la hora del reloj del NEGOCIO sin zona ("2026-11-12T15:00").
 * Se manda como instante UTC, igual que «Crear cita»: sin esto el SERVIDOR la leía en UTC y la cita
 * quedaba 6 h antes en México (encargo e781ce).
 */
export function horaDelNegocioAUtc(local: string, venueTimezone: string): string | null {
  if (!local) return null
  const dt = DateTime.fromISO(local, { zone: venueTimezone })
  if (!dt.isValid) return null
  // naa485b3: una hora que no existe (cambio de horario) Luxon la corre en silencio; nunca se manda otra hora.
  if (horaQueNoExiste(local, venueTimezone)) return null
  return dt.toUTC().toISO()
}

/**
 * `true` si la hora del reloj del negocio no existe porque el reloj se la salta (Tijuana, 14-mar-2027: de 02:00 brinca a
 * 03:00). Se compara la hora de vuelta en la zona con la escrita (hasta el minuto). La que pasa dos veces (otoño) sí existe.
 */
export function horaQueNoExiste(local: string, venueTimezone: string): boolean {
  if (!local) return false
  const dt = DateTime.fromISO(local, { zone: venueTimezone })
  if (!dt.isValid) return false
  return dt.toFormat("yyyy-MM-dd'T'HH:mm") !== local.slice(0, 16)
}

/** Un instante (y, si se piden, esos minutos después), en la hora del reloj del negocio, para el `<input type="datetime-local">`. */
export function horaDelNegocio(instante: string, venueTimezone: string, minutosDespues = 0): string {
  return DateTime.fromISO(instante, { zone: venueTimezone }).plus({ minutes: minutosDespues }).toFormat("yyyy-MM-dd'T'HH:mm")
}

/** Los minutos de un instante a otro, como se ven en el reloj (una «sin cita» empieza con segundos); 0 si falta alguno. */
export function minutosEntre(desde: string | null, hasta: string | null): number {
  const minuto = (instante: string) => Math.floor(Date.parse(instante) / 60_000)
  return desde && hasta ? minuto(hasta) - minuto(desde) : 0
}

/**
 * hz:4088e050:D6: el «no» del SERVIDOR (409 `APPOINTMENT_TIME_CHANGED`) ya trae el horario de hoy: se enseña aunque no se pueda releer. Si
 * la reserva que se ve es más nueva que ese «no», se queda como está.
 */
export function conHorarioDeHoy<R extends Pick<Reservation, 'startsAt' | 'endsAt' | 'duration' | 'updatedAt'>>(
  reserva: R,
  hoy: Pick<Reservation, 'startsAt' | 'endsAt' | 'updatedAt'> | undefined,
): R {
  if (!hoy || hoy.updatedAt < reserva.updatedAt) return reserva
  const { startsAt, endsAt, updatedAt } = hoy
  return { ...reserva, startsAt, endsAt, updatedAt, duration: minutosEntre(startsAt, endsAt) }
}

/**
 * Pone en la ficha el horario de hoy. Antes suelta la consulta que ya había salido: trae la hora de antes y la regresaría al terminar. Y la
 * vuelve a pedir: si la ficha se estaba abriendo por primera vez, sin eso se quedaría vacía.
 */
export async function ponerHorarioDeHoy(
  queryClient: QueryClient,
  venueId: string | undefined,
  reservationId: string | undefined,
  hoy: Parameters<typeof conHorarioDeHoy>[1],
) {
  const queryKey = ['reservation', venueId, reservationId]
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData<Reservation>(queryKey, prev => prev && conHorarioDeHoy(prev, hoy))
  void queryClient.invalidateQueries({ queryKey })
}

/** «push» no le llega al cliente (no tiene app con avisos): no se ofrece. */
export const CANALES_DE_AVISO = ['whatsapp', 'email', 'none'] as const satisfies readonly RescheduleNotificationChannel[]

type Contacto = {
  customer: { phone: string | null; email: string | null } | null
  guestPhone: string | null
  guestEmail: string | null
}

/** Lo que viene marcado: el canal por el que de verdad le llega al cliente. */
export function avisoPorOmision(r: Contacto): RescheduleNotificationChannel {
  if (r.customer?.phone || r.guestPhone) return 'whatsapp'
  if (r.customer?.email || r.guestEmail) return 'email'
  return 'none'
}

/**
 * hz:ea4f509b:D2 (Codex r13 #3): el aviso «No supimos si el cambio quedó» de UNA reserva vive en la caché por folio, no en la ventana
 * ni en la ficha: si RECEPCIÓN sale y vuelve a esa reserva antes de que venza el envío, la ficha nueva lo lee igual. Otra reserva no.
 */
export const claveDeDuda = (venueId: string | undefined, reservationId: string | undefined) =>
  ['reservation-duda', venueId, reservationId] as const

/**
 * Codex r14 #2 y r15 #2: si después del envío la ficha de ese folio ya supo por el SERVIDOR que la reserva está cancelada (estado final:
 * si el cambio quedó, ya se ve «Esta reserva se cambió…»; si alguien la canceló, el cambio ya no puede pasar), la duda de ese envío ya
 * no aplica y no se borra lo que la ficha ya enseña. Una ficha que todavía dice la de antes (confirmada) sí se relee desde cero.
 */
export function dudaYaResuelta(queryClient: QueryClient, venueId: string | undefined, reservationId: string, enviadoEn?: number) {
  const ficha = queryClient.getQueryState<Reservation>(['reservation', venueId, reservationId])
  return enviadoEn !== undefined && ficha?.data?.status === 'CANCELLED' && ficha.dataUpdatedAt >= enviadoEn
}
