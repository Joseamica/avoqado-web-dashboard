import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useVenueTier } from '@/hooks/use-tier-feature-access'
import {
  DASHBOARD_SUPER_CATEGORIES,
  TPV_SUPER_CATEGORIES,
  filterCategoriesByModules,
  type SuperCategory,
} from '@/lib/permissions/permissionGroups'
import { casillasDeCategorias } from '@/lib/permissions/nivelesDePermisos'

/** Lo más que se espera al plan. Pasado esto se sigue sin él, como si su lectura hubiera fallado. */
const PLAZO_DEL_PLAN_MS = 8_000

/**
 * Las categorías de permisos que este negocio ve (por módulo, y por función suelta o de su plan). El editor y la lista de puestos
 * usan ESTA misma lista, para que un puesto diga el mismo nivel en los dos lados (D12).
 *
 * `listas` es false mientras no se sabe el plan: `hasFeatureAccess` contesta «sí» a todo en ese rato y las casillas de un Gratis
 * saldrían y se irían. Una vez true ya no regresa en ese negocio: releer el plan no vuelve a poner el esqueleto.
 */
export function useCategoriasVisibles(venueId: string | undefined) {
  const { checkFeatureAccess, checkModuleAccess } = useAuth()
  // El mismo candado del menú. Con una lectura fallida contesta «sí»: más vale enseñar de más que esconder lo que ya está marcado.
  const { hasFeatureAccess, isLoading, isResolved } = useVenueTier()
  // Sin negocio todavía (al recargar la página) la lectura ni empieza y tampoco está «cargando».
  const planSabido = isResolved || (!!venueId && !isLoading)
  const [sabidoDe, setSabidoDe] = useState<string>()
  useEffect(() => {
    const espera = setTimeout(() => setSabidoDe(venueId), planSabido ? 0 : PLAZO_DEL_PLAN_MS)
    return () => clearTimeout(espera)
  }, [planSabido, venueId])
  const filtrar = useCallback(
    (superCategories: SuperCategory[]) => {
      const categoryFeatureMap: Record<string, string[]> = {
        LOYALTY: ['LOYALTY_PROGRAM'],
        // «Servicio de mesas» se vende sola; con sólo Reservaciones también se ven, como siempre.
        TABLES: ['TABLE_SERVICE', 'RESERVATIONS'],
        RESERVATIONS: ['RESERVATIONS'],
        // «Inventario» NO depende del plan (hz:99e19f75:D16): contar piezas por producto es de todos los planes (founder, 29-sep:
        // docs/decisiones-de-producto/precedentes.md) y ver existencias o entrar a «Inventario» en el POS lo deciden estas casillas.
        // «Pedidos» (cuentas del POS) NO depende de los pedidos en línea: escondida, el dueño no podía apagar permisos como
        // «Ver el historial de ventas de todo el equipo» en un negocio sin tienda en línea.
      }
      return filterCategoriesByModules(superCategories, checkModuleAccess)
        .map(superCat => ({
          ...superCat,
          categoryKeys: superCat.categoryKeys.filter(catKey => {
            const conCualquiera = categoryFeatureMap[catKey]
            if (!conCualquiera) return true
            // La suelta va aparte: en marca blanca el candado del plan no la conoce y se perdería.
            return conCualquiera.some(f => checkFeatureAccess(f) || hasFeatureAccess(f))
          }),
        }))
        .filter(superCat => superCat.categoryKeys.length > 0)
    },
    [checkFeatureAccess, checkModuleAccess, hasFeatureAccess],
  )
  const superCategorias = useMemo(() => [...filtrar(DASHBOARD_SUPER_CATEGORIES), ...filtrar(TPV_SUPER_CATEGORIES)], [filtrar])
  const casillasVisibles = useMemo(() => casillasDeCategorias(superCategorias.flatMap(c => c.categoryKeys)), [superCategorias])
  return { superCategorias, casillasVisibles, listas: planSabido || (!!venueId && sabidoDe === venueId) }
}
