import { useCallback, useState } from 'react'
import { useCurrentVenue } from '@/hooks/use-current-venue'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'
import { rechazoDelPlan } from '@/lib/reintentoSinPermiso'

/**
 * Reportes avanzados (Pro) en una pantalla de Reportes (hz:0a8a6dbd:D4). Manda el SERVIDOR: lo que el panel sabe del plan sólo ahorra la
 * petición. Con la respuesta «no viene en tu plan» se cierra en ese momento, aunque el plan todavía no llegue, su lectura haya fallado o el
 * negocio sea de marca blanca (prende «Reportes» entero y no conoce `ADVANCED_REPORTS`).
 *
 * La pantalla le pasa el error de su consulta: `useLayoutEffect(() => alFallar(query.error), [query.error, alFallar])`, antes de pintar, para
 * que nunca se alcance a leer «No tienes permiso».
 */
export function useReportesAvanzados() {
  const { venueId } = useCurrentVenue()
  const { hasAccess, isResolved, porMarcaBlanca } = useTierFeatureAccess('ADVANCED_REPORTS')
  const [rechazadoEn, setRechazadoEn] = useState<string | null>(null)
  const alFallar = useCallback(
    (error: unknown) => {
      if (venueId && rechazoDelPlan(error)) setRechazadoEn(venueId)
    },
    [venueId],
  )
  const rechazado = !!venueId && rechazadoEn === venueId
  // Con el plan ya leído decide el plan: al contratar Pro la pantalla se abre sola.
  return { abierto: porMarcaBlanca ? !rechazado : hasAccess && (isResolved || !rechazado), alFallar }
}
