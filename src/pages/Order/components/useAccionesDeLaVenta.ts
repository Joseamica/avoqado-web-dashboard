import { useAccess } from '@/hooks/use-access'
import { useTierFeatureAccess } from '@/hooks/use-tier-feature-access'

/** Lo que esta persona puede hacer en el menú «⋯» de una venta. El «⋯» y el menú leen lo mismo: así nunca se abre vacío. */
export function useAccionesDeLaVenta() {
  const { can } = useAccess()
  const { hasAccess: hasCfdi } = useTierFeatureAccess('CFDI')
  // Ver la transacción y mandar su ticket: lo mismo que piden su pantalla y su ruta.
  const verPagos = can('payments:read')
  // "Facturar" is an action, not a discovery teaser — hide it unless the user
  // can issue CFDIs AND the venue has the CFDI feature active.
  const facturar = can('cfdi:issue') && hasCfdi
  return { verPagos, facturar, hayAlguna: verPagos || facturar }
}
