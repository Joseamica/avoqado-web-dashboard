import type { Dependencias } from './cambiosDelRol'

export interface CasillaAnidada {
  permiso: string
  /** Lo avanzado que cuelga de ésta (necesita, en cadena, esta casilla dentro de la misma categoría). */
  hijos: string[]
}

/**
 * Acomoda las casillas de UNA categoría como el editor de Square: lo avanzado debajo de lo básico. «B cuelga de A» sólo si B
 * necesita (en cadena) a A y A no necesita nada más de la categoría. Lo que no necesita nada ni tiene hijos queda suelto.
 * El orden es el del catálogo; las dependencias son las del SERVIDOR (nunca el mapa viejo).
 */
export function anidarCasillas(permisos: readonly string[], dependencias: Dependencias): CasillaAnidada[] {
  const enCategoria = new Set(permisos)
  const necesitaDeLaCategoria = (p: string): string[] => {
    const visto = new Set<string>()
    const porVer = [p]
    while (porVer.length > 0) {
      for (const d of dependencias[porVer.pop()!] ?? []) {
        if (d === p || visto.has(d)) continue
        visto.add(d)
        porVer.push(d)
      }
    }
    return [...visto].filter(d => enCategoria.has(d))
  }
  const raizDe = new Map<string, string>()
  for (const p of permisos) {
    const raices = necesitaDeLaCategoria(p).filter(d => necesitaDeLaCategoria(d).length === 0)
    // Con más de una raíz posible (raro), cuelga de la primera en el orden del catálogo.
    const raiz = permisos.find(x => raices.includes(x))
    if (raiz) raizDe.set(p, raiz)
  }
  return permisos.filter(p => !raizDe.has(p)).map(p => ({ permiso: p, hijos: permisos.filter(h => raizDe.get(h) === p) }))
}
