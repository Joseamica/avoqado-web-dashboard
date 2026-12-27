import { useAuth } from '@/context/AuthContext'
import { sucursalPorOmision } from '@/lib/destinoAlEntrar'
import { VenueStatus } from '@/types/superadmin'

/** Fuera de una sucursal (varios negocios, un negocio) sus páginas no existen: se abren en la de ahora o en la última que usó. */
export function useDefaultVenue() {
  const { activeVenue, allVenues } = useAuth()
  const lasQueAbren = allVenues.filter(v => v.status !== VenueStatus.CLOSED)
  return activeVenue ?? sucursalPorOmision(lasQueAbren, localStorage.getItem('avoqado_current_venue_slug'))
}
