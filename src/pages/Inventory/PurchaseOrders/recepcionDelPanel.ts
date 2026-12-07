/**
 * «Recibir artículo» del panel (hz:a66e7173:D14, founder 4-dic «A»): una sola forma de recibir, la de la tablet. El panel manda
 * «cuántos llegaron ahora» (nunca el total) con un número de envío; si la respuesta se pierde, se repite EL MISMO envío con EL
 * MISMO número y el SERVIDOR contesta «ya entró» sin sumar otra vez.
 */

export type RenglonDelEnvio = {
  itemId: string
  receivedQuantity: number
  /**
   * «Ya recibidos» que la pantalla enseñaba al capturar el renglón (hz:b269897f:D1): el SERVIDOR lo compara con la orden bloqueada y,
   * si otra entrega lo movió, contesta «La orden cambió» sin escribir. Un envío en duda de la versión anterior no lo trae.
   */
  quantityReceivedBefore?: number
}
export type Envio = { llave: string; items: RenglonDelEnvio[] }

/**
 * El envío que quedó en duda, por orden. Vive en el `sessionStorage` de la pestaña (Codex r4 #2): sobrevive a salir y volver a la
 * orden, a recargar la página y al ir y volver de «Iniciar sesión» (un 401 recarga el documento); se pierde sólo al cerrar la pestaña.
 */
const CLAVE = 'avoqado:recepcion-en-duda:'
// Si la pestaña no deja guardar, la duda vive al menos en la memoria de esta página (Codex r5 #2).
const enMemoria = new Map<string, Envio>()
export const llaveDeLaOrden = (venueId: string, poId: string) => `${venueId}:${poId}`
export function envioEnDuda(orden: string): Envio | undefined {
  try {
    const crudo = sessionStorage.getItem(CLAVE + orden)
    return crudo ? (JSON.parse(crudo) as Envio) : enMemoria.get(orden)
  } catch {
    return enMemoria.get(orden)
  }
}
// Si el navegador no deja guardar (modo privado lleno), el envío sale igual: sin número guardado sólo se pierde «Repetir».
export const anotarEnvio = (orden: string, envio: Envio) => {
  enMemoria.set(orden, envio)
  try {
    sessionStorage.setItem(CLAVE + orden, JSON.stringify(envio))
  } catch {
    // ponytail: sin almacenamiento, la duda vive hasta repintar; la recepción no se frena por eso. Lo que había en la pestaña (un K1
    // viejo) se borra: si no, `envioEnDuda` lo leería antes que el K2 de la memoria (hz:b269897f:D1).
    try {
      sessionStorage.removeItem(CLAVE + orden)
    } catch {
      /* tampoco deja borrar: queda la memoria */
    }
  }
}
/**
 * Suelta el envío de la orden sólo si el guardado sigue siendo el de ESA llave (hz:b269897f:D1, Codex r5 #2): la respuesta vieja de
 * K1 no borra el K2 que se guardó mientras K1 viajaba (otra visita a la orden), y el «Repetir» de K2 sigue. Cada lugar se mira aparte.
 */
export const soltarEnvio = (orden: string, llave: string) => {
  if (enMemoria.get(orden)?.llave === llave) enMemoria.delete(orden)
  try {
    const crudo = sessionStorage.getItem(CLAVE + orden)
    if (crudo && (JSON.parse(crudo) as Envio).llave === llave) sessionStorage.removeItem(CLAVE + orden)
  } catch {
    /* nada que soltar */
  }
}

/** Lo que el usuario escribió en «¿Cuántos llegaron ahora?»: mayor que 0 y a lo más 3 decimales exactos, o `null`. */
export function cantidadQueLlego(texto: string): number | null {
  const limpio = texto.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(limpio)) return null
  const n = Number(limpio)
  return n > 0 ? n : null
}

/** Lo que falta por recibir de un renglón, en milésimas exactas (sin el ruido del flotante: 1.7 − 0.6 da 1.1, no 1.0999…). */
export const faltaPorRecibir = (pedido: number, recibido: number) =>
  Math.max(0, Math.round(pedido * 1000) - Math.round(recibido * 1000)) / 1000

/**
 * Subtotal de cada fila de un renglón recibido a medias (hz:ca369b5a:D2), en la presentación del renglón: lo recibido = cantidad ×
 * precio; lo que falta = el resto del renglón, así las dos filas siempre suman su total. En centavos (el `toFixed` quita el ruido
 * del flotante antes de redondear: 1 × 1.005 da 100.4999… centavos).
 */
export function subtotalesPartidos(total: number, precio: number, recibido: number) {
  const centavos = Math.round(Number((recibido * precio * 100).toFixed(4)))
  return { recibido: centavos / 100, falta: (Math.round(total * 100) - centavos) / 100 }
}

export type Desenlace = 'GUARDADO' | 'DUDA' | 'RECHAZADO'

/**
 * Qué pasó con el envío:
 * - GUARDADO: el servidor dijo que entró (también «ya entró» en una repetición).
 * - DUDA: no se sabe (sin respuesta, 5xx, 408, 429, o un 2xx que no es el del servidor): se guarda el número y sólo se repite.
 * - RECHAZADO: no entró nada; se suelta el número. Un 4xx lo prueba porque el servidor revisa el número ANTES que lo demás: si el
 *   primer intento hubiera entrado, la repetición contestaría «ya entró». Excepción tras una duda: 401/403 (sesión o plan) se
 *   deciden antes de mirar el número y no prueban nada, así que la duda sigue.
 */
export function desenlaceDe(resultado: { ok: boolean; data?: unknown; error?: any }, habiaDuda: boolean): Desenlace {
  if (resultado.ok) {
    const d = resultado.data as { success?: unknown } | null
    return d && typeof d === 'object' && d.success === true ? 'GUARDADO' : 'DUDA'
  }
  const status: number | undefined = resultado.error?.response?.status
  if (!status || status >= 500 || status === 408 || status === 429) return 'DUDA'
  const code = resultado.error.response.data?.code
  if (status === 409 && (code === 'RECEIVE_KEY_REUSED' || code === 'RECEIVE_ORDER_CHANGED')) return 'RECHAZADO'
  if (habiaDuda && (status === 401 || status === 403)) return 'DUDA'
  // Tras una duda sólo prueba algo un rechazo que escribió el SERVIDOR; un 404 con HTML de un intermediario no (Codex r5 #3).
  const cuerpo = resultado.error.response.data
  if (habiaDuda && !(cuerpo && typeof cuerpo === 'object' && typeof cuerpo.message === 'string')) return 'DUDA'
  if (status >= 400 && status < 500) return 'RECHAZADO'
  return 'DUDA'
}

/**
 * Tras «La orden cambió» (409 `RECEIVE_ORDER_CHANGED`, hz:b269897f:D1), con la orden YA recargada: de lo que se mandó se quedan los
 * renglones capturados sobre el «Ya recibidos» que la orden todavía enseña; los demás se vuelven a capturar. Un renglón sin «vi»
 * (envío de la versión anterior) no se puede comparar y también se vuelve a capturar.
 */
export function loQueSigueIgual<R extends { itemId: string; quantityReceivedBefore?: number }>(
  mandado: R[],
  recargada: { id: string; quantityReceived: number }[],
) {
  const sigue = (r: R) => {
    const actual = recargada.find(i => i.id === r.itemId)
    return (
      !!actual &&
      typeof r.quantityReceivedBefore === 'number' &&
      Math.round(Number(actual.quantityReceived) * 1000) === Math.round(r.quantityReceivedBefore * 1000)
    )
  }
  return { quedan: mandado.filter(sigue), cambiaron: mandado.filter(r => !sigue(r)) }
}
