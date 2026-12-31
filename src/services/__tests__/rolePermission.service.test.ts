import { beforeEach, describe, expect, it, vi } from 'vitest'
import { StaffRole } from '@/types'

// El editor de «Roles y permisos» manda la `version` que leyó (hz:e255fb63:D3). Si `api.ts` repite solo una petición cuya
// respuesta se perdió, la repetición llega con la versión vieja y el SERVIDOR contesta un 409 falso aunque la primera sí
// se aplicó: por eso guardar y restablecer van sin reintento.
const mockPut = vi.fn()
const mockDelete = vi.fn()
vi.mock('@/api', () => ({
  default: {
    put: (...args: unknown[]) => mockPut(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}))

import rolePermissionService from '@/services/rolePermission.service'
import { EDITOR_DE_PERMISOS } from '@/lib/permissions/editorDePermisos'
import roleConfigService from '@/services/role-config.service'

describe('rolePermissionService: guardar y restablecer sin reintento', () => {
  beforeEach(() => {
    mockPut.mockReset().mockResolvedValue({ data: {} })
    mockDelete.mockReset().mockResolvedValue({ data: {} })
  })

  it('guardarCambios manda cambios y versión sin reintento', async () => {
    await rolePermissionService.guardarCambios('v1', StaffRole.MANAGER, { marcar: ['a:b'], desmarcar: [] }, 'v-1')
    expect(mockPut).toHaveBeenCalledWith(
      '/api/v1/dashboard/venues/v1/role-permissions/MANAGER',
      // 4d-1: también con qué editor se guarda; un SERVIDOR que exige uno más nuevo contesta «recarga la página del navegador».
      { cambios: { marcar: ['a:b'], desmarcar: [] }, version: 'v-1', editorDePermisos: EDITOR_DE_PERMISOS },
      { repetible: false, timeout: 30_000 },
    )
  })

  it('Restablecer con versión va sin reintento', async () => {
    await rolePermissionService.deleteRolePermissions('v1', StaffRole.MANAGER, 'v-1')
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/role-permissions/MANAGER', {
      // Con qué editor se revierte: una pestaña de antes no dice lo que ese botón apaga (hz:e255fb63:D1).
      params: { version: 'v-1', editorDePermisos: EDITOR_DE_PERMISOS },
      repetible: false,
      timeout: 30_000,
    })
  })

  it('Restablecer sin versión (editor viejo) también tiene límite de tiempo: «Guardando…» no espera para siempre (Codex r12 #7)', async () => {
    await rolePermissionService.deleteRolePermissions('v1', StaffRole.MANAGER)
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/role-permissions/MANAGER', { timeout: 30_000 })
  })

  it('el guardado del formato viejo también tiene límite de tiempo (Codex r12 #7)', async () => {
    await rolePermissionService.updateRolePermissions('v1', StaffRole.MANAGER, ['orders:read'], ['orders:create'])
    expect(mockPut).toHaveBeenCalledWith(
      '/api/v1/dashboard/venues/v1/role-permissions/MANAGER',
      { permissions: ['orders:read'], deniedPermissions: ['orders:create'], editorDePermisos: EDITOR_DE_PERMISOS },
      { timeout: 30_000 },
    )
  })

  it('la Apariencia se manda sin reintento automático: repetirla tras 1 s pisaría el nombre que otra persona guardó (Codex r12 #5)', async () => {
    mockPut.mockResolvedValue({ data: { configs: [] } })
    const configs = [{ role: StaffRole.MANAGER, displayName: 'Gerente', isActive: true }]
    await roleConfigService.updateRoleConfigs('v1', configs)
    expect(mockPut).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/role-config', { configs }, { timeout: 30_000, repetible: false })
  })
})
