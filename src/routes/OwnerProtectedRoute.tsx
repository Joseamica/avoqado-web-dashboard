import { Navigate, Outlet, useLocation, useParams } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { StaffRole } from '@/types'
import { canEnterOrganization, firstEnterableOrganizationId } from '@/lib/permissions/organizationOwner'
import { useTranslation } from 'react-i18next'

/**
 * Protected route for organization-level pages.
 *
 * Only allows access to:
 * - SUPERADMIN (can access any organization)
 * - OWNER of the organization: a venue with OWNER role in it, or an organization OWNER membership
 *
 * Validates that:
 * 1. User is authenticated
 * 2. User has OWNER or SUPERADMIN role
 * 3. For OWNER: `canEnterOrganization` (venue OWNER in the org, or organization OWNER membership)
 */
export const OwnerProtectedRoute = () => {
  const { user, isAuthenticated, allVenues, isLoading } = useAuth()
  const location = useLocation()
  const params = useParams<{ orgId?: string; orgSlug?: string }>()
  const { t } = useTranslation('organization')

  // Wait for auth to fully load before making permission decisions
  // This prevents redirects based on empty allVenues during initial load
  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    )
  }

  // If not authenticated, redirect to login with returnTo to preserve the route
  if (!isAuthenticated || !user) {
    const returnTo = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />
  }

  const isSuperAdmin = user.role === StaffRole.SUPERADMIN

  // Service-course configuration uses the canonical organization membership.
  // A branch OWNER is not necessarily the owner of its organization.
  if (location.pathname.endsWith('/settings/service-courses')) {
    const targetOrgId =
      params.orgId ||
      allVenues.find(v => {
        const org = v.organization as (typeof v.organization & { slug?: string }) | undefined
        return v.organizationId === params.orgSlug || org?.slug === params.orgSlug
      })?.organizationId
    const ownsTarget = !!targetOrgId && user.organizationMemberships?.some(m => m.organizationId === targetOrgId && m.role === 'OWNER')
    if (isSuperAdmin || ownsTarget) return <Outlet />
    return (
      <div className="container mx-auto py-8">
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{t('routeProtection.accessDenied')}</AlertTitle>
          <AlertDescription>{t('serviceCourses:organizationOwnerOnly')}</AlertDescription>
        </Alert>
      </div>
    )
  }

  // SUPERADMIN can access any organization
  if (isSuperAdmin) {
    return <Outlet />
  }

  const isWhiteLabelOrgRoute = location.pathname.startsWith('/wl/organizations/')
  const requestedOrgIdentifier = params.orgSlug || params.orgId

  // La misma regla que el SERVIDOR: ficha OWNER en una sucursal de la org, o membresía OWNER de la organización
  // aunque sus fichas sean de ADMIN (hz:f65dda20:D4).
  const fallbackOrgId = firstEnterableOrganizationId(user, allVenues)
  const fallbackOrgSlug = fallbackOrgId
    ? ((allVenues.find(v => v.organizationId === fallbackOrgId)?.organization as { slug?: string } | undefined)?.slug ??
      user?.organizationMemberships?.find(m => m.organizationId === fallbackOrgId)?.organizationSlug ??
      null)
    : null
  const fallbackOrgIdentifier = fallbackOrgId ? (isWhiteLabelOrgRoute ? fallbackOrgSlug || fallbackOrgId : fallbackOrgId) : null
  const fallbackPath = fallbackOrgIdentifier
    ? isWhiteLabelOrgRoute
      ? `/wl/organizations/${fallbackOrgIdentifier}`
      : `/organizations/${fallbackOrgIdentifier}`
    : '/'

  if (!fallbackOrgId) {
    return (
      <div className="container py-8 mx-auto">
        <Alert variant="destructive" className="mb-4">
          <AlertCircle className="w-4 h-4" />
          <AlertTitle>{t('routeProtection.accessDenied')}</AlertTitle>
          <AlertDescription>{t('routeProtection.ownerOnlyMessage')}</AlertDescription>
        </Alert>
        <div className="flex justify-center mt-4">
          <Navigate to="/" replace />
        </div>
      </div>
    )
  }

  if (requestedOrgIdentifier && !canEnterOrganization(user, allVenues, requestedOrgIdentifier, params.orgSlug ? 'slug' : 'id')) {
    return (
      <div className="container py-8 mx-auto">
        <Alert variant="destructive" className="mb-4">
          <AlertCircle className="w-4 h-4" />
          <AlertTitle>{t('routeProtection.accessDenied')}</AlertTitle>
          <AlertDescription>{t('notYourOrganization')}</AlertDescription>
        </Alert>
        <div className="flex justify-center mt-4">
          <Navigate to={fallbackPath} replace />
        </div>
      </div>
    )
  }

  // If no organization identifier in URL, redirect to user's first OWNER organization
  if (!requestedOrgIdentifier) {
    if (fallbackOrgIdentifier) {
      return <Navigate to={fallbackPath} replace />
    }
  }

  // All checks passed, render children
  return <Outlet />
}
