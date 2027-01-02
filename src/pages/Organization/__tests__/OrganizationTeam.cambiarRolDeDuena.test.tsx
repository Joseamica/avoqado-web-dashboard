// «Personal» del negocio (hz:4ee4657b:D1): una dueña no tenía cómo quitarle el rol a otra dueña. Por sucursal el SERVIDOR sólo deja ponerle
// Propietario y no deja desactivarla; la ruta de todo el negocio sí lo hace, pero ningún botón la llamaba.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrganizationTeam from '../OrganizationTeam'

const m = vi.hoisted(() => ({
  cambiarRol: vi.fn(),
  leer: vi.fn(),
  avisos: [] as string[],
  persona: {} as Record<string, unknown>,
  membresias: [{ organizationId: 'org-1', role: 'OWNER' }] as unknown[],
}))

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) =>
    String(o?.defaultValue ?? k).replace(/\{\{(\w+)\}\}/g, (_x, n: string) => String(o?.[n] ?? ''))
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: { title: string }) => m.avisos.push(a.title) }) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    allVenues: [{ id: 'v1', name: 'Sucursal Centro', organizationId: 'org-1', role: 'OWNER' }],
    activeVenue: { id: 'v1' },
    staffInfo: { role: 'OWNER' },
    user: { id: 'yo', role: 'OWNER', organizationMemberships: m.membresias },
  }),
}))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (d: string) => d }) }))
vi.mock('@/services/organization.service', () => ({ getOrganizationTeam: () => m.leer() }))
vi.mock('@/services/storesAnalysis.service', () => ({ getTeam: vi.fn(), adminResetPassword: vi.fn(), getStaffActivityLog: vi.fn() }))
vi.mock('@/services/organizationConfig.service', () => ({
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  updateOrgTeamMemberRole: (...a: unknown[]) => m.cambiarRol(...a),
  resetOrgTeamMemberPassword: vi.fn(),
  getOrgTeamMemberActivity: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/services/team.service', () => ({ teamService: { updateTeamMember: vi.fn() } }))
vi.mock('@/pages/Team/components/InviteTeamMemberDialog', () => ({ default: () => null }))
vi.mock('@/pages/playtelecom/Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

// Lo que manda el SERVIDOR para una dueña del negocio: por sucursal no se puede nada útil.
const sucursal = (id: string, nombre: string, extra = {}) => ({
  venueId: id,
  venueName: nombre,
  venueSlug: id,
  role: 'OWNER',
  staffVenueId: `sv-${id}`,
  active: true,
  puedeCambiarPuesto: false,
  puedeDesactivar: false,
  puedeActivar: false,
  puestosAsignables: [],
  ...extra,
})

async function abrirFicha() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter initialEntries={['/organizations/org-1/team']}>
        <Routes>
          <Route path="/organizations/:orgId/team" element={<OrganizationTeam />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Ana López'))
  return screen.findByRole('dialog')
}
const abrirVentana = async () => {
  await abrirFicha()
  await userEvent.click(screen.getByRole('button', { name: 'Cambiar rol' }))
  return screen.findByRole('alertdialog')
}
const confirmar = (ventana: HTMLElement) => within(ventana).getByRole('button', { name: /Cambiar rol|Guardando/ })

beforeEach(() => {
  m.avisos.length = 0
  m.cambiarRol.mockReset().mockResolvedValue(undefined)
  m.persona = { orgRole: 'OWNER', accountActive: true, venues: [sucursal('v1', 'Sucursal Centro'), sucursal('v2', 'Sucursal Norte')] }
  m.membresias = [{ organizationId: 'org-1', role: 'OWNER' }]
  m.leer.mockReset().mockImplementation(async () => [
    {
      id: 's1',
      firstName: 'Ana',
      lastName: 'López',
      email: 'ana@example.com',
      phone: null,
      employeeCode: null,
      createdAt: '2026-01-01',
      ...m.persona,
    },
  ])
})

describe('Organización › Personal › «Cambiar rol» a otra dueña del negocio', () => {
  it('🔴 su ficha dice que es Propietario del negocio y ofrece «Cambiar rol»; al confirmar, la lista se vuelve a leer', async () => {
    const ventana = await abrirVentana()
    expect(within(ventana).getByText(/Sucursal Centro y Sucursal Norte/)).toBeInTheDocument()
    expect(confirmar(ventana)).toBeDisabled() // hasta elegir
    await userEvent.selectOptions(within(ventana).getByRole('combobox'), 'MANAGER')
    m.persona = { orgRole: 'MEMBER', accountActive: true, venues: [sucursal('v1', 'Sucursal Centro', { role: 'MANAGER' })] }
    await userEvent.click(confirmar(ventana))
    await waitFor(() => expect(m.cambiarRol).toHaveBeenCalledWith('org-1', 's1', 'MANAGER'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByText('Propietario del negocio')).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Cambiar rol' })).not.toBeInTheDocument()
  })

  it('la dueña con ficha de gerente también sale como Propietario del negocio en la lista y en su ficha', async () => {
    m.persona = { orgRole: 'OWNER', accountActive: true, venues: [sucursal('v1', 'Sucursal Centro', { role: 'MANAGER' })] }
    await abrirFicha()
    expect(screen.getAllByText('Propietario del negocio').length).toBe(2)
  })

  it('no ofrece Propietario entre los roles', async () => {
    const ventana = await abrirVentana()
    const roles = Array.from((within(ventana).getByRole('combobox') as HTMLSelectElement).options).map(o => o.value)
    expect(roles.filter(Boolean)).toEqual(['ADMIN', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'HOST', 'VIEWER'])
  })

  it('sin ninguna sucursal activa, avisa que dejará de entrar al negocio', async () => {
    m.persona = { orgRole: 'OWNER', accountActive: true, venues: [sucursal('v1', 'Sucursal Centro', { active: false })] }
    const ventana = await abrirVentana()
    expect(within(ventana).getByText(/dejará de entrar al negocio/)).toBeInTheDocument()
  })

  it('🔴 si es la única dueña, dice el motivo del SERVIDOR y la ventana se queda con lo elegido', async () => {
    m.cambiarRol.mockRejectedValue({ response: { status: 409, data: { message: 'Es el único Propietario del negocio.' } } })
    const ventana = await abrirVentana()
    await userEvent.selectOptions(within(ventana).getByRole('combobox'), 'MANAGER')
    await userEvent.click(confirmar(ventana))
    await waitFor(() => expect(m.avisos).toContain('Es el único Propietario del negocio.'))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(within(ventana).getByRole('combobox')).toHaveValue('MANAGER')
    await waitFor(() => expect(confirmar(ventana)).toBeEnabled())
  })

  it('🔴 si se pierde la respuesta no afirma que falló: dice que no se supo y vuelve a leer', async () => {
    m.cambiarRol.mockRejectedValue(new Error('Network Error'))
    const ventana = await abrirVentana()
    const lecturas = m.leer.mock.calls.length
    await userEvent.selectOptions(within(ventana).getByRole('combobox'), 'MANAGER')
    await userEvent.click(confirmar(ventana))
    await waitFor(() => expect(m.avisos.join()).toMatch(/No se supo si se guardó/))
    await waitFor(() => expect(m.leer.mock.calls.length).toBeGreaterThan(lecturas))
  })

  it('doble toque: una sola petición, y mientras guarda no se cierra', async () => {
    let soltar!: (v: unknown) => void
    m.cambiarRol.mockReturnValue(new Promise(r => (soltar = r)))
    const ventana = await abrirVentana()
    await userEvent.selectOptions(within(ventana).getByRole('combobox'), 'MANAGER')
    const boton = confirmar(ventana)
    fireEvent.click(boton)
    fireEvent.click(boton)
    await waitFor(() => expect(within(ventana).getByRole('button', { name: 'Cancelar' })).toBeDisabled())
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(m.cambiarRol).toHaveBeenCalledTimes(1)
    await act(async () => soltar(undefined))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })
})

describe('Organización › Personal › a quién NO se le ofrece', () => {
  const sinBoton = () => expect(screen.queryByRole('button', { name: 'Cambiar rol' })).not.toBeInTheDocument()

  it('en su propia ficha', async () => {
    m.persona = { ...m.persona, id: 'yo' }
    await abrirFicha()
    expect(screen.getAllByText('Propietario del negocio').length).toBe(2)
    sinBoton()
  })

  it('a quien mira sin ser dueña del negocio', async () => {
    m.membresias = []
    await abrirFicha()
    sinBoton()
  })

  it.each([
    ['dueña de una sola sucursal (miembro del negocio)', { orgRole: 'MEMBER' }],
    ['invitada que no ha aceptado', { accountActive: false }],
    ['SERVIDOR anterior, sin los campos', { orgRole: undefined, accountActive: undefined }],
  ])('%s: ni insignia ni botón', async (_n, extra) => {
    m.persona = { ...m.persona, ...extra }
    await abrirFicha()
    expect(screen.queryByText('Propietario del negocio')).not.toBeInTheDocument()
    sinBoton()
  })
})
