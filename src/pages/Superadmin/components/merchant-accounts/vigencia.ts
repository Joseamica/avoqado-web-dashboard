import { useVenueDateTime } from '@/utils/datetime'
import { vigente } from './wizardDatos'

type Version = { id: string; effectiveFrom: string; effectiveTo?: string | null; active?: boolean }
export type EstadoDeVersion = 'rige' | 'programada' | 'anterior'

/** Qué es hoy cada versión de un costo, una tarifa o un plazo: la que rige (una por grupo), la que entra otro día, o ninguna.
 *  Las filas llegan como las entrega el SERVIDOR: dentro de cada grupo, de la más nueva a la más vieja. */
export function estadosDeVersiones<T extends Version>(filas: T[], grupo: (fila: T) => string): Map<string, EstadoDeVersion> {
  const ahora = Date.now()
  const grupos = new Map<string, T[]>()
  for (const f of filas) if (f.active !== false) grupos.set(grupo(f), [...(grupos.get(grupo(f)) ?? []), f])
  const rigen = new Set([...grupos.values()].map(g => vigente(g, ahora)?.id))
  // La que termina antes de empezar no va a regir nunca: no se anuncia.
  const programada = (f: T) =>
    f.active !== false && Date.parse(f.effectiveFrom) > ahora && (!f.effectiveTo || f.effectiveTo >= f.effectiveFrom)
  return new Map(filas.map(f => [f.id, rigen.has(f.id) ? 'rige' : programada(f) ? 'programada' : 'anterior']))
}

/** Editar con una fecha posterior es guardar una versión nueva: mover la que hay dejaría sin ninguna los días de en medio. */
export const esVersionNueva = (desde: string, editada: { effectiveFrom: string }) => Date.parse(desde) > Date.parse(editada.effectiveFrom)

/** «Vigente desde» es un día que se elige y se guarda a medianoche UTC (y su fin, 1 ms antes): en la hora del negocio saldría el
 *  día anterior. Lo que se guardó «desde ahora» trae su hora, y ésa sí se lee en la del negocio. */
export function useFechaDeVigencia() {
  const { formatDate, formatCalendarDate } = useVenueDateTime()
  return (iso: string) => (/T(00:00:00\.000|23:59:59\.999)Z$/.test(iso) ? formatCalendarDate(iso) : formatDate(iso))
}
