/**
 * «Recibir artículo» del panel (hz:a66e7173:D14, founder 4-dic «A»): una sola forma de recibir, la de la tablet. El panel manda
 * «cuántos llegaron ahora» (nunca el total) con lo que vio quien capturó cada renglón (hz:b269897f:D1). Si la respuesta se pierde, el
 * panel relee la orden y no repite nada (camino D, founder 8-dic): el SERVIDOR compara lo que vio y una copia tardía choca sola.
 */

import { decimalesDe, normalizarNumero } from '@/utils/leerNumero'
import { totalComoElServidor } from './cuentasDeLaOrden'

export type RenglonDelEnvio = {
  itemId: string
  receivedQuantity: number
  /**
   * «Ya recibidos» que la pantalla enseñaba al capturar el renglón (hz:b269897f:D1): el SERVIDOR lo compara con la orden bloqueada y,
   * si otra entrega lo movió, contesta «La orden cambió» sin escribir.
   */
  quantityReceivedBefore: number
}

/**
 * Lo que el usuario escribió en «¿Cuántos llegaron ahora?»: mayor que 0 y a lo más 3 decimales exactos, o `null`. Se lee como
 * el resto del panel (D43, hz:77bc0e80:D43): «1,500» ya no se toma como 1.5 sin avisar (en México es mil quinientos).
 */
export function cantidadQueLlego(texto: string): number | null {
  const limpio = normalizarNumero(texto)
  // Los ceros del final no cuentan («2.5000» es 2.5); más de 3 decimales la base los redondearía.
  if (limpio === null || decimalesDe(limpio) > 3) return null
  const n = Number(limpio)
  return n > 0 ? n : null
}

/** Lo que falta por recibir de un renglón, en milésimas exactas (sin el ruido del flotante: 1.7 − 0.6 da 1.1, no 1.0999…). */
export const faltaPorRecibir = (pedido: number, recibido: number) =>
  Math.max(0, Math.round(pedido * 1000) - Math.round(recibido * 1000)) / 1000

/**
 * Subtotal de cada fila de un renglón recibido a medias (hz:ca369b5a:D2), en la presentación del renglón: lo recibido = cantidad ×
 * precio; lo que falta = el resto del renglón, así las dos filas siempre suman su total. Se redondea UNA vez y con la aritmética
 * del SERVIDOR (D56: redondear dos veces mandaba $1.0049999 a $1.01).
 */
export function subtotalesPartidos(total: number, precio: number, recibido: number) {
  const centavos = Math.round(totalComoElServidor([{ quantityOrdered: recibido, unitPrice: precio }], 0, 0) * 100)
  return { recibido: centavos / 100, falta: (Math.round(total * 100) - centavos) / 100 }
}

export type Desenlace = 'GUARDADO' | 'DUDA' | 'RECHAZADO'

/** Un renglón que el SERVIDOR cree repetido (409 `RECEIVE_LOOKS_REPEATED`, hz:b269897f:D1, founder 8-dic «A»). */
export type RenglonRepetido = { itemId: string; nombre: string; cantidad: number; unidad: string; recibidoEn: string; por?: string }

/** Los renglones del «¿Son otras?», o `null` si el rechazo es otro. */
export function repetidosDe(error: any): RenglonRepetido[] | null {
  const d = error?.response?.status === 409 ? error.response.data : null
  const lista = d?.code === 'RECEIVE_LOOKS_REPEATED' ? (d.details?.repetidos ?? d.repetidos) : null
  return Array.isArray(lista) && lista.length ? lista : null
}

/** Minutos desde que entró la entrega igual, al menos 1. */
export const minutosDesde = (iso: string, ahora = Date.now()) => Math.max(1, Math.round((ahora - Date.parse(iso)) / 60_000))

/**
 * Qué pasó con el envío:
 * - GUARDADO: el SERVIDOR dijo que entró (un 2xx con `success: true`).
 * - DUDA: no se sabe (sin respuesta, 5xx, 408, 429, o un 2xx que no es el del SERVIDOR): se borra la captura y se relee la orden.
 * - RECHAZADO: un 4xx; no entró. Aunque lo diga un intermediario, volver a mandar la captura es seguro: lleva lo que vio y, si sí
 *   hubiera entrado, el SERVIDOR contestaría «La orden cambió».
 */
export function desenlaceDe(resultado: { ok: boolean; data?: unknown; error?: any }): Desenlace {
  if (resultado.ok) {
    const d = resultado.data as { success?: unknown } | null
    return d && typeof d === 'object' && d.success === true ? 'GUARDADO' : 'DUDA'
  }
  const status: number | undefined = resultado.error?.response?.status
  if (!status || status >= 500 || status === 408 || status === 429) return 'DUDA'
  return status >= 400 && status < 500 ? 'RECHAZADO' : 'DUDA'
}
