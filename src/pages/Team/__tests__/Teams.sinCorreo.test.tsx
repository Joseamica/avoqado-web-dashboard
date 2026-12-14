// Quien se agregó sólo con PIN trae un correo interno de relleno: la lista de Equipo no lo enseña. Con PIN conocido dice
// «Sin correo · entra con PIN»; sin PIN sólo «Sin correo»; un correo real se queda igual. Se finge lo que está fuera de la
// pantalla (servicio, sesión, permisos y formularios); la tabla es la de verdad y los textos son los reales de es/*.json.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamMember } from '@/services/team.service'
import { StaffRole } from '@/types'
import Teams from '../Teams'

const m = vi.hoisted(() => ({
  venueId: 'v1',
  getTeamMembers: vi.fn(),
  rol: 'OWNER' as string,
  puestos: [] as unknown[],
  updateTeamMember: vi.fn(),
  modoMarcaBlanca: false,
  marcaBlanca: false,
  // El `enabled` con que Teams llamó a usePositions en cada pintada (false = no hay petición de puestos).
  puestosEnabled: [] as boolean[],
  invitaciones: [] as unknown[],
  cancelInvitation: vi.fn(),
  leerCupo: vi.fn(),
}))

// Textos reales de es/*.json (el espacio de nombres por omisión es `common`). Un traductor estable por espacio: Teams los usa en
// las dependencias de sus useMemo.
vi.mock('react-i18next', async () => {
  const [rh, team, common] = (await Promise.all([import('@/locales/es/rh.json'), import('@/locales/es/team.json'), import('@/locales/es/common.json')])).map(
    x => x.default as unknown,
  )
  const bundles: Record<string, unknown> = { rh, team, common }
  const buscar = (b: unknown, k: string) => k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown> | undefined)?.[p], b)
  const interpolar = (s: string, o?: Record<string, unknown>) => s.replace(/\{\{(\w+)\}\}/g, (_, n: string) => String(o?.[n] ?? ''))
  const traductores = new Map<string, unknown>()
  const i18n = { language: 'es' }
  return {
    useTranslation: (ns = 'common') => {
      if (!traductores.has(ns)) {
        traductores.set(ns, {
          t: (k: string | string[], o?: Record<string, unknown>) => {
            const llave = Array.isArray(k) ? k[0] : k
            const v = buscar(bundles[ns], llave)
            return interpolar(typeof v === 'string' ? v : String(o?.defaultValue ?? llave), o)
          },
          i18n,
        })
      }
      return traductores.get(ns)
    },
  }
})
vi.mock('@/api', () => ({ default: { get: async () => ({ data: {} }) } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: m.venueId, fullBasePath: '/venues/demo', isWhiteLabelMode: m.modoMarcaBlanca }),
}))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: m.marcaBlanca }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: m.rol }, activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => `rol:${r}`, getColor: () => undefined }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/hooks/useTeamInvitationTour', () => ({ useTeamInvitationTour: () => {} }))
vi.mock('@/services/features.service', () => ({ getVenueSeatStatus: (...a: unknown[]) => m.leerCupo(...a) }))
// `useInvalidarConteosDePuesto` es el de verdad (se prueba que activar/desactivar refresca [rh, sede]); los puestos se fingen.
vi.mock('@/hooks/useRh', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useRh')>()),
  // Como el de verdad: con `enabled` en false no hay petición ni datos.
  usePositions: (_o?: unknown, enabled = true) => {
    m.puestosEnabled.push(enabled)
    return { data: enabled ? { data: m.puestos, total: m.puestos.length, hasMore: false } : undefined }
  },
}))
vi.mock('@/services/team.service', () => ({
  default: {
    getTeamMembers: (...a: unknown[]) => m.getTeamMembers(...a),
    getPendingInvitations: async () => ({ data: m.invitaciones }),
    updateTeamMember: (...a: unknown[]) => m.updateTeamMember(...a),
    cancelInvitation: (...a: unknown[]) => m.cancelInvitation(...a),
  },
}))
vi.mock('../AsistenciaSettings', () => ({ default: () => null }))
vi.mock('../components/EditTeamMemberForm', () => ({ default: () => null }))
vi.mock('../components/InviteTeamMemberForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})
const RELLENO = 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io'
const miembro = (o: Partial<TeamMember>): TeamMember => ({
  id: 'm1',
  staffId: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  role: StaffRole.WAITER,
  active: true,
  startDate: '2026-01-01',
  endDate: null,
  pin: null,
  totalSales: 0,
  totalTips: 0,
  totalOrders: 0,
  averageRating: 0,
  permissionSetId: null,
  permissionSetName: null,
  currentAssignments: [],
  ...o,
})

beforeEach(() => {
  m.rol = 'OWNER'
  m.puestos = []
  m.invitaciones = []
  m.leerCupo.mockReset().mockResolvedValue({ allowed: true })
  m.cancelInvitation.mockReset()
  m.getTeamMembers.mockResolvedValue({
    data: [
      miembro({ id: 'm1', firstName: 'Con', lastName: 'Pin', email: RELLENO, pin: '1234' }),
      miembro({ id: 'm2', firstName: 'Sin', lastName: 'Pin', email: RELLENO.replace('ab12cd', 'zz99yy'), pin: null }),
      miembro({ id: 'm3', firstName: 'Con', lastName: 'Correo', email: 'real@example.com' }),
    ],
    meta: { totalCount: 3, pageSize: 20, currentPage: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false },
  })
})

describe('Equipo: el correo de relleno no se enseña', () => {
  it('con PIN dice «Sin correo · entra con PIN»; sin PIN sólo «Sin correo»; el real queda', async () => {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter>
          <Teams />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('real@example.com')
    expect(container.textContent).not.toContain('@internal.avoqado.io')
    expect(screen.getByText('Sin correo · entra con PIN')).toBeInTheDocument()
    expect(screen.getByText('Sin correo')).toBeInTheDocument()
  })

  it('Invitaciones pendientes: una que quedó con el relleno (alta con PIN a medias) dice «Sin correo»', async () => {
    const invitacion = (id: string, email: string) => ({
      id,
      email,
      role: StaffRole.WAITER,
      status: 'PENDING',
      expiresAt: '2026-12-31T00:00:00.000Z',
      createdAt: '2026-11-30T00:00:00.000Z',
      invitedBy: { name: 'Dueño' },
    })
    m.invitaciones = [invitacion('i1', RELLENO), invitacion('i2', 'real@example.com')]
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/venues/demo/team#invitations']}>
          <Teams />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('real@example.com')
    expect(container.textContent).not.toContain('@internal.avoqado.io')
    expect(screen.getByText('Sin correo')).toBeInTheDocument()
  })
})

describe('Equipo: cancelar una invitación que otra persona ya procesó', () => {
  it('🔴 si la primera lectura del cupo sigue en camino al cancelar, se deja terminar y se pide otra (Codex c17 #2)', async () => {
    m.invitaciones = [
      {
        id: 'i2',
        email: 'real@example.com',
        role: StaffRole.WAITER,
        status: 'PENDING',
        expiresAt: '2099-12-31T00:00:00.000Z',
        createdAt: '2026-11-30T00:00:00.000Z',
        invitedBy: { name: 'Dueño' },
      },
    ]
    m.leerCupo
      .mockReset()
      .mockReturnValueOnce(new Promise(r => setTimeout(() => r({ allowed: false, vieja: true }), 300)))
      .mockResolvedValue({ allowed: true, fresca: true })
    m.cancelInvitation.mockResolvedValue(undefined)
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/venues/demo/team#invitations']}>
          <Teams />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('real@example.com')
    await waitFor(() => expect(m.leerCupo).toHaveBeenCalledTimes(1)) // sigue en camino
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(m.leerCupo).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(cliente.getQueryData(['seatStatus', m.venueId])).toEqual({ allowed: true, fresca: true }))
  })

  it('🔴 con «ya se procesó» (409) vuelve a leer la lista y el cupo (Codex c15 #1)', async () => {
    m.invitaciones = [
      {
        id: 'i2',
        email: 'real@example.com',
        role: StaffRole.WAITER,
        status: 'PENDING',
        expiresAt: '2099-12-31T00:00:00.000Z',
        createdAt: '2026-11-30T00:00:00.000Z',
        invitedBy: { name: 'Dueño' },
      },
    ]
    m.cancelInvitation.mockRejectedValue({ response: { status: 409, data: { message: 'La invitación ya se aceptó o se procesó' } } })
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/venues/demo/team#invitations']}>
          <Teams />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('real@example.com')
    await waitFor(() => expect(m.leerCupo).toHaveBeenCalledTimes(1))
    const vecesAntes = new Map(
      cliente
        .getQueryCache()
        .findAll({ queryKey: ['team-members'] })
        .map(q => [q, q.state.dataUpdateCount]),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(m.cancelInvitation).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(m.leerCupo).toHaveBeenCalledTimes(2))
    // «Miembros» queda para releerse al abrirla (Codex c16 #2).
    expect(vecesAntes.size).toBeGreaterThan(0)
    await waitFor(() =>
      expect([...vecesAntes].every(([q, antes]) => q.state.isInvalidated || q.state.dataUpdateCount > (antes ?? 0))).toBe(true),
    )
  })

  it('🔴 la lectura de «Miembros» que iba en camino no se tira: si la nueva falla, la lista sigue ahí (Codex c18)', async () => {
    m.invitaciones = [
      {
        id: 'i2',
        email: 'invitada@example.com',
        role: StaffRole.WAITER,
        status: 'PENDING',
        expiresAt: '2099-12-31T00:00:00.000Z',
        createdAt: '2026-11-30T00:00:00.000Z',
        invitedBy: { name: 'Dueño' },
      },
    ]
    m.cancelInvitation.mockResolvedValue(undefined)
    const lista = await m.getTeamMembers.getMockImplementation()?.()
    let soltar: (v: unknown) => void = () => {}
    m.getTeamMembers
      .mockReset()
      .mockReturnValueOnce(new Promise(r => (soltar = r)))
      .mockRejectedValue(new Error('sin red'))
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/venues/demo/team#invitations']}>
          <Teams />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('invitada@example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(m.cancelInvitation).toHaveBeenCalledTimes(1))
    await act(async () => soltar(lista))
    const miembros = cliente.getQueryCache().findAll({ queryKey: ['team-members'] })
    await waitFor(() => expect(miembros.some(q => q.state.data !== undefined)).toBe(true))
  })

  it('🔴 mientras termina esa lectura, «Cancelar» de las demás invitaciones sigue disponible (Codex c19)', async () => {
    const invitacion = (id: string, email: string) => ({
      id,
      email,
      role: StaffRole.WAITER,
      status: 'PENDING',
      expiresAt: '2099-12-31T00:00:00.000Z',
      createdAt: '2026-11-30T00:00:00.000Z',
      invitedBy: { name: 'Dueño' },
    })
    m.invitaciones = [invitacion('i1', 'una@example.com'), invitacion('i2', 'otra@example.com')]
    m.cancelInvitation.mockResolvedValue(undefined)
    m.getTeamMembers.mockReset().mockReturnValue(new Promise(() => {})) // la lectura de «Miembros» no termina
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter initialEntries={['/venues/demo/team#invitations']}>
          <Teams />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByText('otra@example.com')
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0])
    await waitFor(() => expect(m.cancelInvitation).toHaveBeenCalledTimes(1))
    await waitFor(() => screen.getAllByRole('button', { name: 'Cancelar' }).forEach(b => expect(b).not.toBeDisabled()))
  })
})
