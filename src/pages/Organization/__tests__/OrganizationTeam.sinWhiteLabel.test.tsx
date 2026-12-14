// «Equipo» de una organización SIN white-label (hz:279511ec:D1). La ficha de la persona sacaba la asignación (staffVenueId) y
// si está activa sólo del reporte de white-label (`stores-analysis/team`), que sin el módulo contesta 403: el DUEÑO veía el
// puesto como etiqueta y nunca «Desactivar». Ahora los toma del equipo de la organización.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrganizationTeam from '../OrganizationTeam'

type Sucursal = { venueId: string; venueName: string; venueSlug: string; role: string; staffVenueId: string; active: boolean }
const CENTRO = (activa: boolean): Sucursal => ({
  venueId: 'v1',
  venueName: 'Sucursal Centro',
  venueSlug: 'centro',
  role: 'WAITER',
  staffVenueId: 'sv-s1',
  active: activa,
})
const m = vi.hoisted(() => ({
  getTeam: vi.fn(),
  activa: true,
  // Quién mira: DUEÑO de Centro por su ficha de la sucursal (el caso normal).
  auth: {
    allVenues: [{ id: 'v1', name: 'Sucursal Centro', organizationId: 'org-1', role: 'OWNER' }] as Array<Record<string, unknown>>,
    user: { role: 'OWNER', organizationMemberships: [] as Array<{ organizationId: string; role: string }> } as Record<string, unknown>,
  },
  sucursales: null as null | Array<Record<string, unknown>>,
}))

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ allVenues: m.auth.allVenues, activeVenue: { id: 'v1' }, staffInfo: { role: 'OWNER' }, user: m.auth.user }),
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
      venues: m.sucursales ?? [
        { venueId: 'v1', venueName: 'Sucursal Centro', venueSlug: 'centro', role: 'WAITER', staffVenueId: 'sv-s1', active: m.activa },
      ],
    },
  ],
}))
vi.mock('@/services/storesAnalysis.service', () => ({
  getTeam: (...a: unknown[]) => m.getTeam(...a),
  adminResetPassword: vi.fn(),
  getStaffActivityLog: async () => [],
}))
vi.mock('@/services/organizationConfig.service', () => ({ updateOrgTeamMemberEmployeeCode: vi.fn() }))
vi.mock('@/services/team.service', () => ({ teamService: { updateTeamMember: vi.fn() } }))
vi.mock('@/pages/Team/components/InviteTeamMemberDialog', () => ({ default: () => null }))
vi.mock('@/pages/playtelecom/Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

async function abrirFicha() {
  m.getTeam.mockRejectedValue({ response: { status: 403, data: { error: 'MODULE_DISABLED' } } })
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
}

beforeEach(() => {
  m.activa = true
  m.sucursales = null
  m.auth.allVenues = [{ id: 'v1', name: 'Sucursal Centro', organizationId: 'org-1', role: 'OWNER' }]
  m.auth.user = { role: 'OWNER', organizationMemberships: [] }
})

describe('Organización › Equipo sin white-label', () => {
  it('la ficha enseña «Desactivar» con los datos del equipo de la organización', async () => {
    m.activa = true
    await abrirFicha()
    expect(await screen.findByRole('button', { name: 'Desactivar' })).toBeInTheDocument()
  })

  it('una persona desactivada en la sucursal sale con «Activar»', async () => {
    m.activa = false
    await abrirFicha()
    expect(await screen.findByRole('button', { name: 'Activar' })).toBeInTheDocument()
  })

  it('no pide el reporte de white-label (que contesta 403 sin el módulo)', async () => {
    m.activa = true
    m.getTeam.mockClear()
    await abrirFicha()
    await screen.findByRole('button', { name: 'Desactivar' })
    expect(m.getTeam).not.toHaveBeenCalled()
  })

  // Codex r1 #1: el DUEÑO de Centro (sin ficha en Sur) no ve botones en Sur: el guardado ahí le daría 403.
  it('en una sucursal donde quien mira no tiene ficha, sólo la etiqueta', async () => {
    m.sucursales = [
      { ...CENTRO(true) },
      { venueId: 'v2', venueName: 'Sucursal Sur', venueSlug: 'sur', role: 'WAITER', staffVenueId: 'sv-s2', active: true },
    ]
    await abrirFicha()
    await screen.findByRole('button', { name: 'Desactivar' })
    expect(screen.getAllByRole('button', { name: 'Desactivar' })).toHaveLength(1)
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
  })

  // Codex r1 #4: el dueño de la ORGANIZACIÓN cuenta como DUEÑO en todas sus sucursales, aunque su ficha ahí sea menor o no exista.
  it('el dueño de la organización ve los botones en cada sucursal', async () => {
    m.auth.allVenues = [{ id: 'v1', name: 'Sucursal Centro', organizationId: 'org-1', role: 'MANAGER' }]
    m.auth.user = { role: 'MANAGER', organizationMemberships: [{ organizationId: 'org-1', role: 'OWNER' }] }
    m.sucursales = [
      { ...CENTRO(true) },
      { venueId: 'v2', venueName: 'Sucursal Sur', venueSlug: 'sur', role: 'WAITER', staffVenueId: 'sv-s2', active: true },
    ]
    await abrirFicha()
    await screen.findAllByRole('button', { name: 'Desactivar' })
    expect(screen.getAllByRole('button', { name: 'Desactivar' })).toHaveLength(2)
  })

  // Codex r1 #5: a un DUEÑO no se le ofrece «Desactivar» (el SERVIDOR lo rechaza), como en «Equipo» de la sucursal.
  it('a otro DUEÑO no se le ofrece «Desactivar»', async () => {
    m.sucursales = [{ ...CENTRO(true), role: 'OWNER' }]
    await abrirFicha()
    await screen.findByRole('combobox')
    expect(screen.queryByRole('button', { name: 'Desactivar' })).not.toBeInTheDocument()
  })
})
