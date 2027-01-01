import { useQuery } from '@tanstack/react-query'
import { getSettlementWeek, type SettlementWeek } from '@/services/availableBalance.service'

/**
 * Loads the Monday–Sunday settlement week (by settlement date) for a venue.
 * No se guarda al salir de la pantalla (`gcTime: 0`): «Tu próximo depósito», arriba, se lee cada vez que se abre, y con la semana de hace
 * 5 minutos los dos números se contradecían tras una devolución (hz:a84b003c:D1).
 */
export function useSettlementWeek(venueId: string, weekStart: string) {
  return useQuery<SettlementWeek>({
    queryKey: ['settlementWeek', venueId, weekStart],
    queryFn: async () => (await getSettlementWeek(venueId, weekStart)).data,
    enabled: !!venueId && !!weekStart,
    staleTime: 1000 * 60 * 5,
    gcTime: 0,
  })
}
