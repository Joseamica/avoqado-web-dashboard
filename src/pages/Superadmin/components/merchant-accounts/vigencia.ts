import { useVenueDateTime } from '@/utils/datetime'
import { fechaDeVigenciaOHoy } from './merchant-setup-panel/fechaDeVigencia'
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

/** El día de una vigencia, igual al enseñarla que al editarla: el de México, el calendario con que el SERVIDOR valida la fecha. Los
 *  costos, los plazos y las tarifas viejas guardan el día elegido a medianoche UTC (y su fin, 1 ms antes): ahí es el día tal cual,
 *  porque en hora de México saldría el anterior. */
export const diaDeVigencia = (iso: string) =>
  /T(00:00:00\.000|23:59:59\.999)Z$/.test(iso)
    ? iso.slice(0, 10)
    : new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })

type Editada = { effectiveFrom: string } & Partial<
  Record<'taxRate' | 'minimumMonthlyVolume' | 'volumePenalty' | 'contractReference', unknown>
>

/** Qué se guarda al editar la versión que rige (`rige` = false: cualquier otra, que siempre se corrige en su fila).
 *  - El mismo día conserva su instante: el formulario sólo sabe de días.
 *  - Otro día, de hoy en adelante, es una versión NUEVA: mover la que hay dejaría sin ninguna los días de en medio. Lleva también lo
 *    que el formulario no enseña: omitido en un alta se guardaría vacío. Si en `versiones` ya hay una que empieza ese día, el SERVIDOR
 *    la corrige en su fila: entonces lo oculto es el de ésa, no el de hoy.
 *  - Un día que ya pasó corrige la fila, como siempre: el alta los rechaza. */
export function alGuardar<D extends { effectiveFrom: string }>(
  editada: Editada,
  datos: D,
  rige = true,
  versiones: Editada[] = [],
): { nueva: boolean; datos: D } {
  const [dia, antes] = [datos.effectiveFrom.slice(0, 10), diaDeVigencia(editada.effectiveFrom)]
  if (dia === antes) return { nueva: false, datos: { ...datos, effectiveFrom: editada.effectiveFrom } }
  if (!rige || dia < antes || dia < fechaDeVigenciaOHoy('')) return { nueva: false, datos }
  const deEseDia = versiones.find(v => v !== editada && diaDeVigencia(v.effectiveFrom) === dia)
  const { taxRate, minimumMonthlyVolume, volumePenalty, contractReference } = deEseDia ?? editada
  return { nueva: true, datos: { taxRate, minimumMonthlyVolume, volumePenalty, contractReference, ...datos } }
}

export function useFechaDeVigencia() {
  const { formatCalendarDate } = useVenueDateTime()
  return (iso: string) => formatCalendarDate(diaDeVigencia(iso))
}
