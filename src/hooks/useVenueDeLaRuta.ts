import { matchPath, useLocation } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'

/**
 * La sucursal de la dirección (normal y marca blanca), para lo que está por ENCIMA del Outlet: ahí useParams no ve `:slug`.
 * `venuePendiente`: hay slug pero su negocio aún no está en la lista (cargando).
 */
export function useVenueDeLaRuta() {
  const { allVenues } = useAuth()
  const { pathname } = useLocation()
  const slug = matchPath('/venues/:slug/*', pathname)?.params.slug ?? matchPath('/wl/venues/:slug/*', pathname)?.params.slug
  const venueId = slug ? allVenues?.find(v => v.slug === slug)?.id : undefined
  return { venueId, venuePendiente: Boolean(slug) && !venueId }
}
