import { useQuery } from '@tanstack/react-query'
import permissionSetService from '@/services/permissionSet.service'
import { PLAZO_DE_LECTURA, reintentarSalvoPlazo } from '@/lib/reintentoSinPermiso'

/**
 * Los conjuntos de permisos del negocio. UNA sola definición para la tabla de «Roles y permisos» y para «Editar miembro»: TanStack
 * reutiliza la lectura en vuelo de quien la empezó, y si cada pantalla la pedía distinto la tabla heredaba una sin plazo (Codex r20 #2,
 * hz:a3cf9914:D25). Con `signal`, una lectura que se queda sin pantallas se cancela y la siguiente pide la suya.
 */
export function usePermissionSets(venueId: string | undefined) {
  return useQuery({
    queryKey: ['permission-sets', venueId],
    queryFn: ({ signal }) => permissionSetService.getAll(venueId!, { timeout: PLAZO_DE_LECTURA, signal }),
    enabled: !!venueId,
    retry: reintentarSalvoPlazo,
  })
}
