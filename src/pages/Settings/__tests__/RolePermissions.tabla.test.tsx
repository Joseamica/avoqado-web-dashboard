import { beforeAll, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { onlineManager } from '@tanstack/react-query'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import i18n from '@/i18n'

/** La lista de «Roles y permisos» (D12): si su lectura falla, lo dice en vez de enseñar «Sin acceso» y 0 empleados (Codex r16 #7). */
const h = vi.hoisted(() => ({ getAll: vi.fn(), sets: vi.fn(async () => ({ data: [] as unknown[] })), conModulo: true }))
const auth = {
  user: { venues: [{ id: 'v-1', slug: 'negocio' }] },
  activeVenue: { id: 'v-1' },
  staffInfo: { role: 'OWNER' },
  checkFeatureAccess: () => true,
  checkModuleAccess: () => h.conModulo,
  getVenueBySlug: () => ({ id: 'v-1', slug: 'negocio' }),
  checkVenueAccess: () => true,
  isAuthenticated: true,
  isLoading: false,
}
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/services/rolePermission.service', () => ({ default: { getAllRolePermissions: (...a: unknown[]) => h.getAll(...a) } }))
vi.mock('@/services/permissionSet.service', () => ({ default: { getAll: () => h.sets() } }))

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

  const pintar = () => {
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
    return qc
  }
  const conjunto = {
    id: 'ps-1',
    venueId: 'v-1',
    name: 'Equipo nocturno',
    description: null,
    permissions: ['orders:read'],
    color: null,
    createdBy: null,
    createdAt: '',
    updatedAt: '',
    _count: { staffVenues: 2 },
  }

  it('r17 #6 si falla la lectura de puestos, los conjuntos que sí cargaron se siguen viendo (sin filas inventadas de puestos)', async () => {
    h.getAll.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })
    h.sets.mockResolvedValue({ data: [conjunto] })
    pintar()
    expect(await screen.findByText('Equipo nocturno', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    expect(screen.queryByText(/Sin Acceso|Sin acceso/)).not.toBeInTheDocument()
  })

  it('r17 #6 sin red y sin copia: el aviso, y ni «Sin acceso» ni 0 empleados de puestos', async () => {
    h.getAll.mockResolvedValue({ success: true, data: [] })
    h.sets.mockResolvedValue({ data: [] })
    onlineManager.setOnline(false)
    try {
      pintar()
      await new Promise(r => setTimeout(r, 300))
      expect(screen.queryByText(/Sin Acceso|Sin acceso/)).not.toBeInTheDocument()
      expect(h.getAll).not.toHaveBeenCalled()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  // hz:828283a6:D8, auditoría r1 #1: con todo apagado quedaban guardados los nombres sin casilla y la fila decía «1 permisos».
  it('un puesto o un conjunto que sólo conserva casillas sin uso dice «Sin Acceso»; lo que sí abre algo se sigue contando', async () => {
    const puesto = (role: string, permissions: string[]) => ({ role, permissions, deniedPermissions: [], isCustom: true, staffCount: 1 })
    h.getAll.mockResolvedValue({
      success: true,
      data: [puesto('VIEWER', ['products:read']), puesto('WAITER', ['products:read', 'venues:manage'])],
    })
    h.sets.mockResolvedValue({ data: [{ ...conjunto, permissions: ['tpv-devices:manage', 'tpv-orders:void', 'products:*'] }] })
    pintar()
    const fila = async (nombre: string) => (await screen.findByText(nombre, {}, { timeout: 15000 })).closest('button')
    expect(await fila('VIEWER')).toHaveTextContent('Sin Acceso')
    expect(await fila('Equipo nocturno')).toHaveTextContent('Sin Acceso')
    expect(await fila('WAITER')).toHaveTextContent('1 permisos')
  })

  // hz:99e19f75:D27, Codex r1 #5: el resumen decía «Operaciones Principales» por permisos que el editor ya no enseña.
  it.each([
    [false, 'Ventas y Órdenes', 'Sin Acceso'],
    [true, 'Operaciones Principales, Ventas y Órdenes', 'Operaciones Principales'],
  ])('el resumen sólo cuenta casillas que el negocio ve (módulo: %s)', async (conModulo, delPuesto, delConjunto) => {
    h.conModulo = conModulo
    try {
      h.getAll.mockResolvedValue({
        success: true,
        data: [{ role: 'WAITER', permissions: ['cash-out:withdraw', 'orders:read'], deniedPermissions: [], isCustom: true, staffCount: 1 }],
      })
      h.sets.mockResolvedValue({ data: [{ ...conjunto, permissions: ['cash-out:withdraw'] }] })
      pintar()
      const acceso = async (nombre: string) =>
        (await screen.findByText(nombre, {}, { timeout: 15000 })).closest('button')!.querySelector('.line-clamp-2')!.textContent!.trim()
      expect(await acceso('WAITER')).toBe(delPuesto)
      expect(await acceso('Equipo nocturno')).toBe(delConjunto)
    } finally {
      h.conModulo = true
    }
  })

  it('r18 #7 la lectura de puestos colgada no deja en gris los conjuntos que ya llegaron', async () => {
    h.getAll.mockImplementation(() => new Promise(() => {}))
    h.sets.mockResolvedValue({ data: [conjunto] })
    pintar()
    expect(await screen.findByText('Equipo nocturno', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByTestId('puestos-cargando')).toBeInTheDocument()
    expect(screen.queryByText(/Sin Acceso|Sin acceso/)).not.toBeInTheDocument()
  })

  it('r18 #7 y al revés: los conjuntos colgados no esconden los puestos que ya llegaron', async () => {
    h.getAll.mockResolvedValue({
      success: true,
      data: [{ role: 'WAITER', permissions: ['orders:read'], deniedPermissions: [], isCustom: false, staffCount: 3 }],
    })
    h.sets.mockImplementation(() => new Promise(() => {}))
    pintar()
    expect(await screen.findByText('WAITER', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(screen.getByTestId('conjuntos-cargando')).toBeInTheDocument()
  })

  it('r19 #3 si fallan los conjuntos: su aviso con «Reintentar» y nunca «No se encontraron…» al buscar', async () => {
    h.getAll.mockResolvedValue({
      success: true,
      data: [{ role: 'WAITER', permissions: ['orders:read'], deniedPermissions: [], isCustom: false, staffCount: 3 }],
    })
    h.sets.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout' })
    pintar()
    expect(await screen.findByText('WAITER', {}, { timeout: 15000 })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Reintentar' }, { timeout: 15000 })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Filtrar conjuntos de permisos'), { target: { value: 'Equipo nocturno' } })
    expect(screen.queryByText('No se encontraron permisos que coincidan con tu búsqueda')).not.toBeInTheDocument()
  })

  it('r19 #5 el filtro busca por el nombre que enseña la fila (el de la lectura de puestos)', async () => {
    h.getAll.mockResolvedValue({
      success: true,
      data: [
        {
          role: 'WAITER',
          permissions: ['orders:read'],
          deniedPermissions: [],
          isCustom: false,
          staffCount: 3,
          apariencia: { displayName: 'Encargada', description: null, color: null, showAsSeller: true },
          versionApariencia: 'a1',
        },
      ],
    })
    h.sets.mockResolvedValue({ data: [] })
    pintar()
    expect(await screen.findByText('Encargada', {}, { timeout: 15000 })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Filtrar conjuntos de permisos'), { target: { value: 'Encarg' } })
    expect(screen.getByText('Encargada')).toBeInTheDocument()
  })

  it('r20 #3 si falla el refresco de conjuntos con una lista ya cargada, no dice «No se encontraron…»', async () => {
    h.getAll.mockResolvedValue({
      success: true,
      data: [{ role: 'WAITER', permissions: ['orders:read'], deniedPermissions: [], isCustom: false, staffCount: 3 }],
    })
    h.sets.mockResolvedValueOnce({ data: [] }).mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout' })
    const qc = pintar()
    expect(await screen.findByText('WAITER', {}, { timeout: 15000 })).toBeInTheDocument()
    await act(async () => {
      await qc.refetchQueries({ type: 'all' })
    })
    fireEvent.change(screen.getByPlaceholderText('Filtrar conjuntos de permisos'), { target: { value: 'Equipo nocturno' } })
    expect(screen.queryByText('No se encontraron permisos que coincidan con tu búsqueda')).not.toBeInTheDocument()
  })
})
