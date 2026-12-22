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

const abiertos = new Map<string, IntentoDeCredito>()

export const intentoAbierto = (id: string): IntentoDeCredito | undefined => abiertos.get(id)

/** Sólo para las pruebas. */
export const olvidarIntentos = () => abiertos.clear()

export async function enviarIntento(
  id: string,
  datos: Omit<IntentoDeCredito, 'clave'>,
  enviar: (intento: IntentoDeCredito) => Promise<void>,
): Promise<void> {
  const previo = abiertos.get(id)
  const intento = previo ?? { clave: crypto.randomUUID(), ...datos }
  abiertos.set(id, intento)
  try {
    await enviar(intento)
    abiertos.delete(id)
  } catch (error) {
    // Un 401 o 403 se contesta antes de mirar la llave: si ya había un envío en duda, no dice nada de él.
    const status = (error as { response?: { status?: number } }).response?.status
    const noLoDice = !!previo && (status === 401 || status === 403)
    if (!sinRespuestaClara(error) && !noLoDice) abiertos.delete(id)
    throw error
  }
}
