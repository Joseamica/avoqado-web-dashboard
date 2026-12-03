import { PERMISSION_DEPENDENCIES } from './permissionDependencies'
export interface CambiosDeCasillas {
  marcar: string[]
  desmarcar: string[]
}

/**
 * Qué casillas cambió el admin en el editor de un rol. `null` si nada cambió: entonces no se escribe ningún permiso.
 *
 * 🔴 Se manda SÓLO esto y el SERVIDOR lo aplica sobre lo guardado como LISTA EXACTA (`listaExacta`, con el mismo evaluador
 * con el que autoriza; tarjeta hz:e255fb63:D3). Sólo cuentan las casillas del editor: el SERVIDOR también manda permisos
 * que no tienen casilla y no se pueden mover.
 *
 * «Todos los permisos» (`accesoTotal`, lo que el admin hizo con ese interruptor):
 * - `'prender'` manda `*:*` aunque las casillas ya estuvieran todas marcadas;
 * - `'apagar'` manda quitar `*:*` y marcar lo que quedó marcado (el SERVIDOR quita el comodín antes de marcar).
 */
export function cambiosDeCasillas(e: {
  catalogo: readonly string[]
  inicial: readonly string[]
  final: readonly string[]
  accesoTotal?: 'prender' | 'apagar' | null
}): CambiosDeCasillas | null {
  const catalogo = new Set(e.catalogo)
  const inicial = new Set(e.inicial.filter(p => catalogo.has(p)))
  const final = new Set(e.final.filter(p => catalogo.has(p)))
  const marcar = [...final].filter(p => !inicial.has(p))
  const desmarcar = [...inicial].filter(p => !final.has(p))
  if (e.accesoTotal === 'prender') return { marcar: [...marcar, '*:*'], desmarcar }
  if (e.accesoTotal === 'apagar') return { marcar: [...final], desmarcar: [...desmarcar, '*:*'] }
  if (marcar.length === 0 && desmarcar.length === 0) return null
  return { marcar, desmarcar }
}

const necesita = (x: string, d: string) => x !== d && (PERMISSION_DEPENDENCIES[x] ?? []).includes(d)
/** Dos permisos que se necesitan entre sí (p. ej. `shifts:close` ↔ `tpv-shifts:close`): se prenden y se apagan juntos. */
const mutuos = (a: string, b: string) => necesita(a, b) && necesita(b, a)

/** Marcar `p` marca también lo que necesita, en cadena: así se guarda en el SERVIDOR (lista exacta, regla del 18-ago). */
export function marcarConLoQueNecesita(seleccion: readonly string[], p: string): string[] {
  // La cadena se recorre COMPLETA aunque una intermedia ya esté marcada: el SERVIDOR también lo hace (Codex v4-r2 #4).
  const recorrido = new Set([p])
  const porVer = [p]
  while (porVer.length > 0) {
    for (const d of PERMISSION_DEPENDENCIES[porVer.pop()!] ?? []) {
      if (recorrido.has(d)) continue
      recorrido.add(d)
      porVer.push(d)
    }
  }
  return [...new Set([...seleccion, ...recorrido])]
}

/** Desmarcar `p` desmarca también su pareja mutua: una sola no se puede quitar (el SERVIDOR la rechazaría). */
export function desmarcar(seleccion: readonly string[], p: string): string[] {
  return seleccion.filter(q => q !== p && !mutuos(p, q))
}

/** Para cada casilla MARCADA, cuál marcada la necesita: «viene incluido en X» y no se puede desmarcar sola. */
export function incluidosEn(seleccion: readonly string[]): Map<string, string> {
  const marcados = new Set(seleccion)
  const m = new Map<string, string>()
  for (const x of seleccion) {
    for (const d of PERMISSION_DEPENDENCIES[x] ?? []) {
      if (d === x || !marcados.has(d) || mutuos(x, d) || m.has(d)) continue
      m.set(d, x)
    }
  }
  return m
}

/**
 * «Deseleccionar todo» de una categoría: lo que se puede quitar sin dejar a una casilla que SIGUE marcada sin algo que
 * necesita (lo que necesita una de fuera de la categoría se queda).
 */
export function quitablesJuntos(
  seleccion: readonly string[],
  candidatos: readonly string[],
  /** «viene incluido en» que avisa el SERVIDOR (incluye permisos que este editor no enseña). */
  incluidoEn?: ReadonlyMap<string, string>,
): string[] {
  const marcados = new Set(seleccion)
  const quitar = new Set(candidatos.filter(p => marcados.has(p)))
  let cambio = true
  while (cambio) {
    cambio = false
    for (const p of [...quitar]) {
      const quien = incluidoEn?.get(p)
      if (seleccion.some(x => !quitar.has(x) && necesita(x, p)) || (quien !== undefined && !quitar.has(quien))) {
        quitar.delete(p)
        cambio = true
      }
    }
  }
  return [...quitar]
}
