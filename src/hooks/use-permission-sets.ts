import { useQuery } from '@tanstack/react-query'
import permissionSetService from '@/services/permissionSet.service'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'

/**
 * Los conjuntos de permisos del negocio. UNA sola definición para la tabla de «Roles y permisos» y para «Editar miembro»: TanStack
 * reutiliza la lectura en vuelo de quien la empezó, y como cada pantalla la pedía distinto la tabla heredaba una sin plazo (Codex r20 #2,
 * hz:a3cf9914:D25). 30 s en total, reintentos incluidos.
 */
export function usePermissionSets(venueId: string | undefined) {
  return useQuery({
    queryKey: ['permission-sets', venueId],
    queryFn: leerConPlazoTotal(config => permissionSetService.getAll(venueId!, config)),
    enabled: !!venueId,
    retry: false,
  })
}
