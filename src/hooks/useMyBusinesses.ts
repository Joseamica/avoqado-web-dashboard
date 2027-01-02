import { useMemo } from 'react'
import { useAuth } from '@/context/AuthContext'
import { negociosPropios } from '@/lib/permissions/organizationOwner'
import { StaffRole, type Venue } from '@/types'

export interface MyBusiness {
  id: string
  name: string
  venues: Venue[]
}

const porNombre = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

/**
 * Los negocios de los que es dueña con sus sucursales (el SUPERADMIN, todos) y, aparte, las demás: donde trabaja y las que son suyas de un
 * negocio ajeno. `suyas`: cuántas son de ella, en los dos lados. Sale de la sesión, que incluye almacenes; el panel no los cuenta.
 */
export function useMyBusinesses() {
  const { user, allVenues } = useAuth()
  return useMemo(() => {
    const propios = negociosPropios(user)
    const negocios = new Map<string, MyBusiness>()
    const otras: Venue[] = []
    for (const venue of [...allVenues].sort(porNombre)) {
      const id = venue.organizationId
      if (!id || (user?.role !== StaffRole.SUPERADMIN && !propios.has(id))) {
        otras.push(venue)
        continue
      }
      const negocio = negocios.get(id) ?? { id, name: venue.organization?.name ?? venue.name, venues: [] }
      negocio.venues.push(venue)
      negocios.set(id, negocio)
    }
    const deSusNegocios = allVenues.length - otras.length
    const sueltas = otras.filter(v => v.role === StaffRole.OWNER).length
    return { negocios: [...negocios.values()].sort(porNombre), otras, suyas: deSusNegocios + sueltas }
  }, [allVenues, user])
}
