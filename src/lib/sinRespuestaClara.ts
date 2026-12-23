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
