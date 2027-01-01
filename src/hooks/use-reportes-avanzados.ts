import { useCallback, useState } from 'react'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { rechazoDelPlan } from '@/lib/reintentoSinPermiso'

/**
 * Reportes avanzados (Pro) en una pantalla de Reportes (hz:0a8a6dbd:D4). Con el plan ya leído, decide el plan. Mientras no llega, si su lectura
 * falló o en marca blanca (prende «Reportes» entero y no conoce `ADVANCED_REPORTS`), se le pregunta al SERVIDOR: su «no viene en tu plan» cierra
 * la pantalla.
 *
 * Con otra `funcion` sirve igual a Promociones, Historial de cocina y Asistencia a clases, cuyos códigos la marca blanca tampoco conoce
 * (hz:9b2c2411:D1). `listo`: ya se puede pedir (recién cargada, el candado deja pasar sin haber leído el plan).
 *
 * La pantalla le pasa el error de su consulta: `useLayoutEffect(() => alFallar(query.error), [query.error, alFallar])`, antes de pintar, para
 * que no se alcance a leer el aviso de una carga fallida.
 */
export function useReportesAvanzados(funcion = 'ADVANCED_REPORTS') {
  const { venueId } = useCurrentVenue()
  const { hasAccess, isLoading, isResolved, porMarcaBlanca } = useTierFeatureAccess(funcion)
  const [rechazadoEn, setRechazadoEn] = useState<string | null>(null)
  // El plan ya dijo que sí (contrató Pro): el «no» de antes se olvida, para que no reviva si una relectura del plan falla.
  if (rechazadoEn && hasAccess && isResolved && !porMarcaBlanca) setRechazadoEn(null)
  const alFallar = useCallback(
    (error: unknown) => {
      if (venueId && rechazoDelPlan(error)) setRechazadoEn(venueId)
    },
    [venueId],
  )
  const rechazado = !!venueId && rechazadoEn === venueId
  return { abierto: porMarcaBlanca ? !rechazado : hasAccess && !rechazado, alFallar, listo: isResolved || !isLoading }
}
