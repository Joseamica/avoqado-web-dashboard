import { beforeAll, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import i18n from '@/i18n'

/** La lista de «Roles y permisos» (D12): si su lectura falla, lo dice en vez de enseñar «Sin acceso» y 0 empleados (Codex r16 #7). */
const h = vi.hoisted(() => ({ getAll: vi.fn() }))
const auth = {
  user: { venues: [{ id: 'v-1', slug: 'negocio' }] },
  activeVenue: { id: 'v-1' },
  staffInfo: { role: 'OWNER' },
  checkFeatureAccess: () => true,
  checkModuleAccess: () => true,
  getVenueBySlug: () => ({ id: 'v-1', slug: 'negocio' }),
  checkVenueAccess: () => true,
  isAuthenticated: true,
  isLoading: false,
}
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/services/rolePermission.service', () => ({ default: { getAllRolePermissions: (...a: unknown[]) => h.getAll(...a) } }))
vi.mock('@/services/permissionSet.service', () => ({ default: { getAll: async () => ({ data: [] }) } }))

import RolePermissions from '../RolePermissions'

beforeAll(async () => {
  await i18n.changeLanguage('es')
})

describe('lista de puestos', () => {
  it('r16 #7 si la lectura de permisos se agota, sale el aviso con «Reintentar» y no «Sin acceso» ni 0', async () => {
    h.getAll.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/venues/negocio/settings/roles']}>
          <Routes>
            <Route path="/venues/:slug/settings/roles" element={<RolePermissions />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('No pudimos cargar esta información. Inténtalo de nuevo.', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(screen.queryByText(/Sin Acceso|Sin acceso/)).not.toBeInTheDocument()
  })
})
