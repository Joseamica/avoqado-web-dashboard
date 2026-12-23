import { useCurrentOrganization } from '@/hooks/use-current-organization'
import OrganizationActivityLog from '@/pages/Organization/OrganizationActivityLog'

/**
 * hz:0b19f986:D8 — «Registro de actividad» en el panel de marca blanca de la organización (/wl/organizations/:orgSlug).
 * Es la misma pantalla de la vista clásica: aquí la organización se resuelve por su slug y se le pasa ya resuelta.
 */
export default function WLOrganizationActivityLog() {
  const { orgId } = useCurrentOrganization({ includeVenues: false, fetchStats: false })
  return orgId ? <OrganizationActivityLog orgId={orgId} /> : null
}
