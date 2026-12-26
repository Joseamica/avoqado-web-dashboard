import { useQuery } from '@tanstack/react-query'
import { estadoDeLectura } from '@/hooks/useDashboardData'
import { esSinPermiso } from '@/lib/reintentoSinPermiso'
import { getBusinessPanel, type PanelDeNegocios, type PanelQuery, type PanelScope } from '@/services/businessPanel.service'

export type { PanelQuery, PanelScope }

export function useBusinessPanel(scope: PanelScope, query: PanelQuery) {
  const alcance = scope.kind === 'ORGANIZATION' ? scope.organizationId : 'ALL'
  const q = useQuery({
    queryKey: ['business-panel', alcance, query.period, query.from ?? null, query.to ?? null, query.venueIds ?? null],
    queryFn: ({ signal }) => getBusinessPanel(scope, query, signal),
    // Como `keepPreviousData` (al cambiar fechas o sucursales se ve lo anterior), pero nunca las cifras de OTRO negocio ni las
    // de quien ya no tiene permiso.
    placeholderData: (anterior: PanelDeNegocios | undefined, consulta) =>
      consulta?.queryKey[1] === alcance && !esSinPermiso(consulta.state.error) ? anterior : undefined,
    staleTime: 30_000,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  })
  // Quien dejó de ser dueño (403) deja de ver. Cualquier otro refresco que falla deja las cifras leídas y avisa (`noSeActualizo`).
  const negado = esSinPermiso(q.error)
  const lectura = { isPending: q.isPending, isFetching: q.isFetching, isPaused: q.isPaused, isError: q.isLoadingError || negado }
  // Lo anterior es de OTRAS fechas o sucursales: sólo vale mientras lo pedido llega por primera vez. Sin red o tras fallar, no
  // (TanStack lo vuelve a ofrecer en cada reintento de una consulta sin dato).
  const { estado, valor } = estadoDeLectura(lectura, q.isPlaceholderData && (q.isPaused || q.errorUpdateCount > 0) ? null : q.data)
  return {
    panel: valor,
    estado,
    /** Lo que se ve es de otras fechas o sucursales, mientras llega lo pedido. */
    actualizando: estado === 'listo' && q.isPlaceholderData,
    noSeActualizo: q.isRefetchError && !negado,
    reintentar: () => void q.refetch(),
  }
}
