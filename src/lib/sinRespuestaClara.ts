/**
 * Sin respuesta, 5xx, 408, 429, el «en curso» del SERVIDOR o el «no» de un intermediario (los nuestros siempre traen `message`): no se sabe si
 * entró. Los demás 4xx sí son una respuesta clara.
 */
export function sinRespuestaClara(error: unknown): boolean {
  const respuesta = (error as { response?: { status?: number; data?: { error?: unknown; message?: unknown } } }).response
  const status = respuesta?.status
  if (status === undefined || status >= 500 || status === 408 || status === 429) return true
  return typeof respuesta?.data?.message !== 'string' || respuesta.data.error === 'IDEMPOTENCY_IN_FLIGHT'
}

/** Entró otra persona en este navegador (`guardadoSeguro.ts`): un lote se detiene ahí, o lo que falta saldría a su nombre. */
export const cambioLaCuenta = (error: unknown): boolean =>
  (error as { response?: { data?: { code?: unknown } } } | undefined)?.response?.data?.code === 'GUARDADO_OTRA_SESION'

/**
 * Para un guardado que se repetiría a mano: `guardadoSinConfirmar`, o contestó un intermediario y no el SERVIDOR (sin `message`, o un 502-504
 * sin código nuestro). «ServiceUnavailable» es el del SERVIDOR cuando no pudo ver la sesión: ésa no llegó a guardar.
 */
export function noSeSabeSiEntro(error: unknown): boolean {
  const { status, data } =
    (error as { response?: { status?: number; data?: { code?: unknown; error?: unknown; message?: unknown } } }).response ?? {}
  return (
    guardadoSinConfirmar(error) ||
    typeof data?.message !== 'string' ||
    ([502, 503, 504].includes(status!) && !data.code && data.error !== 'ServiceUnavailable')
  )
}

/** No hubo respuesta, o el panel averiguó y no se puede saber (`guardadoSeguro.ts`). Un 5xx del SERVIDOR no entra aquí. */
export function guardadoSinConfirmar(error: unknown): boolean {
  const respuesta = (error as { response?: { data?: { code?: unknown } } }).response
  return !respuesta || ['GUARDADO_POR_CONFIRMAR', 'GUARDADO_SIN_SABER', 'GUARDADO_OTRA_SESION'].includes(String(respuesta.data?.code))
}
