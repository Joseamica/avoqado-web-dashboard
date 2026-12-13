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

type Memberships = Pick<User, 'organizationMemberships'>['organizationMemberships']

/**
 * El id de la org que nombra un slug de marca blanca (`/wl/organizations/:orgSlug`): primero el slug de sus sucursales o de
 * la membresía (una org sin sucursales en el perfil), y sólo si no hay ninguno, una liga vieja que trae el id. Así un slug
 * igual al id de OTRA org no la suplanta (Codex r1 y r2, hz:f65dda20:D4). `null` si no sale de nada.
 */
export function findOrganizationIdBySlug(allVenues: OrgVenue[], memberships: Memberships, slug: string | null | undefined): string | null {
  if (!slug) return null
  const bySlug =
    allVenues.find(v => v.organization?.slug === slug)?.organizationId ??
    memberships?.find(m => m.organizationSlug === slug)?.organizationId
  if (bySlug) return bySlug
  const isKnownId =
    allVenues.some(v => v.organizationId === slug || v.organization?.id === slug) || !!memberships?.some(m => m.organizationId === slug)
  return isKnownId ? slug : null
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
  /** `slug` sólo en `/wl/organizations/:orgSlug`; en lo demás llega el id. */
  kind: 'id' | 'slug' = 'id',
): boolean {
  if (user?.role === 'SUPERADMIN') return true
  const organizationId = kind === 'slug' ? findOrganizationIdBySlug(allVenues, user?.organizationMemberships, orgIdentifier) : orgIdentifier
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

/**
 * ¿El selector de sucursales enseña el encabezado de esta org (con «Ir a org» si puede entrar)? Como hasta hoy: con dos o
 * más sucursales visibles. Y además la dueña por membresía sin ficha OWNER en esa org (sus fichas dicen ADMIN), que con una
 * sola tienda visible nunca encontraba su entrada (hz:f65dda20:D4, dirección C). Quien tiene ficha OWNER sigue igual.
 */
export function enseñaLaOrgEnElSelector(
  user: Pick<User, 'role' | 'organizationMemberships'> | null | undefined,
  allVenues: OrgVenue[],
  organizationId: string,
  sucursalesVisibles: number,
): boolean {
  if (sucursalesVisibles > 1) return true
  const tieneFichaOwner = allVenues.some(v => v.organizationId === organizationId && v.role === StaffRole.OWNER)
  return !tieneFichaOwner && isOrganizationOwner(user, organizationId) && user?.role !== 'SUPERADMIN'
}

/** ¿Es dueña de alguna organización por su membresía? Para agrupar el selector por organización como a cualquier dueña. */
export const esDuenaDeAlgunaOrg = (user: Pick<User, 'organizationMemberships'> | null | undefined): boolean =>
  !!user?.organizationMemberships?.some(m => m.role === 'OWNER')

/**
 * Las organizaciones de las que es dueña por membresía y que no tienen ni una sucursal en su perfil: los desplegables arman
 * sus grupos con sucursales y estas nunca salían, aunque su liga sí abre (Codex r7 #2, hz:f65dda20:D4).
 */
export function orgsDeDuenaSinSucursales(
  user: Pick<User, 'organizationMemberships'> | null | undefined,
  allVenues: OrgVenue[],
): Array<{ orgId: string; orgName: string }> {
  return (user?.organizationMemberships ?? [])
    .filter(m => m.role === 'OWNER' && !allVenues.some(v => v.organizationId === m.organizationId))
    .map(m => ({ orgId: m.organizationId, orgName: m.organizationName }))
}
