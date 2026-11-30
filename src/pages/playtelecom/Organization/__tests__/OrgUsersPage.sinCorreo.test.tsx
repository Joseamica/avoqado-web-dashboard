// La pantalla «Usuarios» de Organización (también la usan organizaciones normales) no enseña el correo interno de relleno de quien
// se agregó sólo con PIN: ni en la lista ni en la ficha. Aquí no se sabe el PIN de cada sucursal, así que dice «Sin correo».
// Sólo cambia lo que se ve: la tabla y la ficha son las de verdad; se finge lo que está fuera (sesión, datos y servicios).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const RELLENO = 'tpv-un-negocio-1764500000000-ab12cd@internal.avoqado.io'
const miembro = (id: string, firstName: string, email: string) => ({
  id,
  firstName,
  lastName: 'López',
  email,
  createdAt: '2026-01-01',
  accountActive: true,
  venues: [{ staffVenueId: `sv-${id}`, id: 'v1', venueName: 'Sucursal Centro', role: 'WAITER', active: true, pin: '4821' }],
})
const equipo = { team: [miembro('s1', 'Ana', RELLENO), miembro('s2', 'Bea', 'bea@example.com')] }

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'org-1', venues: [] }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' }, user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgTeam: () => ({ data: equipo, isLoading: false }),
  useOrgZones: () => ({ data: [] }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgTeamMemberActivity: async () => [],
  resetOrgTeamMemberPassword: vi.fn(),
  syncOrgTeamMemberVenues: vi.fn(),
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  updateOrgTeamMemberPin: vi.fn(),
  updateOrgTeamMemberRole: vi.fn(),
  updateOrgTeamMemberStatus: vi.fn(),
}))
vi.mock('../components/OrgInviteForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})
vi.mock('../../Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

describe('Organización › Usuarios: el correo de relleno no se enseña', () => {
  it('la lista y la ficha dicen «Sin correo»; el correo real queda igual', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <OrgUsersPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('bea@example.com')).toBeInTheDocument()
    expect(screen.getByText('Sin correo')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('@internal.avoqado.io')

    await userEvent.click(screen.getByText('Ana López'))
    const ficha = await screen.findByRole('dialog')
    expect(within(ficha).getByText('Sin correo')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('@internal.avoqado.io')
  })
})
