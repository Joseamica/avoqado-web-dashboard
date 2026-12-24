type SucursalDeLaSesion = { status?: string | null; role?: string | null; organizationId?: string | null }

/**
 * ¿Sólo tiene su propia alta sin terminar? Entonces entra al asistente (/setup) y no a un panel.
 *
 * `onboardingCompleted` no basta: las organizaciones de antes de ese campo también lo traen en falso aunque ya vendan, así que además
 * todo lo que tiene debe ser su sucursal provisional (ONBOARDING, suya). Una sucursal a la que la invitaron NO es su alta aunque
 * tampoco esté activada: se reconoce porque no es dueña ahí o porque es de otra organización (hz:99e19f75:D5).
 * Se compara con `=== false`: si el campo no viene (SERVIDOR viejo), no se manda a nadie al asistente.
 */
export function soloTieneSuAltaAMedias(user: { onboardingCompleted?: boolean; venues?: SucursalDeLaSesion[] }): boolean {
  if (user.onboardingCompleted !== false) return false
  const sucursales = user.venues ?? []
  const provisionales = sucursales.every(v => (!v.status || v.status === 'ONBOARDING') && (!v.role || v.role === 'OWNER'))
  return provisionales && new Set(sucursales.map(v => v.organizationId)).size <= 1
}
