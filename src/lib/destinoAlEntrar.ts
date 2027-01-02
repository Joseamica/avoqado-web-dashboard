import { isOrganizationOwner } from '@/lib/permissions/organizationOwner'
import { ROLE_HIERARCHY } from '@/lib/permissions/roleHierarchy'
import type { User } from '@/types'

const nivel = (role?: string | null) => (ROLE_HIERARCHY as Record<string, number>)[role ?? ''] ?? 0

/** La sucursal por omisión: la última usada, si no la de mayor puesto (si empatan, la primera). */
export function sucursalPorOmision<V extends { slug: string; role?: string | null }>(venues: V[], ultimoSlug: string | null): V | null {
  return venues.find(v => v.slug === ultimoSlug) ?? [...venues].sort((a, b) => nivel(b.role) - nivel(a.role))[0] ?? null
}

/** A qué panel entra el dueño de varias sucursales; `null` = a su sucursal. Lo decide el SERVIDOR; si no lo sabe, no se le espera. */
export function destinoDelPanel(user: Pick<User, 'role' | 'businessPanel' | 'organizationMemberships'> | null): string | null {
  // Con otro puesto más alto en la sesión no es la entrada de una dueña: se queda donde entraba.
  const entrada = user?.role === 'OWNER' ? user.businessPanel?.entry : null
  if (!entrada) return null
  // El SERVIDOR de antes mandaba ahí a la dueña de dos sucursales de un negocio ajeno, y su portero la regresaría aquí.
  if (entrada.kind === 'ORGANIZATION' && !isOrganizationOwner(user, entrada.organizationId)) return null
  return entrada.kind === 'ALL' ? '/my-businesses' : `/organizations/${entrada.organizationId}`
}
