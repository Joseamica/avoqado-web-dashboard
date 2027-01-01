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
 * El SERVIDOR lo negó por el plan del negocio (no lo trae, prueba vencida o suspendida; `checkFeatureAccess`), no por los permisos de la
 * persona: «no tienes permiso» sería mentira.
 */
export function rechazoDelPlan(error: unknown): boolean {
  const cuerpo = (error as { response?: { data?: Record<string, unknown> | null } } | null)?.response?.data
  return cuerpo?.subscriptionRequired === true || cuerpo?.trialExpired === true || cuerpo?.suspended === true
}

/**
 * Lo que cada intento le pasa a axios: el plazo que queda, `_retry`, que apaga el reintento de red de `src/api.ts`, y el `signal` de
 * TanStack: una lectura que se queda sin pantallas se cancela y la siguiente pide la suya (hz:a3cf9914:D25).
 */
export type ConfigDeLectura = { timeout: number; _retry?: boolean; signal?: AbortSignal }

const esDefinitivo = (error: unknown) => {
  const status = (error as { response?: { status?: number } } | null)?.response?.status ?? 0
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

/**
 * Una lectura con UN plazo total (30 s por defecto), reintentos incluidos: cada intento sólo espera lo que queda. Con `retry` por
 * intento, un 503 lento repetido dejaba ~2 min en gris antes de «Reintentar» (Codex r17 #7). Úsala con `retry: false` en la
 * consulta. No reintenta un «sin permiso», otro 4xx (contestaría lo mismo; un 408 o un 429 sí) ni un plazo agotado.
 */
export function leerConPlazoTotal<T>(leer: (config: ConfigDeLectura) => Promise<T>, plazoMs = 30_000, ahora: () => number = Date.now) {
  return async (contexto?: { signal?: AbortSignal }): Promise<T> => {
    const signal = contexto?.signal
    const fin = ahora() + plazoMs
    for (let intento = 0; ; intento++) {
      try {
        // `_retry`: el reintento de red de `src/api.ts` repetía con los 30 s completos y la lectura podía tardar 60 s (Codex r18 #8);
        // aquí cada reintento ya espera sólo lo que queda.
        return await leer({ timeout: Math.max(1, fin - ahora()), _retry: true, signal })
      } catch (error) {
        const queda = fin - ahora()
        const espera = 500 * 2 ** intento // a los 0, 0.5, 1.5 y 3.5 s
        const plazo = (error as { code?: string } | null)?.code === 'ECONNABORTED'
        // Cancelada por TanStack (nadie la mira o `cancelQueries`): no se reintenta.
        if (signal?.aborted || plazo || esDefinitivo(error) || intento >= 3 || queda <= espera + 1_000) throw error
        await new Promise(r => setTimeout(r, espera))
        if (ahora() >= fin) throw error // la pestaña estaba dormida y despertó tarde
      }
    }
  }
}
