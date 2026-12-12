import { useParams, useLocation } from 'react-router-dom'
import { canEnterOrganization } from '@/lib/permissions/organizationOwner'
import { useAuth } from '@/context/AuthContext'
import { useQuery } from '@tanstack/react-query'
import { getOrganizationStats, OrganizationStats, OrganizationVenue, getOrganizationVenues } from '@/services/organization.service'
import { useCurrentVenue } from './use-current-venue'
import type { EstadoDeCarga } from '@/lib/falloDeCarga'
import { StaffRole } from '@/types'
import { useMemo } from 'react'
import { findMasterCatalogMembership, type MasterCatalogMembership } from '@/features/master-catalog/types'

interface UseCurrentOrganizationReturn {
  organization: OrganizationStats | null
  orgId: string | null
  /** Organization slug for URL routing (from /wl/organizations/:orgSlug routes) */
  orgSlug: string | null
  /** Base path for organization-level navigation: '/wl/organizations/{orgSlug}' */
  basePath: string
  /** List of venues in this organization (for venue selector) */
  venues: OrganizationVenue[]
  /** `venues` cae a [] si esta lectura falló: una lista vacía no dice si la organización no tiene tiendas. */
  venuesQuery: EstadoDeCarga & { data: unknown }
  /** Las cifras de la organización tal como llegaron: sin `data` no hay número que enseñar (`organization` puede traer ceros de relleno). */
  statsQuery: EstadoDeCarga & { data: OrganizationStats | undefined; isLoading: boolean }
  /**
   * True when at least one venue in the org has the SERIALIZED_INVENTORY
   * module enabled. Used as a visibility gate for PlayTelecom-specific UI
   * (SIM custody assignments, "Mis SIMs" timeline, etc.) so restaurants
   * never see telecom-only surfaces. Plan §2.0.
   */
  hasSerializedInventory: boolean
  isLoading: boolean
  isOwner: boolean
  /** Present for organization members allowed to enter the catalog-only shell. */
  masterCatalogMembership?: MasterCatalogMembership | null
  error: Error | null
}

/**
 * Hook to get the current organization context.
 *
 * Route patterns supported:
 * - /wl/organizations/:orgSlug/* - Organization-level white-label routes (NEW)
 * - /organizations/:orgId/* - Legacy organization routes (by ID)
 * - /venues/:slug/* - Uses venue's organizationId
 *
 * Returns:
 * - organization: Basic org stats
 * - orgId: Organization UUID
 * - orgSlug: URL-friendly slug (from route params or org data)
 * - basePath: For navigation: '/wl/organizations/{orgSlug}'
 * - venues: List of venues for selector
 *
 * Only returns data for OWNER or SUPERADMIN users.
 *
 * @example
 * ```tsx
 * const { basePath, venues, orgSlug } = useCurrentOrganization()
 * // Navigate to venues list
 * navigate(`${basePath}/venues`)
 * // Navigate to specific venue
 * navigate(`/wl/venues/${selectedVenue.slug}`)
 * ```
 */
export const useCurrentOrganization = (options: { includeVenues?: boolean; fetchStats?: boolean } = {}): UseCurrentOrganizationReturn => {
  const params = useParams<{ orgId?: string; orgSlug?: string }>()
  const location = useLocation()
  const { user, isAuthenticated, staffInfo: _staffInfo, allVenues } = useAuth()
  const { venue } = useCurrentVenue()

  // Get orgSlug from URL params (new /wl/organizations/:orgSlug routes)
  const orgSlugFromUrl = params.orgSlug

  // Get orgId from URL params (legacy /organizations/:orgId routes) or from venue/user context
  const orgIdFromUrl = params.orgId
  const orgIdFromSlug = useMemo(() => {
    if (!orgSlugFromUrl) return null

    const matchingVenue = allVenues.find(venue => {
      if (venue.organizationId === orgSlugFromUrl) return true
      if (venue.organization?.id === orgSlugFromUrl) return true

      const orgWithSlug = venue.organization as (typeof venue.organization & { slug?: string }) | undefined
      return orgWithSlug?.slug === orgSlugFromUrl
    })

    return matchingVenue?.organizationId || null
  }, [orgSlugFromUrl, allVenues])
  const orgIdFromVenue = venue?.organizationId
  const orgIdFromUser = user?.organizationId

  // Priority: URL param > orgSlug mapping > venue's org > user's org
  const orgId = orgIdFromUrl || orgIdFromSlug || orgIdFromVenue || orgIdFromUser || null
  const masterCatalogMembership = useMemo(() => findMasterCatalogMembership(user, orgId), [user, orgId])

  // Check if we're on an organization route (not a venue route)
  const _isOnOrgRoute = location.pathname.startsWith('/organizations/') || location.pathname.startsWith('/wl/organizations/')

  // TWO DIFFERENT ROLE CHECKS:
  // 1. isOwner (user.role): For UI decisions like venue grouping in switcher
  //    - Based on user's HIGHEST role across all venues
  //    - A user who is OWNER somewhere should see all their venues grouped
  // 2. canFetchOrgData: For API call permissions
  //    - If on org route: Check if user is OWNER in the TARGET organization
  //    - If on venue route: Check current venue's role

  // Check if user is SUPERADMIN
  const isSuperadmin = user?.role === StaffRole.SUPERADMIN

  // Check if user is OWNER in the organization being viewed (for org routes)
  // Ficha OWNER en una sucursal de la org, o membresía OWNER de la organización (hz:f65dda20:D4).
  const isOwnerInTargetOrg = orgId ? canEnterOrganization(user, allVenues, orgId) : false
  // También la dueña de ESTA organización aunque su rol más alto sea ADMIN (hz:f65dda20:D4): sin esto Metas,
  // Categorías y Configuración TPV de la org salían vacías para ella.
  const isOwner = (!!user?.role && (user.role === 'OWNER' || user.role === 'SUPERADMIN')) || isOwnerInTargetOrg

  // For API calls, determine if we can fetch org data:
  // - SUPERADMIN can always fetch
  // - Others: must be OWNER in the TARGET organization (checked via allVenues)
  // IMPORTANT: We always use isOwnerInTargetOrg instead of currentVenueRole because:
  // - staffInfo might not be loaded yet (race condition)
  // - user.role is the HIGHEST role across all venues, not the current venue's role
  // - allVenues is always available from AuthContext and contains accurate role per venue
  const canFetchOrgData = isSuperadmin || isOwnerInTargetOrg

  // Only fetch organization stats if:
  // 1. User is authenticated
  // 2. User has permission to fetch org data for this organization
  // 3. We have an orgId or orgSlug
  const shouldFetch = isAuthenticated && canFetchOrgData && (!!orgId || !!orgSlugFromUrl)

  // Fetch organization stats
  const statsQuery = useQuery({
    queryKey: ['organization', 'stats', orgId || orgSlugFromUrl],
    queryFn: () => getOrganizationStats(orgId!),
    enabled: shouldFetch && !!orgId && options.fetchStats !== false,
    staleTime: 5 * 60 * 1000, // 5 minutes
    retry: 1,
  })
  const { data: organization, isLoading: isLoadingOrg, error: orgError } = statsQuery

  // Fetch organization venues (for venue selector)
  const venuesQuery = useQuery({
    queryKey: ['organization', 'venues', orgId || orgSlugFromUrl],
    queryFn: () => getOrganizationVenues(orgId!),
    enabled: shouldFetch && !!orgId && options.includeVenues !== false,
    staleTime: 5 * 60 * 1000, // 5 minutes
    retry: 1,
  })
  const { data: venues, isLoading: isLoadingVenues } = venuesQuery

  // Determine orgSlug: from URL or from organization data (future: when org has slug field)
  // For now, use URL param or fall back to orgId
  const orgSlugFromData = (organization as (OrganizationStats & { slug?: string }) | undefined)?.slug || null
  const orgSlug = orgSlugFromUrl || orgSlugFromData || orgId

  // Build base path for organization-level navigation
  // If we're in /wl/organizations/:orgSlug, use that pattern
  // Otherwise use legacy /organizations/:orgId pattern
  const isNewOrgRoute = location.pathname.startsWith('/wl/organizations/')
  const basePath = isNewOrgRoute && orgSlug ? `/wl/organizations/${orgSlug}` : orgId ? `/organizations/${orgId}` : '/organizations'

  // Derive hasSerializedInventory from the auth context venues. `allVenues`
  // is populated from /auth/status and already includes `modules[]`, so we
  // avoid extra network calls. Scope: only venues inside this organization.
  const hasSerializedInventory = useMemo(() => {
    if (!orgId || !allVenues.length) return false
    return allVenues.some(
      v => v.organizationId === orgId && (v.modules ?? []).some(m => m.module.code === 'SERIALIZED_INVENTORY' && m.enabled),
    )
  }, [allVenues, orgId])

  return {
    organization:
      organization ||
      (masterCatalogMembership
        ? {
            id: masterCatalogMembership.organizationId,
            name: masterCatalogMembership.organizationName || masterCatalogMembership.organizationId,
            venueCount: 0,
            staffCount: 0,
          }
        : null),
    orgId,
    orgSlug,
    basePath,
    venues: venues || [],
    venuesQuery,
    statsQuery,
    hasSerializedInventory,
    isLoading: shouldFetch && (isLoadingOrg || isLoadingVenues),
    isOwner,
    masterCatalogMembership,
    error: orgError as Error | null,
  }
}
