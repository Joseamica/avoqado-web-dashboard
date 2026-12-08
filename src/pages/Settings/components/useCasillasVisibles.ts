import { useCallback, useMemo } from 'react'
import { useAuth } from '@/context/AuthContext'
import {
  DASHBOARD_SUPER_CATEGORIES,
  TPV_SUPER_CATEGORIES,
  filterCategoriesByModules,
  type SuperCategory,
} from '@/lib/permissions/permissionGroups'
import { casillasDeCategorias } from '@/lib/permissions/nivelesDePermisos'

/**
 * Las categorías de permisos que este negocio ve (por módulo y por función encendida). El editor y la lista de puestos usan
 * ESTA misma lista, para que un puesto diga el mismo nivel en los dos lados (D12).
 */
export function useCategoriasVisibles() {
  const { checkFeatureAccess, checkModuleAccess } = useAuth()
  const filtrar = useCallback(
    (superCategories: SuperCategory[]) => {
      const categoryFeatureMap: Record<string, string> = {
        INVENTORY: 'INVENTORY_TRACKING',
        LOYALTY: 'LOYALTY_PROGRAM',
        TABLES: 'RESERVATIONS',
        RESERVATIONS: 'RESERVATIONS',
        // «Pedidos» (cuentas del POS) NO depende de los pedidos en línea: escondida, el dueño no podía apagar permisos como
        // «Ver el historial de ventas de todo el equipo» en un negocio sin tienda en línea.
      }
      return filterCategoriesByModules(superCategories, checkModuleAccess)
        .map(superCat => ({
          ...superCat,
          categoryKeys: superCat.categoryKeys.filter(catKey => {
            const requiredFeature = categoryFeatureMap[catKey]
            if (!requiredFeature) return true
            return checkFeatureAccess(requiredFeature)
          }),
        }))
        .filter(superCat => superCat.categoryKeys.length > 0)
    },
    [checkFeatureAccess, checkModuleAccess],
  )
  const superCategorias = useMemo(() => [...filtrar(DASHBOARD_SUPER_CATEGORIES), ...filtrar(TPV_SUPER_CATEGORIES)], [filtrar])
  const casillasVisibles = useMemo(() => casillasDeCategorias(superCategorias.flatMap(c => c.categoryKeys)), [superCategorias])
  return { superCategorias, casillasVisibles }
}
