import { DateTime } from 'luxon'
import type { UseFormReturn } from 'react-hook-form'

/**
 * D14 v2: cómo manda el panel el alcance y los límites de un descuento o cupón. Sólo la forma: si el valor vale lo decide el
 * SERVIDOR (validarCambioDeDescuento) frente a lo guardado, y el panel enseña su mensaje.
 */

/** Al editar, un límite vacío va como null (sin límite); antes se omitía y el límite viejo se quedaba. Al crear, se omite. */
export const limiteParaGuardar = (valor: number | null | undefined, editando: boolean): number | null | undefined =>
  valor ?? (editando ? null : undefined)

/** «Categorías» manda su lista aunque esté vacía (antes se omitía: quitar todas dejaba las viejas guardadas). */
export const categoriasParaGuardar = (scope: string, valores?: unknown[]): string[] | undefined =>
  scope === 'CATEGORY'
    ? (valores ?? []).map(v => (typeof v === 'object' && v !== null ? (v as { value: string }).value : String(v)))
    : undefined

/**
 * Al editar, sólo se manda lo que la persona cambió frente a lo que abrió (Codex D14 v2 r1 #1 y r3): un formulario abierto antes
 * de que otra persona guardara no debe pisar con el valor viejo un campo que no se tocó. En lo que sí se cambió, gana el último
 * que guarda (decisión del 5-nov). Listas: mismo conjunto = igual; null y vacío (también '' y []) = igual.
 */
const conDato = (v: unknown) => (v === '' || (Array.isArray(v) && v.length === 0) ? null : (v ?? null))
const igual = (nuevo: unknown, abierto: unknown) => {
  const a = conDato(nuevo)
  const b = conDato(abierto)
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every(x => b.includes(x))
  return a === b
}

export const siCambio = <T>(nuevo: T, abierto: unknown): T | undefined => (igual(nuevo, abierto) ? undefined : nuevo)

/** Quita del guardado cada campo igual a lo que se abrió. */
export const soloLoQueCambio = <T extends object>(datos: T, abierto: object | undefined): Partial<T> =>
  abierto
    ? (Object.fromEntries(Object.entries(datos).filter(([k, v]) => !igual(v, (abierto as Record<string, unknown>)[k]))) as Partial<T>)
    : datos

/**
 * Lo mismo para un descuento, con el tipo y su número SIEMPRE juntos (hz:ca356e9f:D1): si otra persona lo volvió «Cortesía» (guarda
 * 100) con este formulario abierto, pasar a «Porcentaje» viendo 50 mandaba sólo el tipo y quedaba 100 %.
 */
export const descuentoQueCambio = <T extends { type: unknown; value: unknown }>(datos: T, abierto: object | undefined): Partial<T> => {
  const cambio = soloLoQueCambio(datos, abierto)
  return 'type' in cambio || 'value' in cambio ? { ...cambio, type: datos.type, value: datos.value } : cambio
}

/**
 * D37 (21-nov-2026): «Válido desde/hasta» es un DÍA DEL NEGOCIO, en su zona: desde = 00:00 de ese día, hasta = 23:59:59.999. Antes el
 * panel mandaba 'YYYY-MM-DD' y el SERVIDOR lo guardaba a las 00:00 UTC: un cupón «hasta el 1-dic» dejaba de servir el 30-nov a las
 * 6 p. m. en México. Misma regla que `BundleEditor` (paquetes) y `parseCouponDate` del MCP.
 */
export const vigenciaParaGuardar = (fecha: string, zona: string, borde: 'desde' | 'hasta'): string => {
  const dia = DateTime.fromISO(fecha, { zone: zona })
  // Una fecha que Luxon no entiende (p. ej. un año de 5 cifras que la caja de fecha acepta) se manda como antes, tal cual: nunca
  // como null, que al editar borraría el límite (Codex D37 r2 #4).
  if (!dia.isValid) return fecha
  return (borde === 'desde' ? dia.startOf('day') : dia.endOf('day')).toUTC().toISO() as string
}

/** Lo guardado, como el día del negocio que va en la caja de fecha ('' si no hay). La caja nunca recibe un instante completo. */
export const vigenciaParaFormulario = (instante: string | null | undefined, zona: string): string =>
  instante ? (DateTime.fromISO(instante, { zone: 'utc' }).setZone(zona).toISODate() ?? '') : ''

type Fechas = { validFrom?: string; validUntil?: string }
type Abierto = { validFrom?: string | null; validUntil?: string | null }

/**
 * Las dos fechas de un formulario de cupón o descuento, listas para mandar (`abierto` = lo que se editaba; sin él, es crear).
 * - Crear: vacío se omite; con fecha, el instante del día del negocio.
 * - Editar: va SÓLO la fecha que la persona cambió, como lo demás del formulario (D14: «sólo lo que cambió»). La que no tocó no se
 *   reenvía: un formulario viejo no regresa una fecha que otra persona cambió en medio (Codex D37 r2 #1). Si el resultado queda al
 *   revés con lo que otro guardó, lo rechaza el SERVIDOR (regla única, familia C; r1 #3, r2 #2).
 * - Vaciar una fecha no la quita, como antes: en un cupón, quitarla lo haría heredar la fecha de su descuento (r1 #2). En un descuento
 *   sí: `vigenciaDelDescuento`.
 */
export function vigenciaDelFormulario(valores: Fechas, zona: string, abierto?: Abierto): Fechas {
  const una = (campo: keyof Fechas, borde: 'desde' | 'hasta') => {
    const fecha = valores[campo] || ''
    if (!fecha) return undefined
    if (abierto && fecha === vigenciaParaFormulario(abierto[campo], zona)) return undefined
    return vigenciaParaGuardar(fecha, zona, borde)
  }
  return { validFrom: una('validFrom', 'desde'), validUntil: una('validUntil', 'hasta') }
}

/**
 * Las fechas de un DESCUENTO al editarlo: vaciar una la quita (null). Antes se omitía: el panel decía «actualizado» y la caja seguía
 * con la fecha vieja (hz:3d4be3d8:D3). Sólo si la caja de fecha enseñaba una: lo que no se pudo enseñar nadie lo vació.
 */
export function vigenciaDelDescuento(valores: Fechas, zona: string, abierto: Abierto): Abierto {
  const cambio = vigenciaDelFormulario(valores, zona, abierto)
  const una = (campo: keyof Fechas) => (!valores[campo] && vigenciaParaFormulario(abierto[campo], zona) ? null : cambio[campo])
  return { validFrom: una('validFrom'), validUntil: una('validUntil') }
}

/** Las dos horas o ninguna: lo dice la que quedó vacía, y se quita al tocar cualquiera. */
export const lasDosHorasONinguna = (form: UseFormReturn<any>, otra: 'timeFrom' | 'timeUntil', aviso: string) => ({
  validate: (hora: string, valores: Record<string, unknown>) => !!hora || !valores[otra] || aviso,
  onChange: () => form.clearErrors(['timeFrom', 'timeUntil']),
})

/** Un máximo de $0 no rebaja nada (menos de medio centavo se guarda como 0). Uno ya guardado en 0 que nadie tocó deja guardar lo demás. */
export const maximoDeMasDeCero = (form: UseFormReturn<any>, aviso: string) => ({
  validate: (maximo?: number | null) =>
    maximo == null || maximo >= 0.005 || maximo === form.formState.defaultValues?.maxDiscountAmount || aviso,
  onChange: () => form.clearErrors('maxDiscountAmount'),
})
