import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { canEnterOrganization } from '@/lib/permissions/organizationOwner'
import { orgTieneModulo } from '@/lib/modulosDeLaOrg'
import { getOrganizationStats } from '@/services/organization.service'

// Detect whether a given organization is "white-label" — i.e. at least one of
// its venues has the WHITE_LABEL_DASHBOARD module enabled. Org-level pages
// (`/organizations/:orgId/...`) don't have an active venue context, so the
// existing `useWhiteLabelConfig` (which reads `activeVenue.modules`) isn't
// reliable — the active venue may belong to a different org than the URL.
//
// This hook scopes the check to venues that actually belong to the URL org.
// Used by team/users pages to conditionally expose white-label-only fields
// like `employeeCode` (PlayTelecom internal IDs).
export function useIsOrgWhiteLabel(orgId: string | undefined): boolean {
  const { user, allVenues } = useAuth()
  // Las cifras de la org (misma llave que `useCurrentOrganization`, se comparten): la dueña por membresía con fichas ADMIN
  // puede no tener en su perfil la tienda con marca blanca (hz:f65dda20:D4).
  const puedeLeerLaOrg = !!orgId && canEnterOrganization(user, allVenues, orgId)
  const { data: cifras } = useQuery({
    queryKey: ['organization', 'stats', orgId],
    queryFn: () => getOrganizationStats(orgId!),
    enabled: puedeLeerLaOrg,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  })

  return useMemo(() => orgTieneModulo(allVenues, orgId, cifras?.moduleCodes, 'WHITE_LABEL_DASHBOARD'), [allVenues, orgId, cifras?.moduleCodes])
}
