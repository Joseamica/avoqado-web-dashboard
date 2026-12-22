import { LoadingScreen } from '@/components/spinner'
import { useAuth } from '@/context/AuthContext'
import { sucursalAlEntrar } from '@/lib/sucursalAlEntrar'
import type { SessionVenue, Venue } from '@/types'
import { Navigate, useLocation } from 'react-router-dom'

type DashboardVenue = SessionVenue | Venue

function getRequestedRoute(pathname: string) {
  const rawRoute = pathname.replace(/^\/go\/?/, '')

  return rawRoute
    .split('/')
    .map(segment => segment.trim())
    .filter(segment => segment && segment !== '.' && segment !== '..')
    .join('/')
}

export function DashboardRouteResolver() {
  const { user, allVenues, getVenueBasePath, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading || !user) {
    return <LoadingScreen message="Abriendo Dashboard..." />
  }

  const route = getRequestedRoute(location.pathname) || 'home'

  if (route === 'login') {
    return <Navigate to="/login" replace />
  }

  const userVenues = user.role === 'SUPERADMIN' ? [] : (user.venues ?? [])
  const defaultVenue = sucursalAlEntrar<DashboardVenue>(userVenues.length > 0 ? userVenues : allVenues)

  if (!defaultVenue) {
    return <Navigate to={user.role === 'SUPERADMIN' ? '/superadmin' : '/venues/new'} replace />
  }

  return <Navigate to={`${getVenueBasePath(defaultVenue)}/${route}${location.search}${location.hash}`} replace />
}
