import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { reintentarReporte, repetirAlVolver } from '@/components/accounting/errorDelReporte'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import {
  codigoSinNumero,
  getIsrProvisional,
  getProfitCoefficient,
  isrKeys,
  profitCoefficientKeys,
  setProfitCoefficient,
  type IsrProvisionalResponse,
  type IsrRegime,
  type ProfitCoefficientResponse,
} from '@/services/fiscal/isr.service'

/** D18b: además de los del reporte, el dato que falta de una sociedad (409 con código) no se repite solo: no lo arregla repetir. */
export const reintentarIsr = (fallas: number, error: unknown) => codigoSinNumero(error) === null && reintentarReporte(3)(fallas, error)
export const repetirIsrAlVolver = (query: { state: { error: unknown } }) =>
  codigoSinNumero(query.state.error) === null && repetirAlVolver(query)

/** Estimación del pago provisional de ISR del venue activo. `enabled:false` desde el teaser (paywall). */
export function useIsrProvisional(period: string, regime: IsrRegime, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true

  return useQuery<IsrProvisionalResponse>({
    queryKey: isrKeys.byPeriod(venueId, period, regime),
    queryFn: () => getIsrProvisional(venueId!, period, regime),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
    // B4b (fallo 2 de la ronda 7): REPORT_TOO_LARGE / REPORT_TIMEOUT no se repiten solos; lo demás, 3 veces (el default de antes).
    retry: reintentarIsr,
    // I1 (revisión final): tampoco al recuperar el foco ni al reconectar.
    refetchOnWindowFocus: repetirIsrAlVolver,
    refetchOnReconnect: repetirIsrAlVolver,
  })
}

/** Coeficiente de utilidad que aplica en `period` (sociedad, D18b). */
export function useProfitCoefficient(period: string, options?: { enabled?: boolean }) {
  const { venueId } = useCurrentVenue()
  const enabled = options?.enabled ?? true
  return useQuery<ProfitCoefficientResponse>({
    queryKey: profitCoefficientKeys.byPeriod(venueId, period),
    queryFn: () => getProfitCoefficient(venueId!, period),
    enabled: !!venueId && enabled,
    staleTime: 30 * 1000,
  })
}

/** Guarda el coeficiente «desde» un mes. Invalida el ISR (lo usa la sociedad en régimen general). */
export function useSetProfitCoefficient() {
  const { venueId } = useCurrentVenue()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { period: string; coeficiente: number; ptuPagadaCents?: number }) => setProfitCoefficient(venueId!, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: profitCoefficientKeys.all })
      qc.invalidateQueries({ queryKey: isrKeys.all })
    },
  })
}
