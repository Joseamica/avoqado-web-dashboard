import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCurrentVenue } from '@/hooks/use-current-venue'
import { marcarViejas, useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import {
  getSalesRetention,
  salesRetentionKeys,
  setSalesRetention,
  type SalesRetentionResponse,
  type SetSalesRetentionInput,
} from '@/services/fiscal/salesRetention.service'
import { isrKeys } from '@/services/fiscal/isr.service'
import { ivaCashflowKeys } from '@/services/fiscal/ivaFlujo.service'

/** Retención en ventas capturada del periodo. `enabled:false` desde el teaser (paywall). */
export function useSalesRetention(period: string, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  const queryKey = salesRetentionKeys.byPeriod(venueId, period)
  const query = useQuery<SalesRetentionResponse>({
    queryKey,
    queryFn: leerConPlazoTotal(c => getSalesRetention(venueId!, period, c)),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
    retry: false, // los reintentos y el tope de 30 s son de `leerConPlazoTotal`
  })
  return useConVieja(query, queryKey)
}

/**
 * Alta/actualización de la retención del periodo. Vuelve a pedir ISR e IVA en flujo (ambos la restan). `alTerminar` se llama aunque la tarjeta ya
 * no esté, con el error si no se guardó: quien salió mientras se guardaba también se entera.
 */
export function useSetSalesRetention(period: string, alTerminar: (error: unknown) => void) {
  const { venueId } = useCurrentVenue()
  const qc = useQueryClient()
  const mutationKey = ['guardarRetencion', venueId, period]

  const mutation = useMutation({
    mutationKey,
    mutationFn: (input: Omit<SetSalesRetentionInput, 'period'>) => setSalesRetention(venueId!, { period, ...input }),
    // También si falla: se pudo perder sólo la respuesta.
    onSettled: (guardada, error) => {
      marcarViejas(qc, { queryKey: salesRetentionKeys.all }, { queryKey: isrKeys.all }, { queryKey: ivaCashflowKeys.all })
      // Lo que contestó el SERVIDOR ya es la lectura nueva: la tarjeta no se espera a pedirla. Después de marcar, que cancela la que venía en camino.
      if (guardada) qc.setQueryData(salesRetentionKeys.byPeriod(venueId, period), guardada)
      alTerminar(error)
    },
  })
  return {
    ...mutation,
    // Cuenta también el guardado de la tarjeta de la que salió: al regresar es otra, y editaría sobre lo de antes.
    isPending: useIsMutating({ mutationKey }) > 0,
    // El botón se apaga un instante después del clic: el segundo de un doble clic no sale.
    mutate: (...envio: Parameters<typeof mutation.mutate>) => void (qc.isMutating({ mutationKey }) || mutation.mutate(...envio)),
  }
}
