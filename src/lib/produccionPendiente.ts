/**
 * hz:ddfcd1d0:D4 · «Registrar producción»: los registros cuya respuesta no llegó. Viven en el navegador, CADA UNO EN SU LLAVE
 * (`produccion-en-duda:<sucursal>:<clave>`, Codex código r1 #2): guardar o quitar uno nunca reescribe a los demás, así que dos
 * pestañas no se borran entre sí. «Confirmar ahora» reenvía la misma clave: el SERVIDOR aplica una vez o devuelve lo ya guardado.
 *
 * Mientras la petición va en camino, el registro guarda `enviando` (la hora en que salió). Así TODAS las pestañas, y la misma
 * tras recargar, saben que todavía puede contestar y no lo enseñan como «no se confirmó» (Codex código r1 #3). Si la pestaña
 * se cierra a medio envío, al pasar la ventana queda «no se confirmó», con su clave original.
 */
export interface PendienteDeProduccion {
  clave: string
  /** ISO, la hora en que se tocó «Registrar». */
  hora: string
  items: { rawMaterialId: string; name: string; unit: string; quantity: number }[]
  /** ISO, cuándo salió la petición que todavía no contesta. */
  enviando?: string
}

/** Tiempo límite de la petición (`productionApi.register`). */
export const TIEMPO_LIMITE_DEL_ENVIO_MS = 30_000
/** Lo más que dura un envío: su tiempo límite, el único reintento de `api.ts` tras 1 s (otro tiempo límite) y holgura. */
export const VENTANA_DE_ENVIO_MS = 2 * TIEMPO_LIMITE_DEL_ENVIO_MS + 30_000

const prefijo = (venueId: string) => `produccion-en-duda:${venueId}:`
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach(f => f())

function llavesDe(venueId: string): string[] {
  const p = prefijo(venueId)
  const llaves: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k?.startsWith(p)) llaves.push(k)
  }
  return llaves.sort()
}

/** Foto para `useSyncExternalStore`: el mismo texto mientras no cambie ningún registro de la sucursal. */
export function fotoDePendientes(venueId: string): string {
  return JSON.stringify(llavesDe(venueId).map(k => localStorage.getItem(k)))
}

function esPendiente(v: unknown): v is PendienteDeProduccion {
  const p = v as PendienteDeProduccion | null
  return !!p && typeof p.clave === 'string' && typeof p.hora === 'string' && Array.isArray(p.items)
}

/** Los registros de una foto, del más viejo al más nuevo. Un valor roto se ignora. */
export function pendientesDeFoto(foto: string): PendienteDeProduccion[] {
  let crudos: unknown
  try {
    crudos = JSON.parse(foto)
  } catch {
    return []
  }
  if (!Array.isArray(crudos)) return []
  return crudos
    .flatMap(c => {
      try {
        const v = typeof c === 'string' ? JSON.parse(c) : null
        return esPendiente(v) ? [v] : []
      } catch {
        return []
      }
    })
    .sort((a, b) => a.hora.localeCompare(b.hora))
}

export const leerPendientes = (venueId: string) => pendientesDeFoto(fotoDePendientes(venueId))

/** ¿Su petición todavía puede contestar? */
export function estaEnCamino(p: PendienteDeProduccion, ahora = Date.now()): boolean {
  if (!p.enviando) return false
  const salio = Date.parse(p.enviando)
  return Number.isFinite(salio) && Math.abs(ahora - salio) < VENTANA_DE_ENVIO_MS
}

/** Milisegundos hasta que el primer envío en camino pase a «no se confirmó» (para volver a pintar); null si no hay. */
export function proximoVencimiento(lista: PendienteDeProduccion[], ahora = Date.now()): number | null {
  const restos = lista.filter(p => estaEnCamino(p, ahora)).map(p => Date.parse(p.enviando!) + VENTANA_DE_ENVIO_MS - ahora)
  return restos.length ? Math.max(0, Math.min(...restos)) : null
}

/** Guarda (o reescribe) SÓLO ese registro. Lanza si el navegador no puede guardar: entonces no se manda nada. */
export function guardarPendiente(venueId: string, p: PendienteDeProduccion) {
  localStorage.setItem(prefijo(venueId) + p.clave, JSON.stringify(p))
  avisar()
}

export function quitarPendiente(venueId: string, clave: string) {
  localStorage.removeItem(prefijo(venueId) + clave)
  avisar()
}

/** Terminó sin respuesta que lo resuelva: se queda, ya como «no se confirmó». */
export function terminarEnvio(venueId: string, clave: string) {
  const v = pendientesDeFoto(JSON.stringify([localStorage.getItem(prefijo(venueId) + clave)]))[0]
  if (!v) return
  const { enviando: _enviando, ...sinEnvio } = v
  try {
    guardarPendiente(venueId, sinEnvio)
  } catch {
    // Sin espacio: su `enviando` vence solo en VENTANA_DE_ENVIO_MS y entonces sí sale como «no se confirmó».
  }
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

/** Rechazos del SERVIDOR que prueban que esa clave NO se aplicó (cada uno sale antes de guardar la corrida). */
const RECHAZOS_DE_PRODUCCION = new Set([
  'PRODUCTION_KEY_REUSED',
  'RAW_MATERIAL_NOT_FOUND',
  'RAW_MATERIAL_INACTIVE',
  'NOT_PRODUCED_IN_HOUSE',
  'PRODUCTION_COST_TOO_HIGH',
])

/**
 * ¿La respuesta prueba que ese registro NO se aplicó? Sólo un rechazo identificado, con su código (Codex código r1 #4). Un 404
 * genérico (una versión del SERVIDOR sin la ruta, una página de error de un proxy), 401/403, 408/429/5xx o la red no dicen nada:
 * el pendiente se queda.
 */
export function quitaElPendiente(error: unknown): boolean {
  const r = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response
  return (
    (r?.status === 400 || r?.status === 404 || r?.status === 409 || r?.status === 422) &&
    typeof r.data?.code === 'string' &&
    RECHAZOS_DE_PRODUCCION.has(r.data.code)
  )
}

/** ¿La respuesta trae el comprobante de la corrida? Sólo eso cierra la duda (un 2xx sin `runId` no, Codex código r1 #4). */
export function confirmaElRegistro(respuesta: unknown): boolean {
  const runId = (respuesta as { data?: { data?: { runId?: unknown } } } | null)?.data?.data?.runId
  return typeof runId === 'string' && runId.length > 0
}
