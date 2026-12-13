// «Desactivar» y «Activar» de la ficha de «Usuarios» de Organización (hz:4f44541a:D8): un doble clic mandaba dos PATCH y la
// bitácora quedaba con dos renglones. `isPending` de TanStack llega en el siguiente tick, así que el segundo clic del mismo
// instante pasaba; ahora un candado síncrono lo frena, el botón se apaga mientras guarda y el candado se queda medio segundo
// tras la respuesta (el segundo clic de un doble clic ya no cae en «Activar»).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ cambiarEstado: vi.fn(), equipo: { team: [] as unknown[] } }))
const ana = (activa: boolean) => ({
  id: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  createdAt: '2026-01-01',
  accountActive: true,
  venues: [{ staffVenueId: 'sv-s1', id: 'v1', venueName: 'Sucursal Centro', role: 'WAITER', active: activa, pin: '4821' }],
})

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
  useOrgTeam: () => ({ data: m.equipo, isLoading: false }),
  useOrgZones: () => ({ data: [] }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgTeamMemberActivity: async () => [],
  resetOrgTeamMemberPassword: vi.fn(),
  syncOrgTeamMemberVenues: vi.fn(),
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  updateOrgTeamMemberPin: vi.fn(),
  updateOrgTeamMemberRole: vi.fn(),
  updateOrgTeamMemberStatus: (...a: unknown[]) => m.cambiarEstado(...a),
}))
vi.mock('../components/OrgInviteForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})
vi.mock('../../Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

// TanStack llama a la petición unos microtiempos después del clic: se cuenta cuando ya salió.
const unRato = () => new Promise(r => setTimeout(r, 20))

async function abrirFicha() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Ana López'))
}

beforeEach(() => {
  m.cambiarEstado.mockReset()
})

describe.each([
  { boton: 'Desactivar', activa: true, manda: false },
  { boton: 'Activar', activa: false, manda: true },
])('Organización › Usuarios › doble clic en «$boton»', ({ boton, activa, manda }) => {
  it('manda UNA petición y el botón se queda apagado mientras guarda', async () => {
    m.equipo = { team: [ana(activa)] }
    m.cambiarEstado.mockReturnValue(new Promise(() => {})) // sigue en vuelo
    await abrirFicha()

    const elBoton = screen.getByRole('button', { name: boton })
    fireEvent.click(elBoton)
    fireEvent.click(elBoton) // el mismo instante: React aún no repinta
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)
    expect(m.cambiarEstado).toHaveBeenCalledWith('org-1', 's1', manda)
    await waitFor(() => expect(screen.getByRole('button', { name: boton })).toBeDisabled())
  })

  // Si la primera respuesta llega antes del segundo clic de un doble clic, el botón ya cambió («Desactivar» → «Activar») en su
  // lugar y el segundo clic lo deshacía (Codex r1 #4, medido en el navegador). El candado se queda medio segundo tras la respuesta.
  it('el segundo clic que llega justo después de la respuesta no cuenta; uno medio segundo después, sí', async () => {
    m.equipo = { team: [ana(activa)] }
    m.cambiarEstado.mockResolvedValue({})
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: boton }))
    await unRato() // ya volvió
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await unRato()
    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)

    await new Promise(r => setTimeout(r, 550))
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await unRato()
    expect(m.cambiarEstado).toHaveBeenCalledTimes(2)
  })

  // El navegador cuenta como «segundo» un clic que llega justo después de otro fuera del botón: ése sí cuenta (Codex r2 #1).
  it('un primer clic que el navegador marca como segundo (detail 2) sí cuenta', async () => {
    m.equipo = { team: [ana(activa)] }
    m.cambiarEstado.mockReturnValue(new Promise(() => {}))
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: boton }), { detail: 2 })
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)
  })

  it('si falla, se vuelve a poder (el candado se suelta)', async () => {
    m.equipo = { team: [ana(activa)] }
    m.cambiarEstado.mockRejectedValueOnce({ response: { status: 500, data: { message: 'falló' } } })
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: boton }))
    await waitFor(() => expect(screen.getByRole('button', { name: boton })).toBeEnabled())
    await new Promise(r => setTimeout(r, 550)) // el candado se queda medio segundo tras la respuesta
    m.cambiarEstado.mockReturnValue(new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: boton }))
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(2)
  })
})
