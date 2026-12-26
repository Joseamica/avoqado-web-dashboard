import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { estadoDeLectura } from '@/hooks/useDashboardData'
import { esSinPermiso, leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import { getBusinessPanel, type PanelDeNegocios, type PanelQuery, type PanelScope } from '@/services/businessPanel.service'

export type { PanelQuery, PanelScope }

export function useBusinessPanel(scope: PanelScope, query: PanelQuery, enabled = true) {
  const { user } = useAuth()
  // Con la persona: si en esta pestaña entra otra, las cifras de la anterior no son suyas.
  const alcance = `${user?.id}:${scope.kind === 'ORGANIZATION' ? scope.organizationId : 'ALL'}`
  const q = useQuery({
    queryKey: ['business-panel', alcance, query.period, query.from ?? null, query.to ?? null, query.venueIds ?? null],
    // Quien dejó de ser dueño (403) se queda sin cifras. Aquí es una respuesta vacía y no una falla, para que las de antes no vuelvan
    // tras otra falla; y se borran las otras fechas y sucursales ya leídas, que si no volverían al elegirlas.
    queryFn: contexto =>
      leerConPlazoTotal(lectura => getBusinessPanel(scope, query, lectura))(contexto).catch((error): null => {
        if (!esSinPermiso(error)) throw error
        contexto.client.removeQueries({ queryKey: ['business-panel', alcance], type: 'inactive' })
        return null
      }),
    // Como `keepPreviousData` (al cambiar fechas o sucursales se ve lo anterior), pero nunca las cifras de OTRO negocio.
    placeholderData: (anterior: PanelDeNegocios | null | undefined, consulta) => (consulta?.queryKey[1] === alcance ? anterior : undefined),
    enabled,
    staleTime: 30_000,
    // «Atrás» después de un buen rato en una sucursal: con las cifras leídas la página ya tiene su altura y no pasa por «cargando».
    gcTime: Infinity,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    // Los reintentos, y el tope de 30 s para todos juntos, son de `leerConPlazoTotal`.
    retry: false,
  })
  // Un refresco que falla deja las cifras leídas y avisa (`noSeActualizo`).
  const lectura = { isPending: q.isPending, isFetching: q.isFetching, isPaused: q.isPaused, isError: q.isLoadingError }
  // Lo anterior es de OTRAS fechas o sucursales: sólo vale mientras lo pedido llega por primera vez. Sin red o tras fallar, no
  // (TanStack lo vuelve a ofrecer en cada reintento de una consulta sin dato).
  const { estado, valor } = estadoDeLectura(lectura, q.isPlaceholderData && (q.isPaused || q.errorUpdateCount > 0) ? null : q.data)
  return {
    panel: valor,
    estado,
    /** Lo que se ve es de otras fechas o sucursales, mientras llega lo pedido. */
    actualizando: estado === 'listo' && q.isPlaceholderData,
    noSeActualizo: q.isRefetchError,
    /** El SERVIDOR contestó que no son suyas (403). */
    sinPermiso: q.data === null,
    /** El SERVIDOR no conoce esta ruta (404). */
    sinRuta: (q.error as { response?: { status?: number } } | null)?.response?.status === 404,
    /** Otro toque no cancela la que va en camino: con una respuesta lenta, nunca llegaría. */
    reintentar: () => void q.refetch({ cancelRefetch: false }),
    /** Ya se está pidiendo otra vez: «Reintentar» se apaga. */
    reintentando: q.isFetching,
  }
}
