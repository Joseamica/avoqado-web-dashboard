import { useCallback, useRef, useState } from 'react'

import { PLAZO_DE_UN_CAMBIO } from './respuestaDudosa'

/**
 * D1 (founder 13-nov: «A, una ventana = un folio»): la llave (`idempotencyKey`) de un reembolso o de un pago manual del panel.
 *
 * - La llave NACE al abrir la ventana y se QUEDA mientras siga abierta. Todo lo que salga de esa ventana la lleva: el doble clic
 *   (que además frena `useCandado`), el reenvío automático tras un corte (D6 repite un POST con llave) y el «intentar otra vez» de
 *   la persona tras quedar en duda. Si el primero sí entró, el SERVIDOR devuelve el mismo y no registra otro; si cambió algún dato,
 *   contesta 409 `IDEMPOTENCY_KEY_REUSED` (`esFolioDeOtraOperacion`): ya se había registrado, no se duplica.
 * - Un éxito CONFIRMADO estrena llave (`estrenar`): lo siguiente en esa ventana es otra operación.
 * - Cerrar y volver a abrir la ventana estrena llave: cuenta como otra operación. Por eso el aviso de duda pide revisar antes.
 * - No se recuerda nada entre ventanas, pestañas ni recargas (era la opción B, que Codex tumbó tres veces).
 */

/**
 * UUID v4: 36 caracteres de hex y guiones, dentro de lo que acepta el servidor (`^[A-Za-z0-9_-]{8,64}$`). Fuera de HTTPS (el panel por
 * HTTP desde otro aparato de la red) el navegador no da `randomUUID`: 16 bytes de `getRandomValues` en hex (32), que nunca truena
 * (hz:ea4f509b:D2, Codex r12 #8).
 */
export const llaveNueva = (): string =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')

/** hz:0e9fdf20:D1: cada toque sobre el anticipo lleva su propia llave: con la misma, un envío fallido se repetiría 24 h. */
export const conLlave = () => ({ ...PLAZO_DE_UN_CAMBIO, headers: { 'Idempotency-Key': llaveNueva() } })

/** La llave de la ventana: nace al abrirla y se queda mientras esté abierta; `estrenar()` la cambia tras un éxito confirmado. */
export function useLlaveDeLaVentana(abierta: boolean) {
  const [llave, setLlave] = useState(llaveNueva)
  const [abiertaAntes, setAbiertaAntes] = useState(abierta)
  // Ajuste durante el render (patrón de React para «estado que depende de una prop»): al reabrir, folio nuevo ANTES de pintar.
  if (abierta !== abiertaAntes) {
    setAbiertaAntes(abierta)
    if (abierta) setLlave(llaveNueva())
  }
  const estrenar = useCallback(() => setLlave(llaveNueva()), [])
  return { llave, estrenar }
}

/** Lo más que tarda el segundo clic de un doble clic (o el segundo toque en una tableta) después de la respuesta del primero. */
export const RATO_DEL_DOBLE_CLIC_MS = 500

/**
 * Candado síncrono contra el doble clic del mismo instante: `isPending` de TanStack Query llega tarde. Con `retenerMs`, tras
 * terminar BIEN se queda cerrado ese rato: si la respuesta llegó antes del segundo clic de un doble clic, ese clic mandaba otra vez
 * lo mismo mientras la ventana se cerraba (hz:4f44541a:D8). Si el trabajo falla se abre al momento: la persona quiere reintentar.
 */
export function useCandado(retenerMs = 0) {
  const ocupado = useRef(false)
  return useCallback(
    async <T,>(trabajo: () => Promise<T>): Promise<T | undefined> => {
      if (ocupado.current) return undefined
      ocupado.current = true
      let salioBien = false
      try {
        const resultado = await trabajo()
        salioBien = true
        return resultado
      } finally {
        if (salioBien && retenerMs > 0) setTimeout(() => (ocupado.current = false), retenerMs)
        else ocupado.current = false
      }
    },
    [retenerMs],
  )
}

/** El servidor ya tiene esta llave con OTROS datos: lo primero (que quedó en duda) sí entró. No se duplica. */
export function esFolioDeOtraOperacion(error: unknown): boolean {
  const respuesta = (error as { response?: { status?: number; data?: { code?: unknown } } } | undefined)?.response
  return respuesta?.status === 409 && respuesta.data?.code === 'IDEMPOTENCY_KEY_REUSED'
}
