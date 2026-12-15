// El PIN de la ficha de «Usuarios» de Organización (también la usan organizaciones normales) admite lo mismo que el SERVIDOR:
// de 4 a 10 números y nunca 8. Antes recortaba a 6 y guardaba un PIN distinto al que se pegó.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ guardarPin: vi.fn() }))
const equipo = {
  team: [
    {
      id: 's1',
      firstName: 'Ana',
      lastName: 'López',
      email: 'ana@example.com',
      createdAt: '2026-01-01',
      accountActive: true,
      // El SERVIDOR ya no manda el número en la lista (hz:4f44541a:D2): sólo «••••».
      venues: [{ staffVenueId: 'sv-s1', id: 'v1', venueName: 'Sucursal Centro', role: 'WAITER', active: true, pin: '••••' }],
    },
  ],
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
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgTeam: () => ({ data: equipo, isLoading: false }),
  useOrgZones: () => ({ data: [] }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgTeamMemberActivity: async () => [],
  resetOrgTeamMemberPassword: vi.fn(),
  syncOrgTeamMemberVenues: vi.fn(),
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  updateOrgTeamMemberPin: (...a: unknown[]) => m.guardarPin(...a),
  revealOrgTeamMemberPin: vi.fn(),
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
  const pin = (await screen.findByLabelText('Nuevo PIN')) as HTMLInputElement
  await userEvent.clear(pin)
  return pin
}
const guardar = () => screen.getByRole('button', { name: /Guardar Cambios/ })

describe('Organización › Usuarios: el PIN de la ficha', () => {
  beforeEach(() => {
    m.guardarPin.mockReset()
    m.guardarPin.mockResolvedValue({})
  })

  it('un PIN de 9 números no se recorta y se guarda completo', async () => {
    const pin = await abrirFicha()
    await userEvent.type(pin, '123456789')
    expect(pin.value).toBe('123456789')
    await userEvent.click(guardar())
    expect(m.guardarPin).toHaveBeenCalledWith('org-1', 's1', '123456789')
  })

  it('uno de 8 dice por qué no sirve y no deja guardar', async () => {
    const pin = await abrirFicha()
    await userEvent.type(pin, '12345678')
    expect(screen.getByText(/Un PIN de 8 números no sirve/)).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
  })

  it('pegar «1234-567890» deja y guarda los 10 dígitos (el guion no cuenta para el tope)', async () => {
    const pin = await abrirFicha()
    await userEvent.click(pin)
    await userEvent.paste('1234-567890')
    expect(pin.value).toBe('1234567890')
    await userEvent.click(guardar())
    expect(m.guardarPin).toHaveBeenCalledWith('org-1', 's1', '1234567890')
  })

  it('pegar «12-34-56-78» deja 12345678 y dice por qué no sirve', async () => {
    const pin = await abrirFicha()
    await userEvent.click(pin)
    await userEvent.paste('12-34-56-78')
    expect(pin.value).toBe('12345678')
    expect(screen.getByText(/Un PIN de 8 números no sirve/)).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
  })

  it('11 dígitos no se recortan: dice el formato y no deja guardar', async () => {
    const pin = await abrirFicha()
    await userEvent.click(pin)
    await userEvent.paste('12345678901')
    expect(pin.value).toBe('12345678901')
    expect(screen.getByText('El PIN debe tener entre 4 y 10 dígitos')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
  })

  it('uno de 3 dice el formato y no deja guardar', async () => {
    const pin = await abrirFicha()
    await userEvent.type(pin, '123')
    expect(screen.getByText('El PIN debe tener entre 4 y 10 dígitos')).toBeInTheDocument()
    expect(guardar()).toBeDisabled()
  })
})
