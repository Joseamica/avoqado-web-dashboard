/**
 * hz:ea4f509b:D2 (r13): sin respuesta, con el plazo vencido, un 5xx o un 429, no se sabe si el cambio quedó. La pantalla no lo deduce
 * ni lo reenvía sola (como Square): cierra la ventana, vuelve a leer sin lo de antes en pantalla y avisa sin afirmar nada. Si RECEPCIÓN
 * lo repite y ya había quedado, el SERVIDOR lo frena. Un 4xx (salvo el 429) sí es la respuesta del SERVIDOR y manda.
 */
export function esRespuestaDudosa(error: unknown): boolean {
  const respuesta = (error as { response?: { status?: number } } | undefined)?.response
  return !respuesta || (respuesta.status ?? 0) >= 500 || respuesta.status === 429
}

/** Plazo de un cambio de reserva o de clase: al vencer, la respuesta es dudosa (arriba). Holgado para la red lenta del local. */
export const PLAZO_DE_UN_CAMBIO = { timeout: 15_000, repetible: false } as const

/**
 * «Sí, cancelar» de la clase entera: su transacción en el SERVIDOR puede tardar hasta 30 s (`cancelClassSession`, `timeout: 30_000`).
 * Con un plazo menor, la relectura tras la duda podía leer la clase antes del commit y enseñar «Cancelar clase» otra vez (Codex r13 #4).
 */
export const PLAZO_DE_CANCELAR_CLASE = { timeout: 35_000, repetible: false } as const

/**
 * Lo que lleva su propia llave (el SERVIDOR reconoce si llega dos veces). Sin plazo, una conexión abierta que nunca contesta dejaba la ventana en
 * «Guardando…» para siempre, y mientras guarda no se deja cerrar (hz:fefe1a4f:D4). Al vencer, la pantalla dice que no se supo y repetir lleva la misma
 * llave: nunca que falló, porque el SERVIDOR puede seguir (reintenta sus transacciones). Es por petición: si la conexión se corta antes, `api.ts` la repite
 * una vez con otro plazo igual.
 */
export const PLAZO_CON_LLAVE = { timeout: 45_000 } as const

/** Cerrar el periodo de pago: UN intento del SERVIDOR puede tardar 120 s (`TIMEOUT_CIERRE_MS`), y puede reintentar. Repetirlo no cierra dos veces. */
export const PLAZO_DE_CERRAR_PERIODO = { timeout: 125_000, repetible: true } as const
