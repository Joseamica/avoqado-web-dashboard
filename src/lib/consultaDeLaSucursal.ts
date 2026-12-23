import api from '@/api'

/** Sin plazo, una respuesta que nunca llega dejaba la pantalla esperando para siempre. */
export const PLAZO_DE_LA_SUCURSAL_MS = 15_000

/**
 * La lectura de una sucursal. La comparten «Información Básica», «Contacto e Imágenes», Equipo y la marca de Reservas, con la misma copia: si
 * una ya va en camino, TanStack se la da también a la otra. Por eso es UNA sola función, con el mismo plazo y los mismos reintentos: al
 * guardar, «Información Básica» tira la copia y espera la lectura que haya (hz:025bca09:D3).
 */
export const consultaDeLaSucursal = (venueId: string | null | undefined) => ({
  queryKey: ['get-venue-data', venueId],
  queryFn: async () => (await api.get(`/api/v1/dashboard/venues/${venueId}`, { timeout: PLAZO_DE_LA_SUCURSAL_MS })).data,
  enabled: !!venueId,
  retry: (failureCount: number, error: any) => {
    if (error?.response?.status === 404 || error?.code === 'ECONNABORTED') return false
    return failureCount < 2
  },
})
