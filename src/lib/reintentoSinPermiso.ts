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
 * El plazo de una lectura de «Roles y permisos», «Equipo» y los nombres de los puestos: lo pone axios (`timeout`), con `retry: false`
 * en la consulta. Así la tabla nunca se queda en gris más de esto, sin bucle propio de reintentos (hz:a3cf9914:D25, opción C).
 */
export const PLAZO_DE_LECTURA = 30_000
