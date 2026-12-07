/**
 * hz:ea4f509b:D2 (dirección A del founder, 7-dic): una respuesta DUDOSA (no llegó, se acabó su plazo o el SERVIDOR falló con un 5xx)
 * no dice si el cambio quedó. La pantalla no lo deduce: reenvía la MISMA petición (mismo cuerpo y misma llave, que el SERVIDOR
 * reconoce) durante un rato corto y, si sigue dudosa, lanza el último error para que quien llama enseñe cómo quedó todo ahora.
 */
export function esRespuestaDudosa(error: unknown): boolean {
  const respuesta = (error as { response?: { status?: number } } | undefined)?.response
  return !respuesta || (respuesta.status ?? 0) >= 500
}

/**
 * Unos 10 s en total y a lo más 3 envíos. `enviar` recibe el plazo de ESE envío (ms) y debe cortarlo al vencer. No empieza un envío
 * con menos de `minimoMs` por delante: con la red lenta (3 s por respuesta) no alcanzaría y sólo alargaría la espera.
 */
export async function conReenvioCorto<T>(
  enviar: (plazoMs: number) => Promise<T>,
  { totalMs = 12_000, plazoMs = 7_000, minimoMs = 3_000, envios = 3, pausaMs = 500 } = {},
): Promise<T> {
  const fin = Date.now() + totalMs
  for (let n = 1; ; n++) {
    try {
      return await enviar(Math.min(plazoMs, fin - Date.now()))
    } catch (error) {
      if (!esRespuestaDudosa(error) || n >= envios || fin - Date.now() < pausaMs + minimoMs) throw error
      await new Promise(resolve => setTimeout(resolve, pausaMs))
    }
  }
}
