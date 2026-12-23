// «Usuarios» de Organización › «Tiendas asignadas» (hz:fcd47470:D3): tocar la CASILLA de una sucursal no la marcaba, porque el clic
// subía al renglón y la cambiaba otra vez (marca y desmarca). Tocar el nombre sí funcionaba. Con la ficha y TanStack de verdad.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ getOrgTeam: vi.fn(), getOrgTeamMemberActivity: vi.fn() }))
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
  meta: { total: 1 },
}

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
vi.mock('@/services/organizationConfig.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/organizationConfig.service')>()),
  getOrgTeam: m.getOrgTeam,
  getOrgZones: async () => [
    {
      venues: [
        { id: 'v1', name: 'Sucursal Centro' },
        { id: 'v2', name: 'Sucursal Norte' },
      ],
    },
  ],
  getOrgTeamMemberActivity: m.getOrgTeamMemberActivity,
}))
vi.mock('../components/OrgInviteForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  m.getOrgTeam.mockReset().mockResolvedValue(equipo)
  m.getOrgTeamMemberActivity.mockReset().mockResolvedValue([])
})

async function abrirFicha() {
  montar()
  await userEvent.click(await screen.findByText('Ana López'))
  await screen.findByRole('button', { name: /Guardar Cambios/ })
}
// El nombre también sale en los filtros: se toma el renglón de «Tiendas asignadas», el que trae su casilla.
const renglon = (nombre: string) => screen.getAllByText(nombre).find(el => el.previousElementSibling?.getAttribute('role') === 'checkbox')!
const casilla = (nombre: string) => renglon(nombre).previousElementSibling as HTMLElement
const guardar = () => screen.getByRole('button', { name: /Guardar Cambios/ })

describe('Organización › Usuarios › Tiendas asignadas', () => {
  it('tocar la casilla de una sucursal la marca (y «Guardar» se prende)', async () => {
    await abrirFicha()
    expect(casilla('Sucursal Norte')).toHaveAttribute('aria-checked', 'false')
    expect(guardar()).toBeDisabled()

    await userEvent.click(casilla('Sucursal Norte'))

    expect(casilla('Sucursal Norte')).toHaveAttribute('aria-checked', 'true')
    expect(guardar()).toBeEnabled()
  })

  it('tocar la casilla de una sucursal ya marcada la desmarca', async () => {
    await abrirFicha()
    expect(casilla('Sucursal Centro')).toHaveAttribute('aria-checked', 'true')

    await userEvent.click(casilla('Sucursal Centro'))

    expect(casilla('Sucursal Centro')).toHaveAttribute('aria-checked', 'false')
  })

  it('tocar el nombre sigue marcando la sucursal', async () => {
    await abrirFicha()
    await userEvent.click(renglon('Sucursal Norte'))
    expect(casilla('Sucursal Norte')).toHaveAttribute('aria-checked', 'true')
  })
})
