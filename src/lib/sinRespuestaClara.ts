/** Sin respuesta, 5xx, 408, 429 o el «en curso» del SERVIDOR: no se sabe si entró. Un 4xx es una respuesta clara. */
export function sinRespuestaClara(error: unknown): boolean {
  const respuesta = (error as { response?: { status?: number; data?: { error?: unknown } } }).response
  const status = respuesta?.status
  if (status === undefined) return true
  return status >= 500 || status === 408 || status === 429 || respuesta?.data?.error === 'IDEMPOTENCY_IN_FLIGHT'
}
