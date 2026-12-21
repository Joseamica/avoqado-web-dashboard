import { Navigate } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'

// hz:11b514ad:D1 (founder, 21-dic): «Plan y facturación» se abre por PERMISO, no por puesto: quien tiene «Ver…» (también un
// GERENTE) ve sólo sus pestañas; cobrar o cambiar algo pide «Gestionar…» en cada botón y en el SERVIDOR.
// «Tokens IA» sigue sólo para Administrador y Dueño: su SERVIDOR pide el puesto (`authorizeRole` en /tokens/*).
// Detalle: docs/audit/2026-12-21-gerente-plan-y-facturacion/promesa.md del workspace.
const PESTANAS = [
  { ruta: 'subscriptions', permiso: 'billing:subscriptions:read', etiqueta: 'tabs.plan', soloAdmin: false },
  { ruta: 'history', permiso: 'billing:history:read', etiqueta: 'tabs.history', soloAdmin: false },
  { ruta: 'payment-methods', permiso: 'billing:payment-methods:read', etiqueta: 'tabs.paymentMethods', soloAdmin: false },
  { ruta: 'tokens', permiso: 'billing:tokens:read', etiqueta: 'tabs.tokens', soloAdmin: true },
] as const

const PUESTOS_ADMIN = ['ADMIN', 'OWNER', 'SUPERADMIN']

/** Las pestañas que esta persona puede abrir, en orden. Vacía mientras cargan los permisos. */
export function usePestanasDeFacturacion() {
  const { can, role, isLoading } = useAccess()
  const esAdmin = PUESTOS_ADMIN.includes(role ?? '')
  const pestanas = PESTANAS.filter(p => can(p.permiso) && (!p.soloAdmin || esAdmin))
  return { pestanas, isLoading, esAdmin }
}

/** `/settings/billing` → la primera pestaña que puede abrir (sin ninguna, «subscriptions», que dice «Acceso denegado»). */
export function PrimeraPestanaDeFacturacion() {
  const { pestanas, isLoading } = usePestanasDeFacturacion()
  if (isLoading) return null
  return <Navigate to={pestanas[0]?.ruta ?? 'subscriptions'} replace />
}
