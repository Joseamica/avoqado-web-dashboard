/**
 * hz:0b19f986:D8 — el panel de marca blanca de la organización tiene botón al «Registro de actividad» y la pantalla
 * recibe la organización resuelta por su slug (la vista clásica la lee del id en la URL).
 */
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useAuth } from '@/context/AuthContext'

vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) => (options?.defaultValue as string) || key }),
}))
vi.mock('@/components/ui/sidebar', () => ({
  Sidebar: ({ children }: React.PropsWithChildren) => <aside>{children}</aside>,
  SidebarContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarFooter: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarHeader: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarMenu: ({ children }: React.PropsWithChildren) => <ul>{children}</ul>,
  SidebarMenuButton: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarMenuItem: ({ children }: React.PropsWithChildren) => <li>{children}</li>,
  SidebarRail: () => <div />,
  SidebarGroup: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  SidebarGroupLabel: ({ children }: React.PropsWithChildren) => <h3>{children}</h3>,
  SidebarGroupContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  useSidebar: () => ({ isMobile: false, setOpenMobile: () => {} }),
}))
vi.mock('@/components/Sidebar/nav-user', () => ({ NavUser: () => <div /> }))
vi.mock('@/components/ui/avatar', () => ({
  Avatar: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  AvatarImage: () => <span />,
  AvatarFallback: ({ children }: React.PropsWithChildren) => <span>{children}</span>,
}))
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  DropdownMenuItem: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuTrigger: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}))
const pantalla = vi.fn((props: { orgId?: string }) => <div data-testid="registro">{props.orgId}</div>)
vi.mock('@/pages/Organization/OrganizationActivityLog', () => ({ default: (props: { orgId?: string }) => pantalla(props) }))

import WLOrgSidebar from '../components/WLOrgSidebar'
import WLOrganizationActivityLog from '../WLOrganizationActivityLog'

const organizacion = (orgId: string | null) =>
  ({
    orgId,
    orgSlug: 'mi-org',
    basePath: '/wl/organizations/mi-org',
    organization: { id: orgId, name: 'Mi organización' },
    venues: [],
    venuesQuery: { data: [] },
    hasSerializedInventory: true,
  }) as unknown as ReturnType<typeof useCurrentOrganization>

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useAuth).mockReturnValue({ user: { firstName: 'A', lastName: 'B', email: 'a@b.c' } } as unknown as ReturnType<typeof useAuth>)
})

describe('Registro de actividad en el panel de marca blanca', () => {
  it('el menú trae «Registro de actividad» y lleva a la ruta de marca blanca', () => {
    vi.mocked(useCurrentOrganization).mockReturnValue(organizacion('org-1'))
    render(
      <MemoryRouter>
        <WLOrgSidebar />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: /organization:sidebar.activityLog/ })).toHaveAttribute(
      'href',
      '/wl/organizations/mi-org/activity-log',
    )
  })

  it('la pantalla recibe la organización resuelta por el slug', () => {
    vi.mocked(useCurrentOrganization).mockReturnValue(organizacion('org-1'))
    render(<WLOrganizationActivityLog />)
    expect(screen.getByTestId('registro')).toHaveTextContent('org-1')
  })

  it('mientras no se resuelve la organización no pide nada', () => {
    vi.mocked(useCurrentOrganization).mockReturnValue(organizacion(null))
    render(<WLOrganizationActivityLog />)
    expect(pantalla).not.toHaveBeenCalled()
  })
})
