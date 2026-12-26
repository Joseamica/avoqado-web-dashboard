import { ROLE_HIERARCHY } from '@/lib/permissions/roleHierarchy'
import type { BusinessPanel } from '@/services/auth.service'

const nivel = (role?: string | null) => (ROLE_HIERARCHY as Record<string, number>)[role ?? ''] ?? 0

/** La sucursal por omisión: la última usada, si no la de mayor puesto (si empatan, la primera). */
export function sucursalPorOmision<V extends { slug: string; role?: string | null }>(venues: V[], ultimoSlug: string | null): V | null {
  return venues.find(v => v.slug === ultimoSlug) ?? [...venues].sort((a, b) => nivel(b.role) - nivel(a.role))[0] ?? null
}

/** A qué panel entra el dueño de varias sucursales; `null` = a su sucursal. Lo decide el SERVIDOR; si no lo sabe, no se le espera. */
export function destinoDelPanel(user: { role?: string | null; businessPanel?: BusinessPanel | null } | null): string | null {
  // Los porteros del panel sólo dejan pasar a un OWNER: con otro puesto regresaría a «/» y de ahí otra vez aquí.
  const entrada = user?.role === 'OWNER' ? user.businessPanel?.entry : null
  if (!entrada) return null
  return entrada.kind === 'ALL' ? '/my-businesses' : `/organizations/${entrada.organizationId}`
}
