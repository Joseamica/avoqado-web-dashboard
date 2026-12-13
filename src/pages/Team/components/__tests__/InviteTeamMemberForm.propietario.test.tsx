/**
 * hz:f65dda20:D3 · «Propietario» y «Dar acceso a todos los establecimientos» sólo para el dueño de la ORGANIZACIÓN (o superadmin),
 * la misma regla que el SERVIDOR. La dueña de UNA sucursal antes los veía y así creaba dueños de toda la organización.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}
Element.prototype.scrollIntoView = () => {}

const sesion = vi.hoisted(() => ({ actual: {} as Record<string, unknown> }))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => sesion.actual }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => ({ getDisplayName: (role: string) => role, isRoleActive: () => true }),
}))
vi.mock('@/hooks/useWhiteLabelConfig', () => ({ useWhiteLabelConfig: () => ({ isWhiteLabelEnabled: false, enabledFeatures: [] }) }))
vi.mock('@/services/team.service', () => ({ default: { inviteTeamMember: vi.fn() } }))
vi.mock('@/services/storesAnalysis.service', () => ({ getTeam: vi.fn() }))
vi.mock('@/services/superadmin-staff.service', () => ({ resetPassword: vi.fn() }))
vi.mock('../RoleAccessPreview', () => ({ RoleAccessPreview: () => null }))

import InviteTeamMemberForm from '../InviteTeamMemberForm'

const SUCURSALES = [
  { id: 'v1', organizationId: 'org-1' },
  { id: 'v2', organizationId: 'org-1' },
]
const duenaDeSucursal = {
  user: { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-1', role: 'MEMBER' }] },
  staffInfo: { role: 'OWNER' },
  allVenues: SUCURSALES,
  activeVenue: SUCURSALES[0],
}
const duenaDeLaOrg = {
  ...duenaDeSucursal,
  user: { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-1', role: 'OWNER' }] },
}
const duenaDeOtraOrg = {
  ...duenaDeSucursal,
  user: { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-2', role: 'OWNER' }] },
}

function montar() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InviteTeamMemberForm venueId="v1" onSuccess={() => undefined} />
    </QueryClientProvider>,
  )
}
const abrirRoles = () => userEvent.click(document.querySelector('[data-tour="team-invite-role"]') as HTMLElement)
const elegir = async (rol: RegExp) => {
  await abrirRoles()
  await userEvent.click(await screen.findByRole('option', { name: rol }))
}

describe('hz:f65dda20:D3 · invitar como Propietario o a todos los establecimientos', () => {
  beforeEach(() => vi.clearAllMocks())

  it('la dueña de UNA sucursal no ve «Propietario» y se le dice a quién pedírselo', async () => {
    sesion.actual = duenaDeSucursal
    montar()
    expect(screen.getByText('invite.soloDuenoDeLaOrg')).toBeInTheDocument()
    await abrirRoles()
    expect(await screen.findByRole('option', { name: /ADMIN/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /^OWNER/ })).not.toBeInTheDocument()
  })

  it('la dueña de UNA sucursal, eligiendo Administrador, no ve «todos los establecimientos»', async () => {
    sesion.actual = duenaDeSucursal
    montar()
    await elegir(/ADMIN/)
    expect(document.querySelector('#inviteToAllVenues')).toBeNull()
  })

  it('ser dueña de OTRA organización no cuenta', async () => {
    sesion.actual = duenaDeOtraOrg
    montar()
    await abrirRoles()
    expect(screen.queryByRole('option', { name: /^OWNER/ })).not.toBeInTheDocument()
  })

  it('la dueña de la organización ve «Propietario» y «todos los establecimientos», sin aviso', async () => {
    sesion.actual = duenaDeLaOrg
    montar()
    expect(screen.queryByText('invite.soloDuenoDeLaOrg')).not.toBeInTheDocument()
    await elegir(/^OWNER/)
    expect(document.querySelector('#inviteToAllVenues')).not.toBeNull()
  })

  it('un superadmin también', async () => {
    sesion.actual = { ...duenaDeSucursal, user: { role: 'SUPERADMIN', organizationMemberships: [] }, staffInfo: { role: 'SUPERADMIN' } }
    montar()
    await elegir(/^OWNER/)
    expect(document.querySelector('#inviteToAllVenues')).not.toBeNull()
  })

  it('un gerente no ve el aviso de dueña (nunca tuvo esas opciones)', async () => {
    sesion.actual = { ...duenaDeSucursal, user: { role: 'MANAGER', organizationMemberships: [] }, staffInfo: { role: 'MANAGER' } }
    montar()
    expect(screen.queryByText('invite.soloDuenoDeLaOrg')).not.toBeInTheDocument()
  })
})
