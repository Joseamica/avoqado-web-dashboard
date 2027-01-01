/**
 * Comodines de permisos (`recurso:*`, `*:acción`, `*:*`) frente al catálogo de casillas.
 *
 * El SERVIDOR le manda al editor de roles los permisos de cada rol YA abiertos (`expandWildcards`), así que lo que el dueño
 * desmarca se compara contra los de fábrica también abiertos; si no, al desmarcar uno se mandaba a negar el comodín entero
 * (`orders:*`), que el SERVIDOR no aplica, y la casilla volvía a aparecer marcada.
 */

/** Abre cada `recurso:*` en los permisos de ese recurso que trae el catálogo. `*:*` y lo demás quedan igual. */
export function expandirComodines(permisos: Iterable<string>, catalogo: readonly string[]): string[] {
  const salida = new Set<string>()
  for (const p of permisos) {
    const [recurso, accion] = p.split(':')
    if (accion === '*' && recurso !== '*') {
      for (const c of catalogo) if (c.startsWith(`${recurso}:`)) salida.add(c)
    } else {
      salida.add(p)
    }
  }
  return [...salida]
}

/**
 * Para cada permiso del catálogo que un COMODÍN de la lista concede, cuál comodín es (también si además está escrito tal cual).
 * El editor de conjuntos lo pinta marcado y bloqueado («incluido en…») y NO lo toca ni una casilla ni «Deseleccionar todo»:
 * apagarlo sin quitar el comodín no tendría efecto, y quitar su línea escrita le quitaría sus dependencias (lo que la línea
 * arrastra y el comodín no).
 */
export function concedidosPorComodin(lista: readonly string[], catalogo: readonly string[]): Map<string, string> {
  const comodines = lista.filter(p => p.includes('*'))
  const m = new Map<string, string>()
  if (comodines.length === 0) return m
  for (const permiso of catalogo) {
    const [recurso, accion] = permiso.split(':')
    const quien = comodines.find(c => c === '*:*' || c === `${recurso}:*` || c === `*:${accion}`)
    if (quien) m.set(permiso, quien)
  }
  return m
}

/** ¿La lista concede el permiso, por su nombre o por un comodín? La regla de `evaluatePermissionList` del SERVIDOR. */
export const concede = (lista: readonly string[], permiso: string): boolean =>
  lista.includes(permiso) || concedidosPorComodin(lista, [permiso]).size > 0

/**
 * «Ver el historial de ventas de todo el equipo» (`orders:read-all`) en un conjunto de permisos: la marca
 * `withoutTeamSalesHistory` del guardado. Dice «este panel conoce el permiso y la casilla quedó APAGADA».
 *
 * El SERVIDOR conserva ese permiso en un conjunto cuando quien guarda no dice nada (un conjunto reemplaza al rol, y un panel que
 * no conoce el permiso lo guardaría sin él). Este panel sí lo conoce, así que su lista es la verdad: si la casilla quedó
 * apagada (ni con su nombre ni por un comodín), lo dice siempre, al crear y al editar.
 */
export function sinHistorialDelEquipo(alGuardar: readonly string[], catalogo: readonly string[]): boolean {
  return !alGuardar.includes('orders:read-all') && !concedidosPorComodin(alGuardar, catalogo).has('orders:read-all')
}
