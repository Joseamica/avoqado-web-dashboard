import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as orderService from '@/services/order.service'

/**
 * Una venta completa: su ficha y la ventana «Productos» de la lista leen la misma. Ya cargada se relee con cada aviso
 * (`LECTURAS_EN_VIVO`), y una lectura colgada detendría a las que siguen: vence a los 30 s, no se repite sola y `AvisoDeCarga` dice que
 * lo que se ve puede estar viejo (hz:06682717:D1). La primera espera lo que haga falta, como siempre.
 */
export function useVenta(venueId: string, orderId: string | undefined) {
  const queryClient = useQueryClient()
  const queryKey = ['order', venueId, orderId]
  return useQuery({
    queryKey,
    queryFn: () => orderService.getOrder(venueId, orderId!, queryClient.getQueryData(queryKey) ? { timeout: 30_000 } : undefined),
    retry: (veces, error) => veces < 3 && (error as { code?: string }).code !== 'ECONNABORTED',
    enabled: !!orderId,
  })
}
