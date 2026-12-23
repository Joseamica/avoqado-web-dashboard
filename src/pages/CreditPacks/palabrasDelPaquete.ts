/**
 * hz:05efe1a4:D2 · Un paquete sirve para clases, para citas o para las dos, y lo que lee una persona usa SU palabra. Sale del tipo de los
 * productos del paquete, no del giro del negocio. Es la misma regla de `palabrasDelPaquete` en el SERVIDOR: si cambia aquí, cambia allá.
 */
type Tipo = string | null | undefined

/** Los tipos de TODO lo que cubren esos renglones; `undefined` = no se sabe. */
export const tiposDe = (renglones: { product?: { type?: string } | null; covers?: { type?: string }[] }[]): Tipo[] =>
  renglones.flatMap(r => r.covers?.map(c => c.type) ?? [r.product?.type])

/**
 * El `context` de los textos; vacío = puras clases, el texto de siempre.
 * - `reserva` («la primera clase»): `cita`, o `mixto` («clase o cita») si hay de las dos o no se sabe. Lo que no se reserva (un shake) no decide.
 * - `unidad` («3 clases»): `creditos` en cuanto algo no es clase.
 */
export function palabrasDelPaquete(tipos: Tipo[]): { reserva: { context?: 'cita' | 'mixto' }; unidad: { context?: 'creditos' } } {
  const reservables = tipos.filter(t => !t || ['CLASS', 'APPOINTMENTS_SERVICE', 'EVENT'].includes(t))
  const todosSon = (tipo: string, lista: Tipo[]) => lista.length > 0 && lista.every(t => t === tipo)
  return {
    reserva: todosSon('CLASS', reservables) ? {} : { context: todosSon('APPOINTMENTS_SERVICE', reservables) ? 'cita' : 'mixto' },
    unidad: todosSon('CLASS', tipos) ? {} : { context: 'creditos' },
  }
}
