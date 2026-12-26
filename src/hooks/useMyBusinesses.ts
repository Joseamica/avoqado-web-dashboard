import { useMemo } from 'react'
import { useAuth } from '@/context/AuthContext'
import { StaffRole, type Venue } from '@/types'

export interface MyBusiness {
  id: string
  name: string
  venues: Venue[]
}

const porNombre = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

/**
 * Los negocios donde es dueña con sus sucursales (el SUPERADMIN, todos) y, aparte, las sucursales donde sólo trabaja. Sale de la
 * sesión, que incluye almacenes; el panel no los cuenta.
 */
export function useMyBusinesses() {
  const { user, allVenues } = useAuth()
  const esSuperadmin = user?.role === StaffRole.SUPERADMIN
  return useMemo(() => {
    const propios = new Set(allVenues.filter(v => esSuperadmin || v.role === StaffRole.OWNER).map(v => v.organizationId))
    const negocios = new Map<string, MyBusiness>()
    const otras: Venue[] = []
    for (const venue of [...allVenues].sort(porNombre)) {
      const id = venue.organizationId
      if (!id || !propios.has(id)) {
        otras.push(venue)
        continue
      }
      const negocio = negocios.get(id) ?? { id, name: venue.organization?.name ?? venue.name, venues: [] }
      negocio.venues.push(venue)
      negocios.set(id, negocio)
    }
    return { negocios: [...negocios.values()].sort(porNombre), otras }
  }, [allVenues, esSuperadmin])
}
