import { useTranslation } from 'react-i18next'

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
import { useVenueDateTime } from '@/utils/datetime'

/** Lo que manda el SERVIDOR en el 409 `LUGARES_RESERVADOS`: `total` son todas; `reservas`, las primeras por fecha. */
export type LugaresReservados = {
  total: number
  reservas: Array<{ id: string; nombre: string | null; lugares: string[]; startsAt: string }>
}

export function lugaresReservadosDe(error: unknown): LugaresReservados | null {
  const data = (error as { response?: { data?: { code?: unknown; details?: LugaresReservados } } } | null | undefined)?.response?.data
  return data?.code === 'LUGARES_RESERVADOS' && Array.isArray(data.details?.reservas) ? data.details : null
}

/** Quitar del mapa un lugar que alguien ya reservó: se dice de quién es antes de guardar (hz:3558a552:D6). */
export function LugaresReservadosDialog({
  reservados,
  onVolver,
  onGuardar,
}: {
  reservados: LugaresReservados | null
  onVolver: () => void
  onGuardar: () => void
}) {
  const { t } = useTranslation('menu')
  const { formatDateTime } = useVenueDateTime()
  if (!reservados) return null
  const { total, reservas } = reservados
  return (
    <AlertDialog open onOpenChange={abierto => !abierto && onVolver()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('layout.reservedSpots.title', { count: total })}</AlertDialogTitle>
          <AlertDialogDescription>{t('layout.reservedSpots.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="max-h-60 divide-y divide-border overflow-y-auto text-sm" tabIndex={0}>
          {reservas.map(r => (
            <li key={r.id} className="py-2">
              <p className="break-words font-medium">{r.nombre ?? t('layout.reservedSpots.noName')}</p>
              <p className="text-muted-foreground">
                {t('layout.reservedSpots.spot', { count: r.lugares.length, spots: r.lugares.join(', ') })} · {formatDateTime(r.startsAt)}
              </p>
            </li>
          ))}
        </ul>
        {total > reservas.length && (
          <p className="text-sm text-muted-foreground">{t('layout.reservedSpots.more', { count: total - reservas.length })}</p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t('layout.reservedSpots.back')}</AlertDialogCancel>
          <AlertDialogAction onClick={onGuardar}>{t('layout.reservedSpots.saveAnyway')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
