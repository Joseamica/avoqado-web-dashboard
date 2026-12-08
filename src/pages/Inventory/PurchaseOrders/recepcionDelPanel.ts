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
/**
 * `quien`: el nombre de quien lo capturó, para que otra persona del mismo navegador sepa de quién es (Codex r11 #2). `pestana`: la
 * pestaña que lo armó; sólo ésa borra su captura al entrar el envío (Codex r12 #2). `motivo`: lo que contestó el SERVIDOR tras la
 * duda (un 401 o 403), que sobrevive a ir a «Iniciar sesión» (Codex r12 #6).
 */
export type Envio = { llave: string; items: RenglonDelEnvio[]; quien?: string; pestana?: string; motivo?: string }
/** Esta pestaña (este documento): su captura sin guardar vive en memoria y muere con él. */
export const ESTA_PESTANA = Math.random().toString(36).slice(2)

/**
 * El envío que quedó en duda, por orden. Vive en el `localStorage` del navegador (Codex r11 #2): lo ven todas sus pestañas y sobrevive a
 * cerrarlas, a recargar y al ir y volver de «Iniciar sesión». En una pestaña aparte (o tras cerrar la del envío) ALMACÉN veía «Recibido:
 * 2» con «Recibir» encendido y volvía a capturar las mismas cajas con otro número: sumaban otra vez. Es el mismo «uno por aparato» de la
 * tablet (r10 #1). Antes vivía en la pestaña (r4 #2).
 */
const CLAVE = 'avoqado:recepcion-en-duda:'
export const llaveDeLaOrden = (venueId: string, poId: string) => `${venueId}:${poId}`
function envioGuardado(orden: string): Envio | undefined {
  try {
    let crudo = localStorage.getItem(CLAVE + orden)
    // La versión anterior lo guardaba en la pestaña: una pestaña con un envío en duda que recibe esta versión al recargarse no lo
    // pierde; se muda al navegador (Codex r12 #1). Si no se puede mudar, se sigue leyendo de la pestaña.
    const deLaPestana = crudo ? null : sessionStorage.getItem(CLAVE + orden)
    if (deLaPestana) {
      crudo = deLaPestana
      try {
        localStorage.setItem(CLAVE + orden, deLaPestana)
        sessionStorage.removeItem(CLAVE + orden)
      } catch {
        /* se queda en la pestaña */
      }
    }
    return crudo ? (JSON.parse(crudo) as Envio) : undefined
  } catch {
    return undefined
  }
}
/**
 * Las llaves que ESTA pestaña está mandando ahora (envío nuevo o «Repetir»). Vive en el módulo: sobrevive a salir y volver a la orden,
 * no a recargar la pestaña (hz:b269897f:D1, Codex r7 #2 y #9, r8 #1 y #2).
 */
const viajando = new Set<string>()
const alTerminarElViaje = new Set<() => void>()
export async function mandando<T>(llave: string, enviar: () => Promise<T>): Promise<T> {
  viajando.add(llave)
  try {
    return await enviar()
  } finally {
    viajando.delete(llave)
    alTerminarElViaje.forEach(avisar => avisar())
  }
}
/**
 * Cuántas veces se resolvió un envío de la orden (entró o el SERVIDOR lo rechazó) en este navegador: cada vez, lo que enseña una visita
 * cargado antes ya puede estar viejo. La orden se lee con el número de entonces y no se captura sobre ella hasta tener una lectura
 * hecha después (Codex r10 #4 y r11 #3: también si la recarga falla, se pausa sin red o se vuelve a la orden con la copia del caché).
 */
const vueltas = new Map<string, number>()
export const vueltaDe = (orden: string) => vueltas.get(orden) ?? 0
const otraVuelta = (orden: string) => vueltas.set(orden, vueltaDe(orden) + 1)
// Lo que hace otra pestaña con el envío guardado: al soltarlo, esta pestaña también lo cuenta como resuelto; al guardarlo, repinta.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', evento => {
    if (!evento.key?.startsWith(CLAVE)) return
    if (evento.newValue === null) otraVuelta(evento.key.slice(CLAVE.length))
    alTerminarElViaje.forEach(avisar => avisar())
  })
}
/** Para repintar otra visita a la orden cuando su envío deja de viajar. Devuelve cómo dejar de escuchar. */
export function escucharViajes(avisar: () => void) {
  alTerminarElViaje.add(avisar)
  return () => {
    alTerminarElViaje.delete(avisar)
  }
}
/**
 * El envío guardado de la orden está viajando desde esta pestaña (lo mandó esta visita u otra). Mientras viaja, la orden no se
 * captura ni se repite: «Guardando…» (hz:b269897f:D1, Codex r9 #1).
 */
export function envioViajando(orden: string): boolean {
  const envio = envioGuardado(orden)
  return !!envio && viajando.has(envio.llave)
}
/**
 * El envío guardado que esta pestaña NO está mandando: su respuesta se perdió, o la pestaña se recargó mientras viajaba. Ahí sólo se
 * ofrece «Repetir». Mientras viaja, otra visita a la orden no ofrece «Repetir» (sería una segunda copia del mismo envío).
 */
export function envioEnDuda(orden: string): Envio | undefined {
  const envio = envioGuardado(orden)
  return envio && !viajando.has(envio.llave) ? envio : undefined
}
/**
 * Guarda el envío ANTES de mandarlo. `false` = el navegador no dejó guardarlo y NO se manda (hz:b269897f:D1, Codex r6 #2): sin el
 * número guardado, una respuesta perdida seguida de recargar la página dejaría a ALMACÉN volver a capturar lo que ya entró.
 */
export function anotarEnvio(orden: string, envio: Envio): boolean {
  try {
    localStorage.setItem(CLAVE + orden, JSON.stringify(envio))
    return true
  } catch {
    return false
  }
}
/**
 * Suelta el envío de la orden sólo si el guardado sigue siendo el de ESA llave (hz:b269897f:D1, Codex r5 #2): la respuesta vieja de
 * K1 no borra el K2 que se guardó mientras K1 viajaba (otra visita a la orden), y el «Repetir» de K2 sigue.
 */
export const soltarEnvio = (orden: string, llave: string) => {
  try {
    if (envioGuardado(orden)?.llave === llave) {
      localStorage.removeItem(CLAVE + orden)
      sessionStorage.removeItem(CLAVE + orden)
    }
  } catch {
    /* nada que soltar */
  }
  otraVuelta(orden)
  // La otra visita que esperaba «Guardando…» se repinta ya sin el envío (no con un «Repetir» de un instante).
  alTerminarElViaje.forEach(avisar => avisar())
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
