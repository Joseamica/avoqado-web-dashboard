import { sinRespuestaClara } from '@/lib/sinRespuestaClara'

/**
 * hz:16b4e757:D3 · «Redimir» y «Ajustar» mueven créditos que el cliente ya pagó: cada intento lleva su `Idempotency-Key` y el SERVIDOR
 * la guarda en la fila del movimiento. Lo que no tiene una respuesta cierta se queda aquí con su llave Y sus datos, por saldo: el
 * siguiente envío sobre ese saldo termina ESE intento, aunque se haya cerrado la ventana. Nunca se compara el saldo para adivinar si
 * se guardó: otra caja o la propia clienta lo pudieron mover.
 *
 * No es `useEnvioUnico`: ahí un 401, 403 o 429 después de la duda suelta la llave, y sus datos no se guardan.
 * ponytail: sólo en memoria; al recargar la página se lee el saldo de verdad.
 */
export type IntentoDeCredito = { clave: string; quantity: number; reason: string }

const enDuda = new Map<string, IntentoDeCredito>()

/** El intento de este saldo que sigue sin una respuesta cierta, también mientras se está terminando. */
export const intentoEnDuda = (id: string): IntentoDeCredito | undefined => enDuda.get(id)

/** Sólo para las pruebas. */
export const olvidarIntentos = () => enDuda.clear()

export async function enviarIntento(
  id: string,
  datos: Omit<IntentoDeCredito, 'clave'>,
  enviar: (intento: IntentoDeCredito) => Promise<void>,
): Promise<void> {
  const previo = enDuda.get(id)
  const intento = previo ?? { clave: crypto.randomUUID(), ...datos }
  try {
    await enviar(intento)
    enDuda.delete(id)
  } catch (error) {
    // Un 401 o 403 se contesta antes de mirar la llave: si ya había un envío perdido (el del toque anterior, o el que `src/api.ts`
    // acaba de repetir solo: `_retry`), no dice nada de él.
    const { response, config } = error as { response?: { status?: number }; config?: { _retry?: unknown } }
    const noLoDice = (!!previo || config?._retry === true) && (response?.status === 401 || response?.status === 403)
    if (sinRespuestaClara(error) || noLoDice) enDuda.set(id, intento)
    else enDuda.delete(id)
    throw error
  }
}
