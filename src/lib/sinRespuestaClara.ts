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

type RespuestaDelPanel = { response?: { data?: { code?: unknown; message?: string } } } | null | undefined

/** Lo que dice el panel de un guardado que averiguó él (`guardadoSeguro.ts`); de cualquier otro error, nada. Va en lugar de un «No se pudo guardar» fijo. */
export function motivoDelPanel(error: unknown): string | undefined {
  const data = (error as RespuestaDelPanel)?.response?.data
  return typeof data?.code === 'string' && data.code.startsWith('GUARDADO_') ? data.message : undefined
}

/** No hubo respuesta, o lo que contestó `guardadoSeguro.ts` no es un «no se guardó»: no se sabe, o sí llegó. Un 5xx del SERVIDOR no entra aquí. */
export function guardadoSinConfirmar(error: unknown): boolean {
  const respuesta = (error as { response?: { data?: { code?: unknown } } }).response
  return !respuesta || ['GUARDADO_POR_CONFIRMAR', 'GUARDADO_SIN_SABER', 'GUARDADO_SI_LLEGO'].includes(String(respuesta.data?.code))
}

/** El panel ya esperó y no supo si éste quedó: en una cadena, mandar los que siguen sería esperar otros 5 minutos por cada uno. */
export const sigueEnDuda = (error: unknown): boolean => motivoDelPanel(error) !== undefined && guardadoSinConfirmar(error)
