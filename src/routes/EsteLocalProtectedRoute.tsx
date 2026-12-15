import { Outlet } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'
import { AdminAccessLevel, AdminProtectedRoute } from './AdminProtectedRoute'

/**
 * «Configuración › Este local» (hz:a3cf9914:D31, hz:b82ca1b7:D3): la abre un ADMIN o DUEÑO, como siempre, o quien tiene la casilla
 * «Editar datos de la sucursal» (también un GERENTE, como «Editar la información de tu negocio» de Square). Adentro cada parte pide
 * su permiso, igual que su ruta del SERVIDOR; «Documentación» sigue siendo de ADMIN o DUEÑO. Mientras carga el acceso no rebota
 * (el SERVIDOR decide de todos modos), como `PermissionProtectedRoute`.
 */
export function EsteLocalProtectedRoute() {
  const { can, canFeature, isLoading } = useAccess()
  // Codex r10 #4: en marca blanca la casilla sólo abre si «Configuración» está prendida, como el menú lateral y el de Ajustes.
  if (isLoading || (can('venues:edit-info') && canFeature('AVOQADO_SETTINGS'))) return <Outlet />
  return <AdminProtectedRoute requiredRole={AdminAccessLevel.ADMIN} />
}
