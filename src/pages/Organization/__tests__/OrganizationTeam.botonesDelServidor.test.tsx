// «Equipo» de la organización (hz:720bed89:D4): el selector de puesto, sus opciones y «Desactivar/Activar» los dice el SERVIDOR
// por sucursal, con las reglas del guardado. Antes la pantalla los adivinaba con el puesto de quien mira en la sucursal activa y
// enseñaba botones que el guardado rechazaba (o escondía los que aceptaba). Sin esos campos (SERVIDOR anterior), la regla de siempre.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrganizationTeam from '../OrganizationTeam'

const m = vi.hoisted(() => ({
  rolDeQuienMira: 'OWNER',
  sucursal: {} as Record<string, unknown>,
}))

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    allVenues: [{ id: 'v1', name: 'Sucursal Centro', organizationId: 'org-1', role: m.rolDeQuienMira }],
    activeVenue: { id: 'v1' },
    staffInfo: { role: m.rolDeQuienMira },
    user: { role: m.rolDeQuienMira, organizationMemberships: [] },
  }),
}))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))
vi.mock('@/services/organization.service', () => ({
  getOrganizationTeam: async () => [
    {
      id: 's1',
      firstName: 'Ana',
      lastName: 'López',
      email: 'ana@example.com',
      phone: null,
      employeeCode: null,
      createdAt: '2026-01-01',
      venues: [
        {
          venueId: 'v1',
          venueName: 'Sucursal Centro',
          venueSlug: 'centro',
          role: 'WAITER',
          staffVenueId: 'sv-s1',
          active: true,
          ...m.sucursal,
        },
      ],
    },
  ],
}))
vi.mock('@/services/storesAnalysis.service', () => ({ getTeam: vi.fn(), adminResetPassword: vi.fn(), getStaffActivityLog: vi.fn() }))
vi.mock('@/services/organizationConfig.service', () => ({
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  resetOrgTeamMemberPassword: vi.fn(),
  getOrgTeamMemberActivity: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/services/team.service', () => ({ teamService: { updateTeamMember: vi.fn() } }))
vi.mock('@/pages/Team/components/InviteTeamMemberDialog', () => ({ default: () => null }))
vi.mock('@/pages/playtelecom/Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

async function abrirFicha() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/organizations/org-1/team']}>
        <Routes>
          <Route path="/organizations/:orgId/team" element={<OrganizationTeam />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Ana López'))
  await screen.findByText('Sucursal Centro', { selector: 'p' })
}

/** Las opciones del selector de puesto (el sustituto nativo agrega «—» de vacío). */
const opcionesDelPuesto = () =>
  Array.from((screen.getByRole('combobox') as HTMLSelectElement).options)
    .map(o => o.value)
    .filter(Boolean)

const NADA = { puedeCambiarPuesto: false, puedeDesactivar: false, puedeActivar: false, puestosAsignables: [] }

beforeEach(() => {
  m.rolDeQuienMira = 'OWNER'
  m.sucursal = {}
})

describe('Organización › Equipo › los botones los dice el SERVIDOR', () => {
  it('si el SERVIDOR dice que no puede (p. ej. no tiene ficha en esa sucursal), no hay selector ni «Desactivar» aunque sea DUEÑO en la activa', async () => {
    m.sucursal = NADA
    await abrirFicha()
    expect(screen.queryByRole('button', { name: 'Desactivar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('si el SERVIDOR dice que sí (gerente con permiso), enseña el selector con SUS puestos y «Desactivar»', async () => {
    m.rolDeQuienMira = 'MANAGER' // la regla vieja le escondía todo
    m.sucursal = { puedeCambiarPuesto: true, puedeDesactivar: true, puedeActivar: false, puestosAsignables: ['MANAGER', 'WAITER'] }
    await abrirFicha()
    expect(screen.getByRole('button', { name: 'Desactivar' })).toBeInTheDocument()
    expect(opcionesDelPuesto()).toEqual(['MANAGER', 'WAITER'])
  })

  it('propietario de la organización: puede ponerle DUEÑO pero no desactivarlo', async () => {
    m.sucursal = { puedeCambiarPuesto: true, puedeDesactivar: false, puedeActivar: false, puestosAsignables: ['OWNER'] }
    await abrirFicha()
    expect(screen.queryByRole('button', { name: 'Desactivar' })).not.toBeInTheDocument()
    expect(opcionesDelPuesto()).toEqual(['OWNER'])
  })

  it('a alguien inactivo le ofrece «Activar» si el SERVIDOR lo deja', async () => {
    m.sucursal = {
      active: false,
      puedeCambiarPuesto: true,
      puedeDesactivar: false,
      puedeActivar: true,
      puestosAsignables: ['WAITER', 'HOST'],
    }
    await abrirFicha()
    expect(screen.getByRole('button', { name: 'Activar' })).toBeInTheDocument()
  })

  it('con los campos a medias (sin la lista de puestos) usa la regla de siempre y no un selector vacío (Codex d4-r1 #5)', async () => {
    m.sucursal = { puedeCambiarPuesto: true }
    await abrirFicha()
    expect(opcionesDelPuesto().length).toBeGreaterThan(0)
  })

  it('sin los campos (SERVIDOR anterior) conserva la regla de siempre: DUEÑO en la activa ve «Desactivar»', async () => {
    await abrirFicha()
    expect(screen.getByRole('button', { name: 'Desactivar' })).toBeInTheDocument()
  })
})
