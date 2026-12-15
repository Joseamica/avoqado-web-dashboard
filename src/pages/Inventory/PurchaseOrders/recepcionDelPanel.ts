/**
 * «Recibir artículo» del panel (hz:a66e7173:D14, founder 4-dic «A»): una sola forma de recibir, la de la tablet. El panel manda
 * «cuántos llegaron ahora» (nunca el total) con lo que vio quien capturó cada renglón (hz:b269897f:D1). Si la respuesta se pierde, el
 * panel relee la orden y no repite nada (camino D, founder 8-dic): el SERVIDOR compara lo que vio y una copia tardía choca sola.
 */

import { decimalesDe, normalizarNumero } from '@/utils/leerNumero'
import { centavosDelRenglon } from './impuestoDeLaOrden'

export type RenglonDelEnvio = {
  itemId: string
  receivedQuantity: number
  /**
   * «Ya recibidos» que la pantalla enseñaba al capturar el renglón (hz:b269897f:D1): el SERVIDOR lo compara con la orden bloqueada y,
   * si otra entrega lo movió, contesta «La orden cambió» sin escribir.
   */
  quantityReceivedBefore: number
  /**
   * «Pesar en báscula» (hz:8c61d087:D1): una por captura. El SERVIDOR revisa que lo recibido sea la suma de lo que entró de cada una
   * (bruto − empaque vacío, o la nota si es menor) y las guarda.
   */
  pesadas?: Pesada[]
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
 * del SERVIDOR, la misma de «cada renglón al centavo» (D56: redondear dos veces mandaba $1.0049999 a $1.01).
 */
export function subtotalesPartidos(total: number, precio: number, recibido: number) {
  const centavos = centavosDelRenglon(recibido, precio)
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

/**
 * «Pesar en báscula» (CEDIS fase 1, hz:8c61d087:D1): lo que marcó la báscula (la suma de las pesadas) y lo que pesa el cartón de
 * todos los empaques, en la unidad del renglón. El SERVIDOR revisa que lo que se recibe sea exactamente bruto − empaque vacío.
 */
/** `nota`: lo que cobra el proveedor en su nota, en la unidad del renglón (opcional). Con ella entra lo menor entre la nota y el neto. */
export type Pesada = { empaques: number; bruto: number; empaqueVacio: number; nota?: number }

/** Unidades de peso (espejo de `UNIT_METADATA` del SERVIDOR con tipo WEIGHT). */
const UNIDADES_DE_PESO = new Set(['MILLIGRAM', 'GRAM', 'KILOGRAM', 'TON', 'OUNCE', 'POUND'])

/** ¿Cantidad × contenido cabe en los 3 decimales del inventario? En enteros exactos: 3 decimales de la cantidad y 6 del contenido. */
export const cabeEnMilesimas = (cantidad: string | number, factor: string | number) =>
  (BigInt(Math.round(Number(cantidad) * 1000)) * BigInt(Math.round(Number(factor) * 1_000_000))) % BigInt(1_000_000) === BigInt(0)

/**
 * Se pesa un insumo por peso, comprado en kilos (gramos…) o en cajas de ese insumo, como lo acepta el SERVIDOR (hz:8c61d087:D1). En
 * cajas, lo pedido (la cantidad ORIGINAL × el contenido de la caja) tiene que caber en 3 decimales: con más, el SERVIDOR no deja pesarlo
 * y el renglón se recibe por cajas (Codex r10).
 */
export const sePuedePesar = (item: {
  rawMaterialId?: string | null
  presentationName?: string | null
  presentationFactor?: string | number | null
  unit?: string | null
  quantityOrdered: string | number
}) => {
  if (!item.rawMaterialId || !item.unit || !UNIDADES_DE_PESO.has(item.unit)) return false
  if (!item.presentationName) return true
  const factor = Number(item.presentationFactor)
  return factor > 0 && cabeEnMilesimas(item.quantityOrdered, factor)
}

/** Lo que pesa TODO el cartón: 0 o más, a lo más 3 decimales, o `null` si está en blanco o no se puede leer. */
export function leerCarton(texto: string): number | null {
  const limpio = normalizarNumero(texto)
  return limpio === null || decimalesDe(limpio) > 3 ? null : Number(limpio)
}

/**
 * El cartón total que se sugiere en un renglón en cajas: cajas × empaque vacío, a 3 decimales (los que guarda el inventario) y sin el
 * ruido del flotante. Es texto: lo que se pinta en el campo es exactamente lo que se guarda (Codex r11 N4). `null` sin cajas.
 */
export function cartonSugerido(cajas: string, vacioPorCaja: string | number): string | null {
  if (!/^\d+$/.test(cajas.trim()) || Number(cajas) < 1) return null
  return String(Math.round((Number(cajas) * Math.round(Number(vacioPorCaja) * 1_000_000)) / 1000) / 1000)
}

/**
 * La cuenta de la báscula en milésimas exactas (1,149.5 + 47.34 − 100 = 1,096.84, sin el ruido del flotante). `cajas` va en blanco en un
 * renglón en kilos. `null` si algo falta o no se puede leer; `neto` puede salir en 0 o menos (el cartón pesa más que la báscula) y quien
 * pinta lo dice.
 */
export function cuentaDeLaBascula(pesadas: string[], cajas: string, carton: string): { pesada: Pesada; neto: number } | null {
  // Todas las pesadas se leen: una en blanco se escribe o se quita, no se salta (Codex r12 #1).
  const leidas = pesadas.map(cantidadQueLlego)
  const vacio = leerCarton(carton)
  if (leidas.some(p => p === null) || vacio === null || !/^\d*$/.test(cajas.trim())) return null
  const brutoM = leidas.reduce((suma: number, p) => suma + Math.round(p! * 1000), 0)
  const vacioM = Math.round(vacio * 1000)
  return { pesada: { empaques: Number(cajas), bruto: brutoM / 1000, empaqueVacio: vacioM / 1000 }, neto: (brutoM - vacioM) / 1000 }
}

/**
 * Lo que entra según la nota del proveedor (el cliente, 14-dic: «se paga lo que dice la nota»; si la báscula da menos, «se le
 * descuenta de la nota»): lo menor entre la nota y el neto. Sin nota, el neto. `null` si la nota no se puede leer.
 */
export function conLaNota(neto: number, notaTexto: string): { entra: number; nota?: number } | null {
  if (notaTexto.trim() === '') return { entra: neto }
  const nota = cantidadQueLlego(notaTexto)
  if (nota === null) return null
  return { entra: Math.min(Math.round(neto * 1000), Math.round(nota * 1000)) / 1000, nota }
}
