import api from '@/api'
import { EDITOR_DE_PERMISOS } from '@/lib/permissions/editorDePermisos'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'

export interface PermissionSet {
  id: string
  venueId: string
  name: string
  description: string | null
  permissions: string[]
  color: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  _count: { staffVenues: number }
}

export interface CreatePermissionSetRequest {
  name: string
  description?: string
  permissions: string[]
  color?: string
  /**
   * «Ver el historial de ventas de todo el equipo» (`orders:read-all`) se quitó A PROPÓSITO. Sin esta marca, el SERVIDOR se lo
   * conserva a todo conjunto que abre cuentas o cobros (un panel que no conoce el permiso lo guardaría sin él).
   */
  withoutTeamSalesHistory?: boolean
  /** hz:1c2e2347:D3: el nivel de fábrica del que partió el editor; el SERVIDOR sólo rechaza lo que el guardado deja sin su dependencia. */
  nivel?: 'CASHIER' | 'MANAGER' | 'ADMIN'
}

export interface UpdatePermissionSetRequest {
  name?: string
  description?: string | null
  permissions?: string[]
  color?: string | null
  /** Ver `CreatePermissionSetRequest.withoutTeamSalesHistory`. */
  withoutTeamSalesHistory?: boolean
  /** La lista que el editor tenía al abrirse: si `permissions` es la misma, el SERVIDOR no la vuelve a escribir. */
  basePermissions?: string[]
}

export interface DuplicatePermissionSetRequest {
  name: string
}

export const permissionSetService = {
  async getAll(venueId: string, config?: ConfigDeLectura): Promise<{ success: boolean; data: PermissionSet[] }> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/permission-sets`, config)
    return response.data
  },

  async getById(venueId: string, id: string): Promise<{ success: boolean; data: PermissionSet }> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/permission-sets/${id}`)
    return response.data
  },

  async create(venueId: string, data: CreatePermissionSetRequest): Promise<{ success: boolean; data: PermissionSet }> {
    // 4d-1: con qué editor se guarda (una pestaña vieja recibe 409 PANEL_DESACTUALIZADO).
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/permission-sets`, {
      ...data,
      editorDePermisos: EDITOR_DE_PERMISOS,
    })
    return response.data
  },

  async update(venueId: string, id: string, data: UpdatePermissionSetRequest): Promise<{ success: boolean; data: PermissionSet }> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/permission-sets/${id}`, {
      ...data,
      editorDePermisos: EDITOR_DE_PERMISOS,
    })
    return response.data
  },

  async remove(venueId: string, id: string): Promise<{ success: boolean; data: { deleted: boolean; affectedStaff: number } }> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/permission-sets/${id}`)
    return response.data
  },

  async duplicate(venueId: string, id: string, data: DuplicatePermissionSetRequest): Promise<{ success: boolean; data: PermissionSet }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/permission-sets/${id}/duplicate`, data)
    return response.data
  },

  async assignToStaff(
    venueId: string,
    teamMemberId: string,
    permissionSetId: string | null,
  ): Promise<{ success: boolean; data: { permissionSetId: string | null; permissionSetName: string | null } }> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/team/${teamMemberId}/permission-set`, { permissionSetId })
    return response.data
  },
}

export default permissionSetService
