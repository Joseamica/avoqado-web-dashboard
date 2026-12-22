import { llaveNueva } from '@/lib/llaveDeEnvio'
import { sinRespuestaClara } from '@/lib/sinRespuestaClara'

/**
 * hz:16b4e757:D3 · «Redimir» y «Ajustar» mueven créditos que el cliente ya pagó: cada intento lleva su `Idempotency-Key` y el SERVIDOR
 * la guarda en la fila del movimiento. Aquí se recuerda el intento completo, por saldo, hasta que haya una respuesta cierta: lo siguiente
 * que se manda sobre ese saldo es ESE intento. Nunca se compara el saldo para adivinar si se guardó: otra caja o la propia clienta lo
 * pudieron mover.
 *
 * Se guarda ANTES de mandarlo y en `localStorage`, como «Pagar ahora» (`lib/hybridIntent.ts`): aguanta recargar, la sesión vencida, cerrar
 * sesión y cerrar el navegador, y lo ven todas las pestañas. Vale 24 h desde el último envío; después decide la persona con el saldo real
 * a la vista (uno de hace semanas terminaría un ajuste que ya se corrigió de otra forma).
 *
 * No es `useEnvioUnico`: ahí un 401, 403 o 429 después de la duda suelta la llave, y sus datos no se guardan.
 */
export type IntentoDeCredito = { clave: string; quantity: number; reason: string }

const VIGENCIA_MS = 24 * 60 * 60 * 1000
const llaveLocal = (id: string) => `avq_credito_sin_confirmar_v1:${id}`
/** Sólo lo que el navegador no dejó guardar (almacenamiento lleno o bloqueado): dura lo que la página. */
const enMemoria = new Map<string, IntentoDeCredito>()

/** Sólo para las pruebas: la memoria, que es lo que se lleva una recarga. */
export const olvidarIntentos = () => enMemoria.clear()

/** Lo que se mandó sobre este saldo y sigue sin una respuesta cierta. */
export function intentoEnDuda(id: string): IntentoDeCredito | undefined {
  if (enMemoria.has(id)) return enMemoria.get(id)
  try {
    const { clave, quantity, reason, enviadoEn } = JSON.parse(localStorage.getItem(llaveLocal(id)) ?? '{}')
    if (typeof clave !== 'string' || typeof quantity !== 'number' || typeof reason !== 'string' || typeof enviadoEn !== 'number')
      return undefined
    if (Date.now() - enviadoEn <= VIGENCIA_MS) return { clave, quantity, reason }
    localStorage.removeItem(llaveLocal(id))
  } catch {
    /* bloqueado o ilegible: no hay nada que terminar */
  }
  return undefined
}

function guardar(id: string, intento: IntentoDeCredito) {
  try {
    localStorage.setItem(llaveLocal(id), JSON.stringify({ ...intento, enviadoEn: Date.now() }))
    enMemoria.delete(id)
  } catch {
    enMemoria.set(id, intento)
  }
}

/** Sólo lo cierra su propia llave: una respuesta tardía no borra el intento que otra pestaña dejó después. */
function cerrar(id: string, clave: string) {
  if (intentoEnDuda(id)?.clave !== clave) return
  enMemoria.delete(id)
  try {
    localStorage.removeItem(llaveLocal(id))
  } catch {
    /* bloqueado: sólo estaba en la memoria */
  }
}

/**
 * Manda `pedido`. Con `clave` es el intento sin confirmar que la persona tiene enfrente, y se termina ESE; sin ella es un movimiento nuevo.
 * Si hay guardado uno que no se le está enseñando (lo dejó otra pestaña), no manda nada: quien llama lo enseña primero.
 */
export async function enviarIntento(
  id: string,
  pedido: Omit<IntentoDeCredito, 'clave'> & { clave?: string },
  enviar: (intento: IntentoDeCredito) => Promise<void>,
): Promise<void> {
  const guardado = intentoEnDuda(id)
  if (guardado && guardado.clave !== pedido.clave) throw new Error('Hay otro movimiento de este saldo sin confirmar')
  const intento = { ...pedido, clave: pedido.clave ?? llaveNueva() }
  guardar(id, intento)
  try {
    await enviar(intento)
  } catch (error) {
    // Un 401 o 403 se contesta antes de mirar la llave: si ya había un envío perdido (el del toque anterior, o el que `src/api.ts`
    // acaba de repetir solo: `_retry`), no dice nada de él.
    const { response, config } = error as { response?: { status?: number }; config?: { _retry?: unknown } }
    const noLoDice = (!!pedido.clave || config?._retry === true) && (response?.status === 401 || response?.status === 403)
    if (!sinRespuestaClara(error) && !noLoDice) cerrar(id, intento.clave)
    throw error
  }
  cerrar(id, intento.clave)
}
