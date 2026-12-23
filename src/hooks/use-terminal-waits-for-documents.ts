import { useQuery } from '@tanstack/react-query'
import { canMoveMoney } from '@/lib/kyc-utils'
import { tpvOrderService } from '@/services/tpvOrder.service'
import type { SessionVenue, Venue } from '@/types'

/**
 * ¿La terminal que compre se envía hasta que se aprueben sus documentos? (hz:7ec64f51:D2). Con documentos aprobados, no, y no se pregunta
 * nada. Sin aprobar, lo confirma el SERVIDOR, que sabe si ya tiene cuenta de cobro; mientras contesta (o en el alta) se avisa.
 */
export function useTerminalWaitsForDocuments(venue: SessionVenue | Venue | null, venueId?: string | null): boolean {
  const sinAprobar = !canMoveMoney(venue)
  const { data } = useQuery({
    queryKey: ['tpv-orders', venueId, 'waits-for-documents'],
    queryFn: () => tpvOrderService.waitsForDocuments(venueId!),
    enabled: sinAprobar && !!venue && !!venueId,
    retry: false,
  })
  return sinAprobar && data !== false
}
