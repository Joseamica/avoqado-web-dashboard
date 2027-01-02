import api from '@/api'
import { useQuery } from '@tanstack/react-query'

import { useCurrentVenue } from '@/hooks/use-current-venue'

/**
 * UN corte de la caja, por su id. Si no existe o es de otra sucursal, el servidor contesta vacío. Uno anterior ignora `sesionId` y
 * devuelve el más reciente: sólo vale si el id coincide, para no rotular otro corte.
 */
export function useCorteDeCaja<T extends { id: string }>(sesionId: string | null) {
  const { venueId } = useCurrentVenue()
  return useQuery({
    queryKey: ['cash-drawer', 'un-corte', venueId, sesionId],
    queryFn: async () => {
      const r = await api.get<{ sessions: T[] }>(`/api/v1/dashboard/venues/${venueId}/cash-drawer/sessions`, {
        params: { page: 1, pageSize: 1, sesionId },
      })
      const s = r.data.sessions[0]
      return s?.id === sesionId ? s : null
    },
    enabled: !!venueId && !!sesionId,
    retry: 1,
    refetchOnWindowFocus: false,
  })
}
