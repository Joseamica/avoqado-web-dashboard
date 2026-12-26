import { useQuery } from '@tanstack/react-query'
import { estadoDeLectura } from '@/hooks/useDashboardData'
import { getBusinessPanel, type PanelDeNegocios, type PanelQuery, type PanelScope } from '@/services/businessPanel.service'

export type { PanelQuery, PanelScope }

export function useBusinessPanel(scope: PanelScope, query: PanelQuery) {
  const alcance = scope.kind === 'ORGANIZATION' ? scope.organizationId : 'ALL'
  const q = useQuery({
    queryKey: ['business-panel', alcance, query.period, query.from ?? null, query.to ?? null, query.venueIds ?? null],
    queryFn: () => getBusinessPanel(scope, query),
    // Como `keepPreviousData` (al cambiar fechas o sucursales se ve lo anterior), pero nunca las cifras de OTRO negocio.
    placeholderData: (anterior: PanelDeNegocios | undefined, consulta) => (consulta?.queryKey[1] === alcance ? anterior : undefined),
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  })
  // Sin red, lo anterior es de OTRAS fechas o sucursales: no se enseña como si fuera lo pedido.
  const { estado, valor } = estadoDeLectura(q, q.isPlaceholderData && q.isPaused ? null : q.data)
  return { panel: valor, estado, actualizando: estado === 'listo' && q.isFetching, reintentar: () => void q.refetch() }
}
