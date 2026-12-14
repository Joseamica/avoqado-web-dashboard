// La ficha de «Usuarios» de Organización pinta junto al correo la fecha de alta de la persona (hz:f65dda20:D6). Pintaba
// «Invalid Date» porque el SERVIDOR no la mandaba y la página la leía con `new Date(...).toLocaleDateString` (zona del
// navegador). Ahora va en la zona del negocio, y si no viene (un SERVIDOR viejo) no se pinta nada.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const miembro = (createdAt?: string) => ({
  id: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  ...(createdAt ? { createdAt } : {}),
  accountActive: true,
  venues: [{ staffVenueId: 'sv-s1', id: 'v1', venueName: 'Sucursal Centro', role: 'WAITER', active: true, pin: '4821' }],
})
const equipo = vi.hoisted(() => ({ actual: { team: [] as unknown[] } }))

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'org-1', venues: [] }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ staffInfo: { role: 'OWNER' }, user: { role: 'OWNER' }, activeVenue: { timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgTeam: () => ({ data: equipo.actual, isLoading: false }),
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

async function abrirFicha() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Ana López'))
  return screen.findByRole('dialog')
}

describe('Organización › Usuarios: fecha de alta en la ficha', () => {
  it('con la fecha, la pinta en la zona del negocio (03:00 UTC del 10-mar = 9 mar en CDMX)', async () => {
    equipo.actual = { team: [miembro('2025-03-10T03:00:00.000Z')] }
    const ficha = await abrirFicha()
    expect(ficha.textContent).toContain('9 mar 2025')
    expect(ficha.textContent).not.toContain('Invalid Date')
  })

  it('sin la fecha (SERVIDOR viejo), no pinta nada: ni «Invalid Date» ni el calendario', async () => {
    equipo.actual = { team: [miembro()] }
    const ficha = await abrirFicha()
    expect(ficha.textContent).not.toContain('Invalid Date')
    expect(ficha.textContent).not.toContain('N/A')
    expect(ficha.querySelector('.lucide-calendar')).toBeNull()
  })
})
