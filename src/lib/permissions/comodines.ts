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

/**
 * «Ver el historial de ventas de todo el equipo» (`orders:read-all`) en un conjunto de permisos: ¿quien guarda lo QUITÓ A
 * PROPÓSITO? Es la marca `withoutTeamSalesHistory` del guardado. El SERVIDOR conserva ese permiso en un conjunto salvo que se
 * lo digan (un conjunto reemplaza al rol, y un panel que no conoce el permiso lo guardaría sin él).
 *
 * - Al CREAR (`alAbrir` = null): la casilla quedó apagada.
 * - Al EDITAR: la traía prendida al abrir y quedó apagada. Si ya venía apagada no se dice nada: el SERVIDOR deja el conjunto
 *   como lo tiene guardado (así, una pestaña abierta antes de una migración no borra lo que la migración agregó).
 */
export function quitoElHistorialDelEquipo(alAbrir: readonly string[] | null, alGuardar: readonly string[], catalogo: readonly string[]): boolean {
  const loTrae = (lista: readonly string[]) => lista.includes('orders:read-all') || concedidosPorComodin(lista, catalogo).has('orders:read-all')
  return !loTrae(alGuardar) && (alAbrir === null || loTrae(alAbrir))
}
