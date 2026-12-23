// hz:a221c0c8:D1: quien no tiene `role-config:read` no pide los nombres de los puestos (antes: un 403 por pantalla).
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ leer: vi.fn(), can: vi.fn(), venueId: 'v1' as string | null }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: m.can }) }))
vi.mock('../use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { id: m.venueId, type: 'RESTAURANT' }, venueId: m.venueId }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { venues: [{ id: 'v-org' }] } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'es' } }) }))
vi.mock('@/services/role-config.service', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/role-config.service')>()
  return { ...real, default: { ...real.default, getRoleConfigs: (...a: unknown[]) => m.leer(...a) } }
})

import { useRoleConfig } from '../use-role-config'

const envolver = () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  m.venueId = 'v1'
  m.leer.mockResolvedValue({ configs: [{ role: 'MANAGER', displayName: 'Encargado', isActive: true, sortOrder: 1 }] })
})

describe('useRoleConfig y el permiso role-config:read', () => {
  it('sin el permiso no pide los nombres y usa los de fábrica', async () => {
    m.can.mockReturnValue(false)
    const { result } = renderHook(() => useRoleConfig(), { wrapper: envolver() })
    await new Promise(r => setTimeout(r, 20))
    expect(m.leer).not.toHaveBeenCalled()
    expect(result.current.getDisplayName('MANAGER')).not.toBe('Encargado')
  })

  it('con el permiso pide los nombres de la sucursal', async () => {
    m.can.mockImplementation((p: string) => p === 'role-config:read')
    const { result } = renderHook(() => useRoleConfig(), { wrapper: envolver() })
    await waitFor(() => expect(result.current.getDisplayName('MANAGER')).toBe('Encargado'))
    expect(m.leer).toHaveBeenCalledWith('v1', expect.anything())
  })

  it('en páginas de la organización (sin sucursal en la URL) sigue pidiéndolos con la primera sucursal', async () => {
    m.venueId = null
    m.can.mockReturnValue(false) // sin sucursal no hay permisos cargados
    const { result } = renderHook(() => useRoleConfig(), { wrapper: envolver() })
    await waitFor(() => expect(result.current.getDisplayName('MANAGER')).toBe('Encargado'))
    expect(m.leer).toHaveBeenCalledWith('v-org', expect.anything())
  })
})
