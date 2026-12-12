import { StaffRole, type User, type Venue } from '@/types'

/**
 * ¿Esta persona es DUEÑA de la organización? La misma regla que el servidor (`requireOrgOwner` /
 * `esDuenoDeEstaOrganizacionOSuperadmin`): un superadmin, o una membresía de ORGANIZACIÓN con rol
 * OWNER (`user.organizationMemberships`, que el servidor arma sólo con filas activas).
 *
 * Ser OWNER de una sucursal de la org NO basta — eso es lo que mira `OrganizationLayout` para dejar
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

type OrgVenue = Pick<Venue, 'organizationId' | 'role'> & { organization?: { id?: string; slug?: string } | null }

/** El id de la organización de la URL (`/organizations/:orgId` o el slug de `/wl/organizations/:orgSlug`). */
export function resolveOrganizationId(allVenues: OrgVenue[], orgIdentifier: string | null | undefined): string | null {
  if (!orgIdentifier) return null
  // Primero el id exacto y sólo después el slug: un slug que coincida con el id de OTRA org no la suplanta.
  if (allVenues.some(v => v.organizationId === orgIdentifier || v.organization?.id === orgIdentifier)) return orgIdentifier
  return allVenues.find(v => v.organization?.slug === orgIdentifier)?.organizationId ?? orgIdentifier
}

/**
 * ¿Puede abrir las pantallas de la organización (`OwnerProtectedRoute`, `OrganizationLayout`)? La regla con la que el
 * SERVIDOR ya le hereda OWNER en cada sucursal (`esDuenoDeLaOrganizacion`): superadmin, la ficha OWNER en una sucursal
 * de la org (la cuenta vieja, como hasta hoy) o la membresía OWNER de la organización aunque sus fichas sean de ADMIN
 * (hz:f65dda20:D4). Cada pantalla y cada acción siguen con su propio candado en el servidor.
 */
export function canEnterOrganization(
  user: Pick<User, 'role' | 'organizationMemberships'> | null | undefined,
  allVenues: OrgVenue[],
  orgIdentifier: string | null | undefined,
): boolean {
  if (user?.role === 'SUPERADMIN') return true
  const organizationId = resolveOrganizationId(allVenues, orgIdentifier)
  if (!organizationId) return false
  if (allVenues.some(v => v.organizationId === organizationId && v.role === StaffRole.OWNER)) return true
  return isOrganizationOwner(user, organizationId)
}

/** La primera organización que puede abrir (para redirigir desde una org ajena o sin id en la URL). */
export function firstEnterableOrganizationId(
  user: Pick<User, 'role' | 'organizationMemberships'> | null | undefined,
  allVenues: OrgVenue[],
): string | null {
  const ownerVenue = allVenues.find(v => v.role === StaffRole.OWNER)
  if (ownerVenue?.organizationId) return ownerVenue.organizationId
  return user?.organizationMemberships?.find(m => m.role === 'OWNER')?.organizationId ?? null
}
