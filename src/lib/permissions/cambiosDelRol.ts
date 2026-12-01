export interface CambiosDeCasillas {
  marcar: string[]
  desmarcar: string[]
}

/**
 * Qué casillas cambió el admin en el editor de un rol. `null` si lo marcado terminó igual que al abrir: entonces no se
 * escribe ningún permiso.
 *
 * 🔴 Se manda SÓLO esto y el SERVIDOR lo aplica sobre lo guardado (`aplicarCambiosDeCasillas`, con el mismo evaluador
 * con el que autoriza). Mandar todo lo marcado como líneas sueltas revivía permisos que el dueño había quitado (cada línea
 * arrastra sus dependencias) y volvía finito un `*:*` guardado (tarjeta hz:e255fb63:D3).
 *
 * Sólo cuentan las casillas del editor: el SERVIDOR también manda permisos que no tienen casilla y no se pueden mover.
 * «Acceso total» prendido agrega `*:*` a lo marcado, como antes; si nada cambió no se manda.
 */
export function cambiosDeCasillas(e: {
  catalogo: readonly string[]
  inicial: readonly string[]
  final: readonly string[]
  accesoTotal?: boolean
}): CambiosDeCasillas | null {
  const catalogo = new Set(e.catalogo)
  const inicial = new Set(e.inicial.filter(p => catalogo.has(p)))
  const final = new Set(e.final.filter(p => catalogo.has(p)))
  const marcar = [...final].filter(p => !inicial.has(p))
  const desmarcar = [...inicial].filter(p => !final.has(p))
  if (marcar.length === 0 && desmarcar.length === 0) return null
  return { marcar: e.accesoTotal ? [...marcar, '*:*'] : marcar, desmarcar }
}
