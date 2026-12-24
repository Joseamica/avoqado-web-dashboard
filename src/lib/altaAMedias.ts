type DeUnaOrganizacion = { organizationId?: string | null }
type SucursalDeLaSesion = DeUnaOrganizacion & { status?: string | null; role?: string | null }

/**
 * ¿Sólo tiene su propia alta sin terminar? Entonces entra al asistente (/setup) y no a un panel.
 *
 * `onboardingCompleted` no basta: las organizaciones de antes de ese campo también lo traen en falso aunque ya vendan, así que además
 * todo lo que tiene debe ser provisional (ONBOARDING, suya). Y registrarse crea UNA organización: si es dueña de dos, alguien la metió a
 * la otra y esa sucursal no es su alta, aunque tampoco esté activada (hz:99e19f75:D5). Sólo cuentan las que son suyas: a quien ya
 * quitaron de un equipo le queda la membresía de empleada, y le toca volver a su alta.
 * Se compara con `=== false`: si el campo no viene (SERVIDOR viejo), no se manda a nadie al asistente.
 */
export function soloTieneSuAltaAMedias(user: {
  onboardingCompleted?: boolean
  venues?: SucursalDeLaSesion[]
  organizationMemberships?: (DeUnaOrganizacion & { role?: string | null })[]
}): boolean {
  if (user.onboardingCompleted !== false) return false
  const sucursales = user.venues ?? []
  if (!sucursales.every(v => (!v.status || v.status === 'ONBOARDING') && (!v.role || v.role === 'OWNER'))) return false
  const suyas = (user.organizationMemberships ?? []).filter(m => m.role === 'OWNER')
  return new Set([...suyas, ...sucursales].map(o => o.organizationId)).size <= 1
}
