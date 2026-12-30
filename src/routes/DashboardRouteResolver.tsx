import { LoadingScreen } from '@/components/spinner'
import { useAuth } from '@/context/AuthContext'
import { destinoDelPanel, sucursalPorOmision } from '@/lib/destinoAlEntrar'
import type { SessionVenue, Venue } from '@/types'
import { Navigate, useLocation } from 'react-router-dom'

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
    return <LoadingScreen message="Abriendo Dashboard..." reloadable={!user} />
  }

  const route = getRequestedRoute(location.pathname) || 'home'

  if (route === 'login') {
    return <Navigate to="/login" replace />
  }

  const elPanel = route === 'home' ? destinoDelPanel(user) : null
  if (elPanel) {
    return <Navigate to={`${elPanel}${location.search}${location.hash}`} replace />
  }

  const userVenues = user.role === 'SUPERADMIN' ? [] : (user.venues ?? [])
  const defaultVenue = sucursalPorOmision<SessionVenue | Venue>(
    userVenues.length > 0 ? userVenues : allVenues,
    localStorage.getItem('avoqado_current_venue_slug'),
  )

  if (!defaultVenue) {
    return <Navigate to={user.role === 'SUPERADMIN' ? '/superadmin' : '/venues/new'} replace />
  }

  return <Navigate to={`${getVenueBasePath(defaultVenue)}/${route}${location.search}${location.hash}`} replace />
}
