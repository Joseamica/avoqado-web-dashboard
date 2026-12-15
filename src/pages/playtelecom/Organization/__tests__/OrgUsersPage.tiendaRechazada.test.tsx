// hz:6aeee04e:D1: el SERVIDOR ya niega dar una tienda llena (tope de usuarios del plan). La ficha de «Usuarios» de Organización
// se quedaba con la tienda marcada, decía «2 tiendas» y apagaba «Guardar»: enseñaba algo que no se guardó.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ guardarTiendas: vi.fn(), avisos: [] as string[] }))
const equipo = {
  team: [
    {
      id: 's1',
      firstName: 'Ana',
      lastName: 'López',
      email: 'ana@example.com',
      createdAt: '2026-01-01',
      accountActive: true,
      venues: [{ staffVenueId: 'sv-s1', id: 'v1', venueName: 'Sucursal Centro', role: 'WAITER', active: true, pin: '4821' }],
    },
  ],
}
const zonas = [
  {
    id: 'z1',
    name: 'Zona',
    venues: [
      { id: 'v1', name: 'Sucursal Centro' },
      { id: 'v2', name: 'Sucursal Norte' },
    ],
  },
]

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'org-1', venues: [] }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: { title: string }) => m.avisos.push(a.title) }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' }, user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgTeam: () => ({ data: equipo, isLoading: false }),
  useOrgZones: () => ({ data: zonas }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgTeamMemberActivity: async () => [],
  resetOrgTeamMemberPassword: vi.fn(),
  syncOrgTeamMemberVenues: (...a: unknown[]) => m.guardarTiendas(...a),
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

const TOPE = 'Llegaste al límite de 2 usuarios del plan Gratis (incluye invitaciones pendientes).'

async function darleNorte() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Ana López'))
  await userEvent.click(await screen.findByText('Sucursal Norte'))
  expect(screen.getByText('2 tiendas')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))
}
// La primera es la de «Tiendas Asignadas»; la otra, el renglón de su PIN (hz:4f44541a:D2).
const casillaDe = (nombre: string) => screen.getAllByText(nombre)[0].parentElement!.querySelector('[role=checkbox]')!

describe('Organización › Usuarios: la ficha no enseña una tienda que el servidor no guardó', () => {
  beforeEach(() => {
    m.guardarTiendas.mockReset()
    m.avisos.length = 0
  })

  it('tienda llena: avisa con el texto del servidor y la ficha vuelve a lo guardado', async () => {
    m.guardarTiendas.mockRejectedValue({ response: { status: 403, data: { message: TOPE } } })
    await darleNorte()
    await waitFor(() => expect(m.avisos).toContain(TOPE))
    expect(m.guardarTiendas).toHaveBeenCalledWith('org-1', 's1', ['v1', 'v2'])
    expect(await screen.findByText('1 tienda')).toBeInTheDocument()
    expect(casillaDe('Sucursal Norte')).toHaveAttribute('aria-checked', 'false')
    expect(casillaDe('Sucursal Centro')).toHaveAttribute('aria-checked', 'true')
  })

  it('regresión: si se guarda, la ficha conserva la tienda nueva', async () => {
    m.guardarTiendas.mockResolvedValue({ added: 1, removed: 0 })
    await darleNorte()
    await waitFor(() => expect(m.avisos).toContain('Tiendas actualizadas'))
    expect(screen.getByText('2 tiendas')).toBeInTheDocument()
    expect(casillaDe('Sucursal Norte')).toHaveAttribute('aria-checked', 'true')
  })
})
