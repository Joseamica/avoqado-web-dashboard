import { llaveNueva } from '@/lib/llaveDeEnvio'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'

/**
 * hz:16b4e757:D3 · «Redimir» y «Ajustar» mueven créditos que el cliente ya pagó. Con cada intento viajan dos cosas, y decide el SERVIDOR:
 * - su `Idempotency-Key`: si se perdió la respuesta, repetir ESE intento contesta lo que ya se hizo;
 * - `visto`, cuántos enseñaba la pantalla: si ya son otros (los movió otra pestaña, otra computadora, la caja o la clienta), no mueve nada y
 *   dice cuántos quedan.
 * Con las dos, repetir un intento siempre es seguro: no hay candados entre pestañas, y ninguna adivina por su cuenta cómo terminó.
 *
 * Aquí se recuerda el intento completo, por saldo, hasta que haya una respuesta cierta: lo siguiente que se manda sobre ese saldo es ESE. Se
 * guarda ANTES de mandarlo y en `localStorage`, como «Pagar ahora» (`lib/hybridIntent.ts`): aguanta recargar, la sesión vencida, cerrar
 * sesión y cerrar el navegador, y lo ven todas las pestañas. Vale 24 h desde el último envío; después decide la persona con el saldo real
 * a la vista (uno de hace semanas terminaría un ajuste que ya se corrigió de otra forma).
 *
 * No es `useEnvioUnico`: ahí un 401, 403 o 429 después de la duda suelta la llave, y sus datos no se guardan.
 */
export type IntentoDeCredito = { clave: string; quantity: number; reason: string; visto: number }
type Guardado = IntentoDeCredito & { enviadoEn: number }

const VIGENCIA_MS = 24 * 60 * 60 * 1000
const llaveLocal = (id: string) => `avq_credito_sin_confirmar_v1:${id}`
/** Sólo lo que el navegador no dejó guardar (almacenamiento lleno o bloqueado): dura lo que la página. */
const enMemoria = new Map<string, Guardado>()

/** Sólo para las pruebas: la memoria, que es lo que se lleva una recarga. */
export const olvidarIntentos = () => enMemoria.clear()

const vigente = (g?: Guardado) => (g && Date.now() - g.enviadoEn <= VIGENCIA_MS ? g : undefined)

/** Lo que se mandó sobre este saldo y sigue sin una respuesta cierta. Primero el del navegador, que ven todas las pestañas: así no se pisa. */
export const intentoEnDuda = (id: string): IntentoDeCredito | undefined => enElNavegador(id) ?? vigente(enMemoria.get(id))

function enElNavegador(id: string): Guardado | undefined {
  try {
    const { clave, quantity, reason, visto, enviadoEn } = JSON.parse(localStorage.getItem(llaveLocal(id)) ?? '{}')
    if (typeof clave !== 'string' || typeof reason !== 'string' || [quantity, visto, enviadoEn].some(n => typeof n !== 'number'))
      return undefined
    const guardado = vigente({ clave, quantity, reason, visto, enviadoEn })
    if (!guardado) localStorage.removeItem(llaveLocal(id))
    return guardado
  } catch {
    return undefined // bloqueado o ilegible: no hay nada que terminar
  }
}

function guardar(id: string, intento: IntentoDeCredito) {
  const guardado = { ...intento, enviadoEn: Date.now() }
  try {
    localStorage.setItem(llaveLocal(id), JSON.stringify(guardado))
  } catch {
    enMemoria.set(id, guardado)
  }
}

/** Sólo lo cierra su propia llave, y en cada lugar por separado: en el navegador puede estar el de otra pestaña. */
function cerrar(id: string, clave: string) {
  if (enMemoria.get(id)?.clave === clave) enMemoria.delete(id)
  if (enElNavegador(id)?.clave === clave) localStorage.removeItem(llaveLocal(id))
}

/**
 * Manda `pedido`. Con `clave` es el intento sin confirmar que la persona tiene enfrente, y se termina ESE; sin ella es un movimiento nuevo.
 * Si hay sin confirmar uno que no está viendo, no manda nada y falla: quien llama enseña ése, con `intentoEnDuda`.
 */
export async function enviarIntento(
  id: string,
  pedido: Omit<IntentoDeCredito, 'clave'> & { clave?: string },
  enviar: (intento: IntentoDeCredito) => Promise<void>,
): Promise<void> {
  const pendiente = intentoEnDuda(id)
  if (pendiente && pendiente.clave !== pedido.clave) throw new Error('Hay otro movimiento sin confirmar')
  const intento = { ...pedido, clave: pedido.clave ?? llaveNueva() }
  guardar(id, intento)
  try {
    await enviar(intento)
  } catch (error) {
    // La sesión vencida (401) y el permiso (403) se contestan antes de mirar la llave. El 403 sólo es un «no» si nada se había perdido
    // antes: ni el toque anterior, ni el envío que `src/api.ts` acaba de repetir solo (`_retry`).
    const { response, config } = error as { response?: { status?: number }; config?: { _retry?: unknown } }
    const sinMirarla = response?.status === 401 || (response?.status === 403 && (!!pedido.clave || config?._retry === true))
    if (!sinRespuestaClara(error) && !sinMirarla) cerrar(id, intento.clave)
    // La duda es de quien mandó: si otra pestaña ya tuvo su respuesta y lo borró, aquí sigue sin saberse.
    else if (!intentoEnDuda(id)) guardar(id, intento)
    throw error
  }
  cerrar(id, intento.clave)
}
