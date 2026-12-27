import { StaffRole, type User, type Venue } from '@/types'

/**
 * Los negocios de los que es dueña: los que dice el SERVIDOR (`businessPanel`) y los que tienen ahí una ficha suya de OWNER (con el
 * SERVIDOR de antes, sólo ésos). Quien es dueña del negocio puede tener ficha de ADMIN en sus sucursales. Decide qué negocios ve y abre;
 * lo que puede hacer en cada sucursal lo sigue diciendo su puesto ahí. Al SUPERADMIN, que entra a todos, lo aparta quien pregunta.
 */
export function negociosPropios(
  user: Pick<User, 'businessPanel'> | null | undefined,
  allVenues: Pick<Venue, 'organizationId' | 'role'>[],
): Set<string> {
  return new Set([
    ...(user?.businessPanel?.organizations ?? []).map(o => o.id),
    ...allVenues.filter(v => v.role === StaffRole.OWNER).map(v => v.organizationId),
  ])
}

/**
 * ¿Esta persona es DUEÑA de la organización? La misma regla que el servidor (`requireOrgOwner` /
 * `esDuenoDeEstaOrganizacionOSuperadmin`): un superadmin, o una membresía de ORGANIZACIÓN con rol
 * OWNER (`user.organizationMemberships`, que el servidor arma sólo con filas activas).
 *
 * Ser OWNER de una sucursal de la org NO basta — eso es lo que mira `negociosPropios` para dejar
 * entrar a la página, y por eso no sirve para las acciones que el servidor reserva al dueño de la
 * organización (migrar una terminal, cambiarle el comercio, borrarla de fábrica). Una sesión de un
 * servidor viejo sin `organizationMemberships` falla cerrado.
 */
export function isOrganizationOwner(
  user: Pick<User, 'role' | 'organizationMemberships'> | null | undefined,
  organizationId: string | null | undefined,
): boolean {
  if (user?.role === 'SUPERADMIN') return true
  if (!organizationId) return false
  return !!user?.organizationMemberships?.some(m => m.organizationId === organizationId && m.role === 'OWNER')
}
