import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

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

/**
 * D18b: el dato que le falta a una sociedad (409 con código) no se reintenta en ráfaga: repetir al instante no lo arregla. Al volver
 * el foco o la red, SÍ se pregunta otra vez: es barato (el 409 sale antes de la consulta pesada) y así, si alguien lo capturó por
 * el MCP o en otra pestaña, el reporte aparece solo (Codex código r2 #7).
 */
export const reintentarIsr = (fallas: number, error: unknown) => codigoSinNumero(error) === null && reintentarReporte(3)(fallas, error)
export const repetirIsrAlVolver = (query: { state: { error: unknown } }) =>
  codigoSinNumero(query.state.error) !== null || repetirAlVolver(query)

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

const guardadoDelCoeficiente = (venueId: string | null | undefined) => [...profitCoefficientKeys.all, 'guardar', venueId] as const

/**
 * Guarda el coeficiente «desde» un mes. Invalida el ISR (lo usa la sociedad en régimen general). `alTerminar` se llama aunque la tarjeta ya no
 * esté, con el error si no se guardó: quien salió mientras se guardaba también se entera.
 */
export function useSetProfitCoefficient(alTerminar: (error: unknown) => void) {
  const { venueId } = useCurrentVenue()
  const qc = useQueryClient()
  return useMutation({
    mutationKey: guardadoDelCoeficiente(venueId),
    mutationFn: (input: { period: string; coeficiente?: number; ptuPagadaCents?: number }) => setProfitCoefficient(venueId!, input),
    // También si falla: se pudo perder sólo la respuesta.
    onSettled: (guardado, error, { period }) => {
      if (guardado) qc.setQueryData(profitCoefficientKeys.byPeriod(venueId, period), guardado)
      qc.invalidateQueries({ queryKey: profitCoefficientKeys.all })
      qc.invalidateQueries({ queryKey: isrKeys.all })
      alTerminar(error)
    },
  })
}

/**
 * Un guardado del coeficiente sigue sin respuesta en esta sucursal, aunque lo mandó la tarjeta de otro mes que ya se desmontó: al
 * volver a ese mes no sale un segundo envío que el primero, si llega al último, pisaría (Codex código r3 #2).
 */
export function useGuardandoCoeficiente() {
  const { venueId } = useCurrentVenue()
  return useIsMutating({ mutationKey: guardadoDelCoeficiente(venueId) }) > 0
}
