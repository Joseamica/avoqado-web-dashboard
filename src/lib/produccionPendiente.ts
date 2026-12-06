/**
 * hz:ddfcd1d0:D4 · «Registrar producción»: los registros cuya respuesta se perdió (red o 5xx). Viven en el navegador por
 * sucursal, como LISTA por clave (Codex r4 #3): otra pestaña agrega el suyo sin pisar, y cada uno se quita sólo con la
 * respuesta de SU clave. «Confirmar ahora» reenvía la misma clave: el SERVIDOR aplica una vez o devuelve lo ya guardado.
 */
export interface PendienteDeProduccion {
  clave: string
  /** ISO, la hora en que se tocó «Registrar». */
  hora: string
  items: { rawMaterialId: string; name: string; unit: string; quantity: number }[]
}

const llave = (venueId: string) => `produccion-en-duda:${venueId}`
const oyentes = new Set<() => void>()
/** Claves que esta pestaña está mandando ahora: guardadas, pero todavía no «sin confirmar» (el aviso no las enseña). */
const enVuelo = new Set<string>()

export function leerCrudo(venueId: string): string {
  return localStorage.getItem(llave(venueId)) ?? '[]'
}

/** Foto para `useSyncExternalStore`: cambia si cambia la lista guardada o lo que va en camino. */
export function fotoDePendientes(venueId: string): string {
  return `${[...enVuelo].join(',')}|${leerCrudo(venueId)}`
}

/** Los que de verdad quedaron sin confirmar: guardados y que ya no van en camino. */
export function pendientesSinConfirmar(foto: string): PendienteDeProduccion[] {
  const corte = foto.indexOf('|')
  const camino = new Set(foto.slice(0, corte).split(',').filter(Boolean))
  try {
    const v = JSON.parse(foto.slice(corte + 1))
    return Array.isArray(v) ? v.filter((p: PendienteDeProduccion) => !camino.has(p.clave)) : []
  } catch {
    return []
  }
}

export function marcarEnVuelo(clave: string, va: boolean) {
  if (va) enVuelo.add(clave)
  else enVuelo.delete(clave)
  oyentes.forEach(f => f())
}

export function leerPendientes(venueId: string): PendienteDeProduccion[] {
  try {
    const v = JSON.parse(leerCrudo(venueId))
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function escribir(venueId: string, lista: PendienteDeProduccion[]) {
  if (lista.length) localStorage.setItem(llave(venueId), JSON.stringify(lista))
  else localStorage.removeItem(llave(venueId))
  oyentes.forEach(f => f())
}

export function agregarPendiente(venueId: string, p: PendienteDeProduccion) {
  escribir(venueId, [...leerPendientes(venueId).filter(x => x.clave !== p.clave), p])
}

export function quitarPendiente(venueId: string, clave: string) {
  escribir(
    venueId,
    leerPendientes(venueId).filter(x => x.clave !== clave),
  )
}

/** Para `useSyncExternalStore`: esta pestaña y las otras (evento `storage`). */
export function suscribirPendientes(f: () => void) {
  oyentes.add(f)
  window.addEventListener('storage', f)
  return () => {
    oyentes.delete(f)
    window.removeEventListener('storage', f)
  }
}

/** '' ⇒ sin capturar; número válido ⇒ lo que se manda; null ⇒ inválido (más de 3 decimales, ≤ 0, demasiado grande). */
export function leerCantidad(texto: string): number | '' | null {
  const limpio = texto.trim()
  if (limpio === '') return ''
  if (!/^\d+(\.\d{1,3})?$/.test(limpio)) return null
  const n = Number(limpio)
  return n > 0 && n <= 999_999 ? n : null
}

export const nuevaClaveDeProduccion = () => `prod-${crypto.randomUUID()}`

/**
 * ¿La respuesta prueba que ese registro NO se aplicó? El SERVIDOR revisa la clave antes que todo lo demás: un 400, 404, 409 o
 * 422 con la misma clave y los mismos renglones quiere decir que no hay corrida guardada. Un 401/403 (sesión, permiso, plan)
 * corre antes de mirar la clave, y 408/429/5xx o la red no dicen nada: el pendiente se queda.
 */
export function quitaElPendiente(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  return status === 400 || status === 404 || status === 409 || status === 422
}
