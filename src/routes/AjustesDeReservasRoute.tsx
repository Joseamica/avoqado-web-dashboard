import { Outlet } from 'react-router-dom'
import { useAccess } from '@/hooks/use-access'
import { PermissionProtectedRoute } from './PermissionProtectedRoute'

/**
 * Ajustes de reservas (General, Canales y Marca): los abre quien puede guardarlos y, sin poder guardar, el gerente, el administrador y el
 * dueño: ya abrían alguna, y adentro hay cosas con su propio permiso (profesionistas, horario del equipo, Google Calendar) que conservan (hz:0e9fdf20:D25). El menú usa la misma regla (`permisoDeAjustes` en `app-sidebar`).
 */
export const AjustesDeReservasRoute = () => {
  const { role } = useAccess()
  return ['MANAGER', 'ADMIN', 'OWNER', 'SUPERADMIN'].includes(role ?? '') ? (
    <Outlet />
  ) : (
    <PermissionProtectedRoute permission="reservations:configure" />
  )
}
