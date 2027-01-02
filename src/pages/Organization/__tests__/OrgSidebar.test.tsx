import { forwardRef } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import i18n from '@/i18n'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useAuth } from '@/context/AuthContext'
import { useCurrentVenue } from '@/hooks/use-current-venue'

// ─── Mocks ─────────────────────────────────────────────────────

vi.mock('@/hooks/use-current-organization', () => ({
  useCurrentOrganization: vi.fn(),
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: vi.fn(),
}))

vi.mock('@/services/impersonation.service', () => ({ default: { getStatus: async () => ({ isImpersonating: false }) } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: vi.fn(),
}))

// Mock the sidebar primitives — render as simple HTML so we can query text
vi.mock('@/components/ui/sidebar', () => ({
  Sidebar: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => (
    <aside data-testid="sidebar" {...props}>{children}</aside>
  ),
  SidebarContent: ({ children }: React.PropsWithChildren) => <div data-testid="sidebar-content">{children}</div>,
  SidebarFooter: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarHeader: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarMenu: ({ children }: React.PropsWithChildren) => <ul>{children}</ul>,
  SidebarMenuButton: forwardRef<HTMLButtonElement, React.PropsWithChildren<{ asChild?: boolean; size?: string }>>(
    ({ children, asChild, size: _size, ...props }, ref) =>
      asChild ? (
        <div>{children}</div>
      ) : (
        <button ref={ref} {...props}>
          {children}
        </button>
      ),
  ),
  SidebarMenuItem: ({ children }: React.PropsWithChildren) => <li>{children}</li>,
  SidebarRail: () => <div />,
  SidebarGroup: ({ children }: React.PropsWithChildren) => <div data-testid="sidebar-group">{children}</div>,
  SidebarGroupLabel: ({ children }: React.PropsWithChildren) => <h3 data-testid="group-label">{children}</h3>,
  SidebarGroupContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  useSidebar: () => ({ isMobile: false, setOpenMobile: () => {} }),
}))

vi.mock('@/components/Sidebar/nav-user', () => ({
  NavUser: () => <div data-testid="nav-user" />,
}))

vi.mock('@/components/ui/avatar', () => ({
  Avatar: ({ children }: React.PropsWithChildren<Record<string, unknown>>) => <div>{children}</div>,
  AvatarImage: () => <span />,
  AvatarFallback: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
}))

// ─── Import component under test (AFTER all vi.mock calls) ────

import OrgSidebar from '../components/OrgSidebar'

// ─── Typed mock accessors ──────────────────────────────────────

const mockedUseAuth = vi.mocked(useAuth)
const mockedUseCurrentOrganization = vi.mocked(useCurrentOrganization)
const mockedUseCurrentVenue = vi.mocked(useCurrentVenue)

// ─── Helpers ───────────────────────────────────────────────────

const ORG_ID = 'org-test-001'

function makeWLVenue(orgId: string) {
  return {
    id: 'venue-alpha',
    name: 'Tienda Alpha',
    slug: 'venue-alpha',
    organizationId: orgId,
    organization: { id: orgId, name: 'Test Organization' },
    role: 'OWNER',
    modules: [
      { module: { id: 'mod-wl', code: 'WHITE_LABEL_DASHBOARD', name: 'White Label' }, enabled: true },
    ],
    features: [],
  }
}

function makeNonWLVenue(orgId: string) {
  return {
    id: 'venue-alpha',
    name: 'Tienda Alpha',
    slug: 'venue-alpha',
    organizationId: orgId,
    organization: { id: orgId, name: 'Test Organization' },
    role: 'OWNER',
    modules: [
      { module: { id: 'mod-team', code: 'TEAM', name: 'Team Management' }, enabled: true },
    ],
    features: [],
  }
}

/** Lo que la sesión sabe de sus sucursales y usan los enlaces para abrirlas. */
const rutasDeSucursal = {
  getVenueBySlug: (slug: string) => ({ slug }),
  getVenueBasePath: (venue: { slug: string }) => `/venues/${venue.slug}`,
}

function renderSidebar() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/organizations/${ORG_ID}`]}>
        <Routes>
          <Route path="/organizations/:orgId/*" element={<OrgSidebar />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

// ─── Tests ─────────────────────────────────────────────────────

describe('OrgSidebar', () => {
  beforeAll(async () => void (await i18n.changeLanguage('es')))

  beforeEach(() => {
    mockedUseCurrentOrganization.mockReturnValue({
      organization: { name: 'Test Organization' } as any,
      orgId: ORG_ID,
      orgSlug: ORG_ID,
      basePath: `/organizations/${ORG_ID}`,
      venues: [],
    venuesQuery: { data: [], isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined },
      statsQuery: { data: undefined, isLoading: false, isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined },
      hasSerializedInventory: false,
      isLoading: false,
      isOwner: true,
      error: null,
    })

    mockedUseCurrentVenue.mockReturnValue({
      venue: null,
      venueId: null,
      venueSlug: null,
      isLoading: false,
      hasVenueAccess: false,
      isWhiteLabelMode: false,
      venueBasePath: '/venues',
      fullBasePath: '/venues',
    } as any)
  })

  it('shows "Configuracion Org." section when org has WHITE_LABEL_DASHBOARD module', () => {
    const wlVenue = makeWLVenue(ORG_ID)

    mockedUseAuth.mockReturnValue({
      ...rutasDeSucursal,
      user: { role: 'OWNER', firstName: 'Test', lastName: 'User', email: 'test@test.com' },
      allVenues: [wlVenue],
      isAuthenticated: true,
    } as any)

    renderSidebar()

    // Section label should be present
    expect(screen.getByText('Configuración del negocio')).toBeInTheDocument()

    // Core WL items should be present (staff-assignment was removed in the sidebar refactor 61576cac)
    expect(screen.getByText('Configuración TPV')).toBeInTheDocument()
    expect(screen.getByText('Metas')).toBeInTheDocument()
    expect(screen.getByText('Categorías')).toBeInTheDocument()
    expect(screen.getByText('Mensajes')).toBeInTheDocument()
  })

  it('shows Comisiones link for white-label orgs', () => {
    const wlVenue = makeWLVenue(ORG_ID)

    mockedUseAuth.mockReturnValue({
      ...rutasDeSucursal,
      user: { role: 'OWNER', firstName: 'Test', lastName: 'User', email: 'test@test.com' },
      allVenues: [wlVenue],
      isAuthenticated: true,
    } as any)

    renderSidebar()

    expect(screen.getByRole('link', { name: /Comisiones/i })).toHaveAttribute('href', `/organizations/${ORG_ID}/comisiones`)
  })

  it('hides "Configuracion Org." section when org has no WHITE_LABEL_DASHBOARD module', () => {
    const nonWLVenue = makeNonWLVenue(ORG_ID)

    mockedUseAuth.mockReturnValue({
      ...rutasDeSucursal,
      user: { role: 'OWNER', firstName: 'Test', lastName: 'User', email: 'test@test.com' },
      allVenues: [nonWLVenue],
      isAuthenticated: true,
    } as any)

    renderSidebar()

    // Section label should NOT be present
    expect(screen.queryByText('Configuración del negocio')).not.toBeInTheDocument()

    // WL-specific items should NOT be present
    expect(screen.queryByText('Configuración TPV')).not.toBeInTheDocument()
    expect(screen.queryByText('Asignación de Personal')).not.toBeInTheDocument()
  })

  it('muestra «Celulares de promotores» sólo si la organización tiene inventario serializado', () => {
    mockedUseAuth.mockReturnValue({
      ...rutasDeSucursal,
      user: { role: 'OWNER', firstName: 'Test', lastName: 'User', email: 'test@test.com' },
      allVenues: [makeNonWLVenue(ORG_ID)],
      isAuthenticated: true,
    } as any)

    // El beforeEach la deja sin inventario serializado.
    const sin = renderSidebar()
    expect(screen.queryByText('Celulares de promotores')).not.toBeInTheDocument()
    sin.unmount()

    mockedUseCurrentOrganization.mockReturnValue({
      organization: { name: 'Test Organization' } as any,
      orgId: ORG_ID,
      orgSlug: ORG_ID,
      basePath: `/organizations/${ORG_ID}`,
      venues: [],
      venuesQuery: { data: [], isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined },
      statsQuery: { data: undefined, isLoading: false, isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined },
      hasSerializedInventory: true,
      isLoading: false,
      isOwner: true,
      error: null,
    })
    renderSidebar()
    expect(screen.getByRole('link', { name: /Celulares de promotores/i })).toHaveAttribute(
      'href',
      `/organizations/${ORG_ID}/celulares-de-promotores`,
    )
  })

  const duena = (businessPanel?: object, primera: object = {}) =>
    mockedUseAuth.mockReturnValue({
      ...rutasDeSucursal,
      user: {
        role: 'OWNER',
        firstName: 'Test',
        lastName: 'User',
        email: 'test@test.com',
        organizationMemberships: [ORG_ID, 'org-otro'].map(organizationId => ({ organizationId, role: 'OWNER' })),
        businessPanel,
      },
      allVenues: [
        { ...makeNonWLVenue(ORG_ID), ...primera },
        { ...makeNonWLVenue('org-otro'), id: 'venue-beta', name: 'Tienda Beta', slug: 'venue-beta', organization: { id: 'org-otro', name: 'Otro Negocio' } },
      ],
      isAuthenticated: true,
    } as any)

  it('dentro de un negocio, el selector también trae arriba «Todos mis negocios»', async () => {
    duena({ entry: { kind: 'ALL' }, organizations: [] })
    renderSidebar()
    await userEvent.click(screen.getByRole('button', { name: /Test Organization/ }))
    const lista = within(await screen.findByRole('dialog'))
    const renglones = lista.getAllByRole('option')
    expect(renglones[0]).toHaveTextContent('Todos mis negocios')
    expect(renglones[0]).not.toHaveAttribute('aria-current')
    expect(lista.getByRole('option', { name: /Test Organization/ })).toHaveAttribute('aria-current', 'page')
  })

  it('sin el campo (SERVIDOR anterior), el selector trae los negocios y sucursales, sin ese renglón', async () => {
    duena()
    renderSidebar()
    await userEvent.click(screen.getByRole('button', { name: /Test Organization/ }))
    const lista = within(await screen.findByRole('dialog'))
    expect(lista.queryByText(/^Tod[oa]s mis/)).toBeNull()
    expect(lista.getByRole('option', { name: /Tienda Alpha/ })).toBeInTheDocument()
    expect(lista.getByRole('option', { name: /Otro Negocio/ })).toBeInTheDocument()
  })

  it('«Acceso Rápido» no enlaza una sucursal cerrada: el SERVIDOR no deja entrar', () => {
    duena(undefined, { status: 'CLOSED' })
    const cerrada = renderSidebar()
    expect(screen.queryByRole('link', { name: /Tienda Alpha/ })).toBeNull()
    cerrada.unmount()
    duena()
    renderSidebar()
    expect(screen.getByRole('link', { name: /Tienda Alpha/ })).toHaveAttribute('href', '/venues/venue-alpha/home')
  })

  it('el menú del negocio ya no trae «Analíticas» y dice «Personal»', () => {
    duena()
    renderSidebar()
    expect(screen.queryByText('Analíticas')).toBeNull()
    expect(screen.queryByText('Equipo')).toBeNull()
    expect(screen.getByRole('link', { name: 'Personal' })).toHaveAttribute('href', `/organizations/${ORG_ID}/team`)
    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', `/organizations/${ORG_ID}`)
  })
})
