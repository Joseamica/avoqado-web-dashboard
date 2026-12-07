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

describe('rolePermissionService: guardar y restablecer sin reintento', () => {
  beforeEach(() => {
    mockPut.mockReset().mockResolvedValue({ data: {} })
    mockDelete.mockReset().mockResolvedValue({ data: {} })
  })

  it('guardarCambios manda cambios y versión sin reintento', async () => {
    await rolePermissionService.guardarCambios('v1', StaffRole.MANAGER, { marcar: ['a:b'], desmarcar: [] }, 'v-1')
    expect(mockPut).toHaveBeenCalledWith(
      '/api/v1/dashboard/venues/v1/role-permissions/MANAGER',
      { cambios: { marcar: ['a:b'], desmarcar: [] }, version: 'v-1' },
      { repetible: false, timeout: 30_000 },
    )
  })

  it('Restablecer con versión va sin reintento', async () => {
    await rolePermissionService.deleteRolePermissions('v1', StaffRole.MANAGER, 'v-1')
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/role-permissions/MANAGER', {
      params: { version: 'v-1' },
      repetible: false,
      timeout: 30_000,
    })
  })

  it('Restablecer sin versión (editor viejo) sigue como hoy', async () => {
    await rolePermissionService.deleteRolePermissions('v1', StaffRole.MANAGER)
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/role-permissions/MANAGER', undefined)
  })
})
