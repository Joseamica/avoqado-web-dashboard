import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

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
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useVenueDateTime } from '@/utils/datetime'

/**
 * Lo que manda el SERVIDOR en el 409 `LUGARES_RESERVADOS`: `total` son todas; `reservas`, las primeras por fecha, o ninguna si esta persona no
 * puede ver reservas. `huella` dice cuáles son: con ella, «Guardar de todas formas» vale sólo para esas.
 */
export type LugaresReservados = {
  total: number
  huella: string
  reservas: Array<{ id: string; nombre: string | null; lugares: string[]; startsAt: string; instructora: string | null }>
}

export function lugaresReservadosDe(error: unknown): LugaresReservados | null {
  const data = (error as { response?: { data?: { code?: unknown; details?: LugaresReservados } } } | null | undefined)?.response?.data
  return data?.code === 'LUGARES_RESERVADOS' && Array.isArray(data.details?.reservas) ? data.details : null
}

/** Quitar del mapa un lugar que alguien ya reservó: se dice de quién es antes de guardar (hz:3558a552:D6). */
export function LugaresReservadosDialog({
  reservados: { total, reservas },
  onVolver,
  onGuardar,
}: {
  reservados: LugaresReservados
  onVolver: () => void
  onGuardar: () => void
}) {
  const { t } = useTranslation('menu')
  const { formatDateTime } = useVenueDateTime()
  const { fullBasePath } = useCurrentVenue()
  return (
    <AlertDialog open onOpenChange={abierto => !abierto && onVolver()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('layout.reservedSpots.title', { count: total })}</AlertDialogTitle>
          <AlertDialogDescription>{t('layout.reservedSpots.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        {reservas.length > 0 && <p className="text-sm">{t('layout.reservedSpots.changeFirst')}</p>}
        {reservas.length === 0 && <p className="text-sm text-muted-foreground">{t('layout.reservedSpots.noPermission')}</p>}
        <ul className="max-h-60 divide-y divide-border overflow-y-auto text-sm" tabIndex={0} hidden={reservas.length === 0}>
          {reservas.map(r => (
            <li key={r.id} className="py-2">
              {/* En otra pestaña: aquí el mapa todavía no se guarda. Allá se le cambia el lugar (hz:02940462:D1). */}
              <Link
                to={`${fullBasePath}/reservations/${r.id}`}
                target="_blank"
                rel="noopener"
                className="block break-words font-medium underline underline-offset-4"
              >
                {r.nombre ?? t('layout.reservedSpots.noName')}
              </Link>
              <p className="text-muted-foreground">
                {t('layout.reservedSpots.spot', { count: r.lugares.length, spots: r.lugares.join(', ') })} · {formatDateTime(r.startsAt)}
                {r.instructora && ` · ${r.instructora}`}
              </p>
            </li>
          ))}
        </ul>
        {reservas.length > 0 && total > reservas.length && (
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
