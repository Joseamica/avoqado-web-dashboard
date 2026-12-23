/**
 * Qué cambió el dueño en el editor de «Roles y permisos» («Permisos como Square», tarjeta hz:e255fb63:D3, fase 3).
 *
 * 🔴 Las dependencias son las del SERVIDOR (`dependenciasDelEditor` del GET de jerarquía), nunca el mapa viejo
 * `PERMISSION_DEPENDENCIES`, que regala permisos de más. Y no se filtran por casillas visibles: marcar «Comandos masivos»
 * manda también `tpv-commands:bulk`, que no tiene casilla (r1 #11); si faltara, el SERVIDOR contesta 409.
 */
export type Dependencias = Readonly<Record<string, readonly string[]>>

export interface CambiosDeCasillas {
  marcar: string[]
  desmarcar: string[]
}

/** Todo lo que `p` necesita, en cadena, sin `p`. */
export function loQueNecesita(p: string, dependencias: Dependencias): string[] {
  const visto = new Set<string>()
  const porVer = [p]
  while (porVer.length > 0) {
    for (const d of dependencias[porVer.pop()!] ?? []) {
      if (d === p || visto.has(d)) continue
      visto.add(d)
      porVer.push(d)
    }
  }
  return [...visto]
}

/** Lo MARCADO (fuera de `quitados`) que necesita, en cadena, algo de `quitados`: se tiene que apagar con ellos. */
export function losQueLoNecesitan(quitados: readonly string[], marcados: Iterable<string>, dependencias: Dependencias): string[] {
  const fuera = new Set(quitados)
  return [...new Set(marcados)].filter(x => !fuera.has(x) && loQueNecesita(x, dependencias).some(d => fuera.has(d)))
}

/**
 * Sólo lo que el dueño tocó: cada marcado con su cadena completa de dependencias, y cada desmarcado con lo marcado que lo
 * necesita (también lo que no tiene casilla). El SERVIDOR lo aplica sobre lo guardado en ese momento.
 */
export function cambiosDelRol(inicial: readonly string[], actual: readonly string[], dependencias: Dependencias): CambiosDeCasillas {
  const antes = new Set(inicial)
  const ahora = new Set(actual)
  const quitados = inicial.filter(p => !ahora.has(p))
  const desmarcar = [...new Set([...quitados, ...losQueLoNecesitan(quitados, ahora, dependencias)])]
  const fuera = new Set(desmarcar)
  const marcar = new Set<string>()
  for (const p of ahora) {
    if (antes.has(p) || fuera.has(p)) continue
    marcar.add(p)
    loQueNecesita(p, dependencias).forEach(d => {
      if (!antes.has(d) && !fuera.has(d)) marcar.add(d)
    })
  }
  return { marcar: [...marcar], desmarcar }
}
