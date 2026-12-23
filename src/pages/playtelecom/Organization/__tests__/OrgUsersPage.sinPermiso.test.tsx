// «Usuarios» de Organización a quien no es dueña de la organización (hz:f65dda20:D5): el SERVIDOR contesta 403 con un `message`
// que dice por qué y a quién pedírselo. Antes TanStack lo reintentaba 3 veces (la tabla se quedaba cargando) y al final salía el
// genérico «No tienes permiso…». La «Actividad» de una persona decía «Sin actividad registrada» cuando el SERVIDOR contestaba 403
// o 404 (soporte la sacó de la organización). Con el hook, la ficha y TanStack de verdad, y los reintentos por defecto de la app
// (3), sin espera.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ getOrgTeam: vi.fn(), getOrgTeamMemberActivity: vi.fn() }))
const YA_NO_ES_PARTE = 'Esta persona ya no es parte de esta organización.'
const MENSAJE = 'Sólo el dueño de la organización puede administrar el equipo de todas las sucursales. Pídeselo al dueño.'
const sinPermiso = (data: Record<string, unknown>) => ({ response: { status: 403, data } })
const noEncontrada = (data: Record<string, unknown>) => ({ response: { status: 404, data } })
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
  getOrgZones: async () => [],
  getOrgTeamMemberActivity: m.getOrgTeamMemberActivity,
}))
vi.mock('../components/OrgInviteForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})

let client: QueryClient
function montar() {
  // Como la app (`new QueryClient()`: 3 reintentos), sin la espera entre reintentos.
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  m.getOrgTeam.mockReset()
  m.getOrgTeamMemberActivity.mockReset()
})

describe('Organización › Usuarios sin permiso (403)', () => {
  it('no reintenta y dice el motivo que mandó el SERVIDOR', async () => {
    m.getOrgTeam.mockRejectedValue(sinPermiso({ code: 'ORG_OWNER_REQUIRED', message: MENSAJE }))
    montar()

    expect(await screen.findByRole('alert')).toHaveTextContent(MENSAJE)
    expect(screen.queryByText('loadFailure.forbidden')).not.toBeInTheDocument()
    expect(m.getOrgTeam).toHaveBeenCalledTimes(1)
  })

  it('sin `message` del SERVIDOR deja el texto genérico de siempre', async () => {
    m.getOrgTeam.mockRejectedValue(sinPermiso({ error: 'Forbidden' }))
    montar()

    expect(await screen.findByRole('alert')).toHaveTextContent('loadFailure.forbidden')
    expect(m.getOrgTeam).toHaveBeenCalledTimes(1)
  })

  it('un 401 (sesión vencida) no pinta el texto técnico del servidor', async () => {
    m.getOrgTeam.mockRejectedValue({ response: { status: 401, data: { message: 'No authentication token provided' } } })
    montar()

    expect(await screen.findByRole('alert')).toHaveTextContent('loadFailure.forbidden')
    expect(screen.queryByText(/No authentication token/)).not.toBeInTheDocument()
  })

  async function abrirFicha(error: unknown) {
    m.getOrgTeam.mockResolvedValue(equipo)
    m.getOrgTeamMemberActivity.mockRejectedValue(error)
    montar()
    await userEvent.click(await screen.findByText('Ana López'))
    return screen.findByRole('alert')
  }

  it('la actividad de una persona no reintenta un 403 ni dice «Sin actividad registrada»', async () => {
    expect(await abrirFicha(sinPermiso({ code: 'ORG_OWNER_REQUIRED', message: MENSAJE }))).toHaveTextContent(MENSAJE)
    expect(screen.queryByText('Sin actividad registrada')).not.toBeInTheDocument()
    expect(m.getOrgTeamMemberActivity).toHaveBeenCalledTimes(1)
  })

  it('la actividad de una persona que ya no es parte de la organización (404) dice eso, sin reintentar', async () => {
    expect(await abrirFicha(noEncontrada({ message: YA_NO_ES_PARTE }))).toHaveTextContent(YA_NO_ES_PARTE)
    expect(screen.queryByText('Sin actividad registrada')).not.toBeInTheDocument()
    expect(m.getOrgTeamMemberActivity).toHaveBeenCalledTimes(1)
  })

  it('si la actividad falla por otra cosa, el texto genérico con «Reintentar», no «Sin actividad registrada»', async () => {
    expect(await abrirFicha({ response: { status: 500, data: { message: 'Internal error' } } })).toHaveTextContent('loadFailure.empty')
    expect(screen.queryByText('Sin actividad registrada')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'retry' })).toBeInTheDocument()
  })

  it('mientras la actividad carga dice «Cargando...», no «Sin actividad registrada»', async () => {
    m.getOrgTeam.mockResolvedValue(equipo)
    m.getOrgTeamMemberActivity.mockReturnValue(new Promise(() => {}))
    montar()
    await userEvent.click(await screen.findByText('Ana López'))

    expect(await screen.findByText('Cargando...')).toBeInTheDocument()
    expect(screen.queryByText('Sin actividad registrada')).not.toBeInTheDocument()
  })

  it('una persona sin actividad sigue diciendo «Sin actividad registrada»', async () => {
    m.getOrgTeam.mockResolvedValue(equipo)
    m.getOrgTeamMemberActivity.mockResolvedValue([])
    montar()
    await userEvent.click(await screen.findByText('Ana López'))

    expect(await screen.findByText('Sin actividad registrada')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
