import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'
import api from '@/api'
import { EDITOR_DE_PERMISOS } from '@/lib/permissions/editorDePermisos'
import { StaffRole } from '@/types'

// Role Permission interfaces
export interface RolePermission {
  role: StaffRole
  /** La lista que concede el puesto: la que guardó la sucursal o, si nunca guardó una, la de fábrica. */
  permissions: string[]
  /** Los SERVIDORES de antes de la fase 6 mandaban aquí lo quitado; ahora siempre viene vacío. */
  deniedPermissions?: string[]
  isCustom: boolean
  /** ¿Hay una lista guardada que restablecer? Aparte de «Personalizado» (hz:e255fb63:D1). Un SERVIDOR viejo no lo manda: vale `isCustom`. */
  puedeRestablecer?: boolean
  modifiedBy: {
    id: string
    firstName: string
    lastName: string
    email: string
  } | null
  modifiedAt: string | null
  staffCount?: number
  /**
   * «Permisos como Square» (hz:e255fb63:D3, fase 3). Opcionales: un SERVIDOR viejo no los manda y el editor sigue como hoy.
   * - `admiteCambios`: el SERVIDOR acepta `cambios` (sólo las casillas tocadas) para este puesto.
   * - `accesoTotal`: el puesto tiene «Todos los permisos» (`*:*`).
   * - `permisosAbiertos`: lo que el puesto puede, con los comodines ya abiertos (`*:refund` → `payments:refund`); con esto
   *   se pintan las casillas.
   * - `version`: lo que el editor devuelve al guardar o restablecer; si otra persona cambió el puesto, 409.
   */
  admiteCambios?: boolean
  accesoTotal?: boolean
  permisosAbiertos?: string[]
  listaExacta?: boolean
  version?: string
  /**
   * D12, rumbo C: la Apariencia del puesto y su versión, en la MISMA lectura que las casillas. Opcionales: un SERVIDOR viejo no
   * los manda y el editor deja la Apariencia en gris.
   */
  apariencia?: AparienciaDelPuesto
  versionApariencia?: string
}

export interface AparienciaDelPuesto {
  displayName: string
  description: string | null
  color: string | null
  showAsSeller: boolean
}

/** Lo que el editor manda de la Apariencia: SÓLO lo que el dueño cambió. `color: null` lo quita; `description: ''`, también. */
export type CambiosDeApariencia = Partial<{ displayName: string; description: string; color: string | null; showAsSeller: boolean }>

export interface RoleHierarchyInfo {
  hierarchy: Record<StaffRole, number>
  modifiableRoles: Record<StaffRole, StaffRole[]>
  criticalPermissions: string[]
  defaultPermissions: Record<StaffRole, string[]>
  userRole: StaffRole
  /** Qué necesita cada permiso, también los que no tienen casilla (hz:e255fb63:D3). Opcional: un SERVIDOR viejo no lo manda. */
  dependenciasDelEditor?: Record<string, readonly string[]>
}

/** Lo que el dueño tocó en el editor nuevo; `accesoTotal` sólo si movió «Todos los permisos». */
export interface CambiosDelPuesto {
  marcar: string[]
  desmarcar: string[]
  accesoTotal?: boolean
}

export interface UpdateRolePermissionsRequest {
  permissions: string[]
  /** Ver `RolePermission.deniedPermissions`. Opcional: el servidor lo trata como `[]`. */
  deniedPermissions?: string[]
}

export interface RolePermissionResponse {
  success: boolean
  message?: string
  data: RolePermission
}

export interface AllRolePermissionsResponse {
  success: boolean
  data: RolePermission[]
  /** hz:e255fb63:D1: cajas y terminales con una versión anterior, que enseñan el contacto aunque la casilla esté apagada. `null`: no se sabe. */
  aparatosQueEnsenanElContacto?: number | null
}

export interface RoleHierarchyResponse {
  success: boolean
  data: RoleHierarchyInfo
}

// Role Permission Management Service
export const rolePermissionService = {
  /**
   * Get all role permissions for a venue
   * Returns both custom and default permissions for each role
   */
  async getAllRolePermissions(venueId: string, config?: ConfigDeLectura): Promise<AllRolePermissionsResponse> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/role-permissions`, config)
    return response.data
  },

  /**
   * Get permissions for a specific role
   */
  async getRolePermissions(venueId: string, role: StaffRole): Promise<RolePermissionResponse> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/role-permissions/${role}`)
    return response.data
  },

  /**
   * Update permissions for a specific role
   * Includes hierarchy and self-lockout validation on backend
   */
  async updateRolePermissions(
    venueId: string,
    role: StaffRole,
    permissions: string[],
    /**
     * Lo que el admin QUITÓ. Sin esto, desmarcar una casilla no hacía nada: el campo
     * `permissions` es aditivo en el backend, así que la pantalla creía estar reemplazando
     * la lista y el backend la sumaba a los permisos de fábrica. Ver el KDoc del tipo.
     */
    deniedPermissions: string[] = [],
  ): Promise<RolePermissionResponse> {
    // Con límite también en el formato viejo: «Guardando…» bloquea cerrar y no puede esperar para siempre (Codex r12 #7).
    const response = await api.put(
      `/api/v1/dashboard/venues/${venueId}/role-permissions/${role}`,
      { permissions, deniedPermissions, editorDePermisos: EDITOR_DE_PERMISOS },
      { timeout: 30_000 },
    )
    return response.data
  },

  /**
   * Guarda SÓLO las casillas que el dueño tocó, con la `version` con que se abrió el editor (hz:e255fb63:D3). Sin el reintento
   * automático de `api.ts`: repetirlo con la misma versión daría 409 aunque el primero sí se guardó, y el dueño debe ver el
   * resultado real.
   */
  async guardarCambios(
    venueId: string,
    role: StaffRole,
    cambios: CambiosDelPuesto,
    version: string,
    // D12, rumbo C: la Apariencia viaja en la MISMA petición y el SERVIDOR la guarda en la misma transacción que las casillas.
    // `versionApariencia` va también sin Apariencia que guardar: si otra persona renombró el puesto, 409 (Codex r18 #1).
    apariencia?: { apariencia?: CambiosDeApariencia; versionApariencia: string },
  ): Promise<RolePermissionResponse> {
    const response = await api.put(
      `/api/v1/dashboard/venues/${venueId}/role-permissions/${role}`,
      { cambios, version, ...(apariencia ?? {}), editorDePermisos: EDITOR_DE_PERMISOS },
      // Con tiempo límite: un SERVIDOR que no contesta no deja el editor en «Guardando…» para siempre (Codex r10 #5).
      { repetible: false, timeout: 30_000 },
    )
    return response.data
  },

  /**
   * Delete custom permissions for a role (revert to defaults). `version` (la del GET) sólo la manda el editor nuevo.
   */
  async deleteRolePermissions(
    venueId: string,
    role: StaffRole,
    version?: string,
    /** D12, rumbo C (Codex r18 #1): la versión de la Apariencia que leyó el editor; si otra persona la cambió, 409. */
    versionApariencia?: string,
  ): Promise<RolePermissionResponse> {
    const response = await api.delete(
      `/api/v1/dashboard/venues/${venueId}/role-permissions/${role}`,
      // Sin reintento: la repetición de una respuesta perdida llevaría la versión vieja y daría un 409 falso.
      version
        ? {
            params: { version, ...(versionApariencia ? { versionApariencia } : {}), editorDePermisos: EDITOR_DE_PERMISOS },
            repetible: false,
            timeout: 30_000,
          }
        : { timeout: 30_000 },
    )
    return response.data
  },

  /**
   * Get role hierarchy information
   * Returns which roles can modify which other roles, critical permissions, etc.
   */
  async getRoleHierarchyInfo(config?: ConfigDeLectura, venueId?: string): Promise<RoleHierarchyResponse> {
    // Con la sucursal que se edita: sin ella el SERVIDOR revisa el permiso en la de la sesión, que puede ser otra (otra pestaña).
    const headers = venueId ? { 'x-venue-id': venueId } : undefined
    const response = await api.get('/api/v1/dashboard/role-permissions/hierarchy', { ...config, headers })
    return response.data
  },
}

export default rolePermissionService
