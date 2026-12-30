import { useQuery, useQueryClient } from '@tanstack/react-query'
import * as orderService from '@/services/order.service'

/**
 * Una venta completa: su ficha y la ventana «Productos» de la lista leen la misma. Ya cargada se relee con cada aviso
 * (`LECTURAS_EN_VIVO`): vence a los 30 s y no se repite sola, para que `AvisoDeCarga` diga pronto que lo que se ve puede estar viejo; ya
 * la repite el siguiente aviso, el respaldo de un minuto o «Reintentar» (hz:06682717:D1). La primera carga espera y se repite como siempre.
 */
export function useVenta(venueId: string, orderId: string | undefined) {
  const queryClient = useQueryClient()
  const queryKey = ['order', venueId, orderId]
  return useQuery({
    queryKey,
    queryFn: () =>
      orderService.getOrder(venueId, orderId!, queryClient.getQueryData(queryKey) ? { timeout: 30_000, repetible: false } : undefined),
    retry: veces => veces < 3 && !queryClient.getQueryData(queryKey),
    enabled: !!orderId,
  })
}
