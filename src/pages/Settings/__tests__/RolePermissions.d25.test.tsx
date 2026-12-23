import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import i18n from '@/i18n'

/**
 * hz:a3cf9914:D25 (Codex r20 #2 y #4): los conjuntos y los nombres de los puestos con el manejo normal de TanStack.
 * #2: la tabla no hereda una lectura de conjuntos sin plazo que empezó «Editar miembro».
 * #4: otra pestaña ve el nombre nuevo al volver, no 5 min después.
 */
const h = vi.hoisted(() => ({
  sets: vi.fn(),
  puestos: vi.fn(),
  nombres: vi.fn(),
}))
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
// El dueño trae `role-config:read`: sin él el hook ya no pide los nombres (hz:a221c0c8:D1). Lo demás, como lo da el hook real.
vi.mock('@/hooks/use-access', async importOriginal => {
  const real = await importOriginal<typeof import('@/hooks/use-access')>()
  return {
    ...real,
    useAccess: () => {
      const acceso = real.useAccess()
      return { ...acceso, can: (p: string) => p === 'role-config:read' || acceso.can(p) }
    },
  }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venue: { type: 'RESTAURANT' }, venueId: 'v-1' }) }))
vi.mock('@/services/team.service', () => ({ default: { updateTeamMember: vi.fn() } }))
vi.mock('@/services/rolePermission.service', () => ({ default: { getAllRolePermissions: (...a: unknown[]) => h.puestos(...a) } }))
vi.mock('@/services/permissionSet.service', () => ({ default: { getAll: (...a: unknown[]) => h.sets(...a), assignToStaff: vi.fn() } }))
vi.mock('@/services/role-config.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/role-config.service')>()),
  default: { getRoleConfigs: (...a: unknown[]) => h.nombres(...a) },
}))

import RolePermissions from '../RolePermissions'
import EditTeamMemberForm from '@/pages/Team/components/EditTeamMemberForm'
import { useRoleConfig } from '@/hooks/use-role-config'

beforeAll(async () => {
  await i18n.changeLanguage('es')
})
beforeEach(() => {
  for (const f of [h.sets, h.puestos, h.nombres]) f.mockReset()
  h.puestos.mockResolvedValue({ success: true, data: [] })
  h.nombres.mockResolvedValue({ configs: [] })
})

const miembro: any = {
  id: 's1', firstName: 'Ana', lastName: 'López', email: 'ana@example.com', role: 'WAITER', active: true, permissionSetId: null,
  startDate: '2026-01-01', endDate: null, pin: null, totalSales: 0, totalTips: 0, totalOrders: 0, averageRating: 0,
}
const tabla = (
  <MemoryRouter initialEntries={['/venues/negocio/settings/roles']}>
    <Routes>
      <Route path="/venues/:slug/settings/roles" element={<RolePermissions />} />
    </Routes>
  </MemoryRouter>
)

describe('D25 · r20 #2 conjuntos con el mismo plazo en la tabla y en «Editar miembro»', () => {
  it('cerrar «Editar miembro» con la lectura en vuelo y abrir la tabla: toda lectura de conjuntos lleva el plazo de 30 s', async () => {
    h.sets.mockImplementation(() => new Promise(() => {}))
    const qc = new QueryClient()
    const equipo = render(
      <QueryClientProvider client={qc}>
        <EditTeamMemberForm venueId="v-1" teamMember={miembro} onSuccess={() => undefined} />
      </QueryClientProvider>,
    )
    await waitFor(() => expect(h.sets).toHaveBeenCalledTimes(1))
    equipo.unmount()
    render(<QueryClientProvider client={qc}>{tabla}</QueryClientProvider>)
    // La tabla no se queda colgada de la lectura sin plazo de «Equipo»: pide la suya.
    await waitFor(() => expect(h.sets).toHaveBeenCalledTimes(2), { timeout: 5000 })
    // Las dos con el plazo TOTAL de 30 s (`leerConPlazoTotal`), sin el reintento de red de api.ts, y con el `signal` de TanStack.
    for (const [, config] of h.sets.mock.calls) {
      expect(config._retry).toBe(true)
      expect(config.timeout).toBeGreaterThan(29_000)
      expect(config.timeout).toBeLessThanOrEqual(30_000)
      expect(config.signal).toBeInstanceOf(AbortSignal)
    }
  })

  it('sin red: aviso al momento y, al volver la red, los conjuntos llegan solos', async () => {
    h.sets.mockResolvedValue({
      data: [{ id: 'ps-1', venueId: 'v-1', name: 'Equipo nocturno', description: null, permissions: [], color: null, createdBy: null, createdAt: '', updatedAt: '', _count: { staffVenues: 0 } }],
    })
    onlineManager.setOnline(false)
    try {
      render(<QueryClientProvider client={new QueryClient()}>{tabla}</QueryClientProvider>)
      expect(await screen.findAllByRole('button', { name: 'Reintentar' }, { timeout: 5000 })).not.toHaveLength(0)
      expect(h.sets).not.toHaveBeenCalled()
    } finally {
      act(() => onlineManager.setOnline(true))
    }
    expect(await screen.findByText('Equipo nocturno', {}, { timeout: 5000 })).toBeInTheDocument()
  })
})

describe('D25 · un fallo rápido se reintenta dentro del plazo total de 30 s; un plazo agotado no', () => {
  it('«Editar miembro»: un 503 pasajero no esconde «Conjunto de permisos»', async () => {
    h.sets
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockResolvedValue({
        data: [{ id: 'ps-1', venueId: 'v-1', name: 'Equipo nocturno', description: null, permissions: [], color: null, createdBy: null, createdAt: '', updatedAt: '', _count: { staffVenues: 0 } }],
      })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <EditTeamMemberForm venueId="v-1" teamMember={miembro} onSuccess={() => undefined} />
      </QueryClientProvider>,
    )
    expect(await screen.findByText(i18n.t('team:edit.permissionSet'), {}, { timeout: 5000 })).toBeInTheDocument()
    expect(h.sets).toHaveBeenCalledTimes(2)
  })

  it('la tabla: una lectura de conjuntos que se agota no se repite (sigue el tope de 30 s) y sale «Reintentar»', async () => {
    h.sets.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })
    render(<QueryClientProvider client={new QueryClient()}>{tabla}</QueryClientProvider>)
    expect(await screen.findAllByRole('button', { name: 'Reintentar' }, { timeout: 5000 })).not.toHaveLength(0)
    expect(h.sets).toHaveBeenCalledTimes(1)
  })
})

describe('D25 · r20 #4 el nombre nuevo en otra pestaña', () => {
  it('la pestaña B ve «Encargada» al volver a ella, sin esperar 5 min', async () => {
    h.nombres.mockResolvedValue({ configs: [{ role: 'CASHIER', displayName: 'Cajero', isActive: true, sortOrder: 0 }] })
    const pestanaB = new QueryClient()
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={pestanaB}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useRoleConfig(), { wrapper: envolver })
    await waitFor(() => expect(result.current.getDisplayName('CASHIER')).toBe('Cajero'))

    // En la pestaña A el DUEÑO renombra el puesto; B estaba en otra pestaña y regresa.
    h.nombres.mockResolvedValue({ configs: [{ role: 'CASHIER', displayName: 'Encargada', isActive: true, sortOrder: 0 }] })
    act(() => focusManager.setFocused(false))
    act(() => focusManager.setFocused(true))
    await waitFor(() => expect(result.current.getDisplayName('CASHIER')).toBe('Encargada'), { timeout: 3000 })
    act(() => focusManager.setFocused(undefined))
  })
})
