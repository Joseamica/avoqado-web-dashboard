import type { TFunction } from 'i18next'
import type { ClassAccess, ClassSession, ClassSessionPerson } from '@/services/classSession.service'
import { nombreCompleto } from '@/lib/nombreCompleto'
import { Currency } from '@/utils/currency'
import { exportToExcel } from '@/utils/export'

/** Con qué entró una persona a su clase, en palabras (hz:99e19f75:D14). `t` es del espacio `reservations`. */
export function textoDeAccess(t: TFunction, access: ClassAccess, partySize: number): string {
  switch (access.kind) {
    case 'PASS':
      return access.provider === 'WELLHUB' ? 'Wellhub' : 'TotalPass'
    case 'CREDIT_PACK':
      return access.coveredSeats < partySize
        ? t('classSession.access.packPartial', { pack: access.packName, covered: access.coveredSeats, total: partySize })
        : access.packName
    case 'ONLINE_PAYMENT':
      return t('classSession.access.ONLINE_PAYMENT', { amount: Currency(access.amount) })
    default:
      return t(`classSession.access.${access.kind}`)
  }
}

export const nombreDe = (t: TFunction, p: Pick<ClassSessionPerson, 'customer' | 'guestName'>) =>
  nombreCompleto(p.customer) || p.guestName || t('unnamedGuest')

/** Baja en Excel la lista de ESA clase: las mismas personas y palabras que se ven en la ventana. `faltan` = las que no llegaron del servidor. */
export function descargarLista(
  t: TFunction,
  session: ClassSession,
  personas: ClassSessionPerson[],
  faltan: number,
  { formatDate, formatTime }: { formatDate: (d: string) => string; formatTime: (d: string) => string },
) {
  const col = (c: string) => t(`classSession.file.${c}`)
  const filas = personas.map(p => ({
    [col('class')]: session.product.name,
    [col('date')]: formatDate(session.startsAt),
    [col('time')]: formatTime(session.startsAt),
    [col('instructor')]: nombreCompleto(session.assignedStaff),
    [col('person')]: nombreDe(t, p),
    [col('phone')]: p.guestPhone || p.customer?.phone || '',
    [col('seats')]: p.partySize,
    [col('status')]: t(`status.${p.status}`),
    [col('arrivedAt')]: p.checkedInAt ? formatTime(p.checkedInAt) : '',
    [col('access')]: p.access ? textoDeAccess(t, p.access, p.partySize) : '',
    [col('code')]: p.confirmationCode,
  }))
  // Nunca un archivo incompleto que parezca completo.
  if (faltan > 0) filas.push({ [col('class')]: t('classSession.file.missing', { count: faltan }) } as (typeof filas)[number])
  const nombre = `${session.product.name} ${session.startsAt.slice(0, 10)}`.replace(/[\\/:*?"<>|]/g, '-')
  return exportToExcel(filas, nombre, t('classSession.attendees'))
}
