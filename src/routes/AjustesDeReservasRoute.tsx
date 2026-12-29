import { Outlet } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'
import { PermissionProtectedRoute } from './PermissionProtectedRoute'

/**
 * Ajustes de reservas (General, Canales y Marca): los abre quien puede guardarlos y, como siempre, el administrador y el dueño. Adentro hay
 * cosas con su propio permiso (horario del equipo, Google Calendar, identidad de la sucursal) que un administrador editado conserva
 * aunque el dueño le quite las reglas (hz:0e9fdf20:D25). El menú usa la misma regla (`permisoDeAjustes` en `app-sidebar`).
 */
export const AjustesDeReservasRoute = () => {
  const { role } = useAccess()
  return ['ADMIN', 'OWNER', 'SUPERADMIN'].includes(role ?? '') ? <Outlet /> : <PermissionProtectedRoute permission="reservations:configure" />
}
