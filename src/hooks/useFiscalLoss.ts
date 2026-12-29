import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCurrentVenue } from '@/hooks/use-current-venue'
import { marcarViejas } from '@/lib/lecturaVieja'
import { fiscalLossKeys, getFiscalLoss, setFiscalLoss, type FiscalLossResponse } from '@/services/fiscal/fiscalLoss.service'
import { isrKeys } from '@/services/fiscal/isr.service'

/** Saldo de pérdidas de ejercicios anteriores del contribuyente. `enabled:false` desde el teaser. */
export function useFiscalLoss(options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true
  return useQuery<FiscalLossResponse>({
    queryKey: fiscalLossKeys.byVenue(venueId),
    queryFn: () => getFiscalLoss(venueId!),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
  })
}

/** Alta/actualización del saldo. Vuelve a pedir el ISR (lo resta a la utilidad del régimen general). Igual que `useSetSalesRetention`. */
export function useSetFiscalLoss(alTerminar: (seGuardo: boolean) => void) {
  const { venueId } = useCurrentVenue()
  const qc = useQueryClient()
  const mutationKey = ['guardarPerdidas', venueId]
  const mutation = useMutation({
    mutationKey,
    mutationFn: (input: { pendingCents?: number; note?: string | null }) => setFiscalLoss(venueId!, input),
    onSettled: (guardada, error) => {
      marcarViejas(qc, { queryKey: fiscalLossKeys.all }, { queryKey: isrKeys.all })
      // Lo que contestó el SERVIDOR ya es la lectura nueva: al regresar con internet lento no se edita sobre el saldo de antes.
      if (guardada) qc.setQueryData(fiscalLossKeys.byVenue(venueId), guardada)
      alTerminar(!error)
    },
  })
  // Cuenta también el guardado de la tarjeta de la que salió, y el segundo clic de un doble clic no sale.
  return {
    ...mutation,
    isPending: useIsMutating({ mutationKey }) > 0,
    mutate: (...envio: Parameters<typeof mutation.mutate>) => void (qc.isMutating({ mutationKey }) || mutation.mutate(...envio)),
  }
}
