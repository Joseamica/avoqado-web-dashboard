import { useVenueDateTime } from '@/utils/datetime'
import { fechaDeVigenciaOHoy } from './merchant-setup-panel/fechaDeVigencia'
import { vigente } from './wizardDatos'

type Version = { id: string; effectiveFrom: string; effectiveTo?: string | null; active?: boolean }
export type EstadoDeVersion = 'rige' | 'programada' | 'anterior'

/** Qué es hoy cada versión de un costo, una tarifa o un plazo: la que rige (una por grupo), la que entra otro día, o ninguna.
 *  Las filas llegan como las entrega el SERVIDOR: dentro de cada grupo, de la más nueva a la más vieja.
 *  `ahora`: dentro de un `useMemo`, la hora de la lectura (`dataUpdatedAt`). Si llegan las mismas filas TanStack conserva el arreglo,
 *  y sin ella la que empezó anoche seguiría saliendo como programada. */
export function estadosDeVersiones<T extends Version>(
  filas: T[],
  grupo: (fila: T) => string,
  ahora = Date.now(),
): Map<string, EstadoDeVersion> {
  const grupos = new Map<string, T[]>()
  for (const f of filas) if (f.active !== false) grupos.set(grupo(f), [...(grupos.get(grupo(f)) ?? []), f])
  const rigen = new Set([...grupos.values()].map(g => vigente(g, ahora)?.id))
  // La que termina antes de empezar no va a regir nunca: no se anuncia.
  const programada = (f: T) =>
    f.active !== false && Date.parse(f.effectiveFrom) > ahora && (!f.effectiveTo || f.effectiveTo >= f.effectiveFrom)
  return new Map(filas.map(f => [f.id, rigen.has(f.id) ? 'rige' : programada(f) ? 'programada' : 'anterior']))
}

/** El día de una vigencia, igual al enseñarla que al editarla: el de México, el calendario con que el SERVIDOR valida la fecha. Los
 *  costos, los plazos y las tarifas viejas guardan el día elegido a medianoche UTC (y su fin, 1 ms antes): ahí es el día tal cual,
 *  porque en hora de México saldría el anterior. */
export const diaDeVigencia = (iso: string) =>
  /T(00:00:00\.000|23:59:59\.999)Z$/.test(iso)
    ? iso.slice(0, 10)
    : new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })

/** Qué se guarda al editar el COSTO que rige (`rige` = false: cualquier otro, que siempre se corrige en su fila). En las tarifas la
 *  persona elige «Editar» o «Programar otra» y no hace falta deducirlo (`VenuePricingDialog`).
 *  - El mismo día conserva su instante: el formulario sólo sabe de días.
 *  - Otro día, de hoy en adelante, es una versión NUEVA: mover la que hay dejaría sin ninguna los días de en medio. Lleva también la
 *    tasa del IVA, que el formulario no enseña.
 *  - Un día que ya pasó corrige la fila, como siempre: el alta los rechaza. */
export function alGuardar<D extends { effectiveFrom: string }>(
  editada: { effectiveFrom: string; taxRate?: unknown },
  datos: D,
  rige = true,
): { nueva: boolean; datos: D } {
  const [dia, antes] = [datos.effectiveFrom.slice(0, 10), diaDeVigencia(editada.effectiveFrom)]
  if (dia === antes) return { nueva: false, datos: { ...datos, effectiveFrom: editada.effectiveFrom } }
  if (!rige || dia < antes || dia < fechaDeVigenciaOHoy('')) return { nueva: false, datos }
  return { nueva: true, datos: { taxRate: editada.taxRate, ...datos } }
}

export function useFechaDeVigencia() {
  const { formatCalendarDate } = useVenueDateTime()
  return (iso: string) => formatCalendarDate(diaDeVigencia(iso))
}
