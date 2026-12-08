/**
 * `retry` para TanStack Query que NO reintenta un «no tienes permiso» (401/403).
 *
 * Reintentar un 403 no lo arregla: sólo multiplica peticiones y líneas `warn` en el servidor. El /full-testing del
 * 26-sep midió al Home de un rol sin permiso pidiendo `settlement-calendar` y `role-config` una y otra vez. Cualquier
 * otro fallo conserva los 3 reintentos por defecto de TanStack Query.
 */
export function reintentarSalvoSinPermiso(failureCount: number, error: unknown): boolean {
  if (esSinPermiso(error)) return false
  return failureCount < 3
}

export function esSinPermiso(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  return status === 401 || status === 403
}

/**
 * Una lectura con UN plazo total (30 s por defecto), reintentos incluidos: cada intento sólo espera lo que queda. Con `retry` por
 * intento, un 503 lento repetido dejaba ~2 min en gris antes de «Reintentar» (Codex r17 #7). Úsala con `retry: false` en la
 * consulta. No reintenta un «sin permiso» ni un plazo agotado.
 */
export function leerConPlazoTotal<T>(leer: (config: { timeout: number }) => Promise<T>, plazoMs = 30_000, ahora: () => number = Date.now) {
  return async (): Promise<T> => {
    const fin = ahora() + plazoMs
    for (let intento = 0; ; intento++) {
      try {
        return await leer({ timeout: Math.max(1, fin - ahora()) })
      } catch (error) {
        const espera = 500 * 2 ** intento
        const plazo = (error as { code?: string } | null)?.code === 'ECONNABORTED'
        if (plazo || esSinPermiso(error) || intento >= 2 || fin - ahora() <= espera + 1_000) throw error
        await new Promise(r => setTimeout(r, espera))
      }
    }
  }
}
