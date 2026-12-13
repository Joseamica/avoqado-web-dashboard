import type { Venue } from '@/types'

type VenueConModulos = Pick<Venue, 'organizationId'> & { modules?: Array<{ module?: { code?: string } | null; enabled?: boolean }> | null }

/**
 * ¿La organización tiene prendido este módulo? Por sus cifras (`moduleCodes` de `GET /organizations/:orgId/stats`: la org
 * entera y sus sucursales vivas) o, con un SERVIDOR viejo que no lo manda, por las sucursales del perfil. El perfil sólo trae
 * las sucursales con ficha de quien entra: a la dueña por membresía con fichas ADMIN le faltaban (hz:f65dda20:D4).
 */
export function orgTieneModulo(
  allVenues: VenueConModulos[],
  orgId: string | null | undefined,
  moduleCodesDeLaOrg: string[] | null | undefined,
  code: string,
): boolean {
  if (!orgId) return false
  if (moduleCodesDeLaOrg?.includes(code)) return true
  return allVenues.some(v => v.organizationId === orgId && (v.modules ?? []).some(m => m.module?.code === code && m.enabled))
}
