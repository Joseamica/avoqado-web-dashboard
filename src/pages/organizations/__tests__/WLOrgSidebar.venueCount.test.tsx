/**
 * hz:0b19f986:D9 — bajo el nombre de la organización, el panel de marca blanca decía
 * «1 key 'venues (es)' returned an object instead of string.»: la llave `organization:venues` es un objeto.
 * Ahora usa un texto con plural, con los textos reales de es y en.
 */
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import i18next from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'
import { useCurrentOrganization } from '@/hooks/use-current-organization'
import { useAuth } from '@/context/AuthContext'

vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: vi.fn() }))
vi.mock('@/context/AuthContext', () => ({ useAuth: vi.fn() }))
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

import WLOrgSidebar from '../components/WLOrgSidebar'

const venues = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `v${i}`, slug: `t${i}`, name: `Tienda ${i}` }))

async function pintar(lng: 'es' | 'en', n: number) {
  const i18n = i18next.createInstance()
  await i18n.use(initReactI18next).init({ lng, fallbackLng: 'es', resources: { es: { organization: es }, en: { organization: en } } })
  vi.mocked(useCurrentOrganization).mockReturnValue({
    organization: { id: 'org-1', name: 'Mi organización' },
    basePath: '/wl/organizations/mi-org',
    venues: venues(n),
    venuesQuery: { data: venues(n) },
    hasSerializedInventory: false,
  } as unknown as ReturnType<typeof useCurrentOrganization>)
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <WLOrgSidebar />
      </MemoryRouter>
    </I18nextProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useAuth).mockReturnValue({ user: { firstName: 'A', lastName: 'B', email: 'a@b.c' } } as unknown as ReturnType<typeof useAuth>)
})

describe('contador de sucursales bajo el nombre de la organización', () => {
  it.each([
    ['es', 1, '1 sucursal'],
    ['es', 3, '3 sucursales'],
    ['en', 1, '1 venue'],
    ['en', 3, '3 venues'],
  ] as const)('%s con %i: «%s»', async (lng, n, texto) => {
    await pintar(lng, n)
    expect(screen.getByText(texto)).toBeInTheDocument()
    expect(screen.queryByText(/returned an object/)).not.toBeInTheDocument()
  })
})
