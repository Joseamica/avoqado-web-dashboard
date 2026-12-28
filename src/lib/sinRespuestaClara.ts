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

/** No hubo respuesta, y lo que contestó `guardadoSeguro.ts` es que todavía no se sabe si se guardó. Un 5xx del SERVIDOR no entra aquí. */
export function guardadoSinConfirmar(error: unknown): boolean {
  const respuesta = (error as { response?: { data?: { code?: unknown } } }).response
  return !respuesta || respuesta.data?.code === 'GUARDADO_POR_CONFIRMAR' || respuesta.data?.code === 'GUARDADO_SIN_SABER'
}
