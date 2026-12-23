import { beforeEach, describe, expect, it, vi } from 'vitest'

// Permisos 4d-1 (hz:a3cf9914:D28): crear o editar un conjunto dice con qué editor se guarda. El SERVIDOR contesta «recarga la
// página del navegador» a una pestaña de antes de un cambio de significado de las casillas, y no escribe nada.
const mockPost = vi.fn()
const mockPut = vi.fn()
vi.mock('@/api', () => ({
  default: {
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
  },
}))

import permissionSetService from '@/services/permissionSet.service'
import { EDITOR_DE_PERMISOS } from '@/lib/permissions/editorDePermisos'

describe('permissionSetService: dice con qué editor guarda', () => {
  beforeEach(() => {
    mockPost.mockReset().mockResolvedValue({ data: {} })
    mockPut.mockReset().mockResolvedValue({ data: {} })
  })

  it('crear', async () => {
    await permissionSetService.create('v1', { name: 'Caja', permissions: ['orders:read'] })
    expect(mockPost).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/permission-sets', {
      name: 'Caja',
      permissions: ['orders:read'],
      editorDePermisos: EDITOR_DE_PERMISOS,
    })
  })

  it('editar', async () => {
    await permissionSetService.update('v1', 'ps-1', { permissions: ['orders:read'], basePermissions: ['orders:read', 'orders:comp'] })
    expect(mockPut).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/permission-sets/ps-1', {
      permissions: ['orders:read'],
      basePermissions: ['orders:read', 'orders:comp'],
      editorDePermisos: EDITOR_DE_PERMISOS,
    })
  })

  it('el editor de hoy es el 3: el de hz:58b9ff48:D2, donde cada casilla de un conjunto concede sólo lo suyo', () => {
    expect(EDITOR_DE_PERMISOS).toBe(3)
  })
})
