import { useAccess } from '@/hooks/use-access'

/**
 * «Mejora tu plan» lleva a Facturación › Suscripciones: la abren ADMIN, OWNER y SUPERADMIN con `billing:read` y
 * `billing:subscriptions:read`, como sus dos rutas (venueRoutes). Sin los tres, el botón rebotaría (Codex c4 #3).
 */
const PUESTOS_DE_FACTURACION = ['ADMIN', 'OWNER', 'SUPERADMIN']
// Los de la ruta de Suscripciones y el de cambiar el plan ahí (Codex c5 #6): sin éste la página abre con los controles apagados.
const PERMISOS_DE_SUSCRIPCIONES = ['billing:read', 'billing:subscriptions:read', 'billing:subscriptions:manage']

export function usePuedeMejorarElPlan() {
  const { can, role } = useAccess()
  return PERMISOS_DE_SUSCRIPCIONES.every(p => can(p)) && PUESTOS_DE_FACTURACION.includes(String(role))
}
