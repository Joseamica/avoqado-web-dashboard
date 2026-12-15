// «Usuarios» de la organización: el PIN ya no viaja en la lista; se ve con «Mostrar», que se lo pide al SERVIDOR (y él lo deja en
// la bitácora). «Mostrar» y «Nuevo PIN» son cosas distintas: ver el PIN no lo vuelve un cambio por guardar (hz:4f44541a:D2).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ mostrar: vi.fn(), guardarPin: vi.fn(), toast: vi.fn(), actividad: vi.fn() }))
const equipo = {
  team: [
    {
      id: 's1',
      firstName: 'Ana',
      lastName: 'López',
      email: 'ana@example.com',
      createdAt: '2026-01-01',
      accountActive: true,
      // La primera tienda no tiene PIN; la segunda sí: «Mostrar» usa la segunda (Codex p1 #3).
      venues: [
        { staffVenueId: 'sv-s1-a', id: 'v0', name: 'Sucursal Norte', role: 'WAITER', active: true, pin: null },
        { staffVenueId: 'sv-s1-b', id: 'v1', name: 'Sucursal Centro', role: 'WAITER', active: true, pin: '••••' },
      ],
    },
    {
      id: 's2',
      firstName: 'Beto',
      lastName: 'Ruiz',
      email: 'beto@example.com',
      createdAt: '2026-01-01',
      accountActive: true,
      venues: [{ staffVenueId: 'sv-s2', id: 'v2', name: 'Sucursal Sur', role: 'WAITER', active: true, pin: '••••' }],
    },
  ],
}

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) =>
    String(o?.defaultValue ?? k).replace(/\{\{(\w+)\}\}/g, (_x, n: string) => String(o?.[n] ?? ''))
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'org-1', venues: [] }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' }, user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgTeam: () => ({ data: equipo, isLoading: false }),
  useOrgZones: () => ({ data: [] }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgTeamMemberActivity: (...a: unknown[]) => m.actividad(...a),
  resetOrgTeamMemberPassword: vi.fn(),
  syncOrgTeamMemberVenues: vi.fn(),
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  updateOrgTeamMemberPin: (...a: unknown[]) => m.guardarPin(...a),
  revealOrgTeamMemberPin: (...a: unknown[]) => m.mostrar(...a),
  updateOrgTeamMemberRole: vi.fn(),
  updateOrgTeamMemberStatus: vi.fn(),
}))
vi.mock('../components/OrgInviteForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})
vi.mock('../../Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

function pintar() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const ojoDeLaLista = () => screen.findByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })

describe('Organización › Usuarios: «Mostrar» el PIN (hz:4f44541a:D2)', () => {
  beforeEach(() => {
    m.mostrar.mockReset()
    m.guardarPin.mockReset()
    m.toast.mockReset()
    m.actividad.mockReset()
    m.actividad.mockResolvedValue([])
    m.mostrar.mockResolvedValue('4821')
    m.guardarPin.mockResolvedValue({})
  })

  it('la lista enseña «••••»; «Mostrar» pide el de ESA tienda y lo enseña; otra vez lo tapa', async () => {
    pintar()
    const ojo = await ojoDeLaLista()
    expect(screen.queryByText('4821')).not.toBeInTheDocument()

    await userEvent.click(ojo)

    expect(m.mostrar).toHaveBeenCalledWith('org-1', 's1', 'v1')
    expect(await screen.findByText('4821')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar PIN' }))
    expect(screen.queryByText('4821')).not.toBeInTheDocument()
  })

  it('dos clics juntos piden el PIN una sola vez', async () => {
    let soltar: (v: string) => void = () => {}
    m.mostrar.mockImplementation(() => new Promise<string>(r => (soltar = r)))
    pintar()
    const ojo = await ojoDeLaLista()

    act(() => {
      fireEvent.click(ojo)
      fireEvent.click(ojo)
    })
    await act(async () => soltar('4821'))

    expect(m.mostrar).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('4821')).toBeInTheDocument()
  })

  it('si el SERVIDOR no lo entrega, no enseña ningún número y lo dice', async () => {
    m.mostrar.mockRejectedValue(Object.assign(new Error('500'), { response: { status: 500 } }))
    pintar()

    await userEvent.click(await ojoDeLaLista())

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se pudo mostrar el PIN. Intenta de nuevo.' })),
    )
    expect(screen.queryByText('4821')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })).toBeEnabled()
  })

  it('en la ficha, ver el PIN no lo vuelve un cambio: «Nuevo PIN» sigue vacío y no hay nada que guardar', async () => {
    pintar()
    await userEvent.click(await screen.findByText('Ana López'))
    const nuevo = (await screen.findByLabelText('Nuevo PIN')) as HTMLInputElement
    expect(nuevo.value).toBe('')
    expect(screen.getByText(/PIN actual \(Sucursal Centro\)/)).toBeInTheDocument()

    const ojosDeLaFicha = screen.getAllByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })
    await userEvent.click(ojosDeLaFicha[ojosDeLaFicha.length - 1])

    expect(await within(document.body).findAllByText('4821')).not.toHaveLength(0)
    expect(nuevo.value).toBe('')
    expect(screen.getByRole('button', { name: /Guardar Cambios/ })).toBeDisabled()
    expect(m.guardarPin).not.toHaveBeenCalled()
  })

  async function abrirFichaYMostrar() {
    pintar()
    await userEvent.click(await screen.findByText('Ana López'))
    const ojos = await screen.findAllByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })
    await userEvent.click(ojos[ojos.length - 1])
    await screen.findAllByText('4821')
  }

  it('al guardar un PIN nuevo, el número que se había mostrado se vuelve a tapar (Codex r1 #1)', async () => {
    await abrirFichaYMostrar()
    const nuevo = screen.getByLabelText('Nuevo PIN') as HTMLInputElement
    await userEvent.type(nuevo, '1234')
    await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))

    await waitFor(() => expect(m.guardarPin).toHaveBeenCalledWith('org-1', 's1', '1234'))
    await waitFor(() => expect(screen.queryByText('4821')).not.toBeInTheDocument())
    await waitFor(() => expect(nuevo.value).toBe(''))
  })

  it('lo que se escribe mientras se guarda no se borra al llegar el «PIN actualizado» (Codex r1 #2)', async () => {
    let soltar: (v: object) => void = () => {}
    m.guardarPin.mockImplementation(() => new Promise<object>(r => (soltar = r)))
    pintar()
    await userEvent.click(await screen.findByText('Ana López'))
    const nuevo = (await screen.findByLabelText('Nuevo PIN')) as HTMLInputElement
    await userEvent.type(nuevo, '1234')
    await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))
    await waitFor(() => expect(m.guardarPin).toHaveBeenCalled())
    fireEvent.change(nuevo, { target: { value: '5678' } })

    await act(async () => soltar({}))

    expect(nuevo.value).toBe('5678')
  })

  it('«Mostrar» en la ficha vuelve a leer su «Actividad», que ya trae la vista (Codex r1 #3)', async () => {
    pintar()
    await userEvent.click(await screen.findByText('Ana López'))
    await waitFor(() => expect(m.actividad).toHaveBeenCalledTimes(1))
    const ojos = await screen.findAllByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })

    await userEvent.click(ojos[ojos.length - 1])

    await waitFor(() => expect(m.actividad).toHaveBeenCalledTimes(2))
  })

  it('si la respuesta llega cuando ya se cerró la pantalla, no avisa nada (Codex r1 #5)', async () => {
    let soltar: (v: string | null) => void = () => {}
    m.mostrar.mockImplementation(() => new Promise<string | null>(r => (soltar = r)))
    const { unmount } = pintar()
    await userEvent.click(await ojoDeLaLista())

    unmount()
    await act(async () => soltar(null))

    expect(m.toast).not.toHaveBeenCalled()
  })

  it('un «PIN actualizado» tardío de Ana no vacía el mismo PIN escrito en la ficha de Beto (Codex r2 #2)', async () => {
    let soltar: (v: object) => void = () => {}
    m.guardarPin.mockImplementation(() => new Promise<object>(r => (soltar = r)))
    pintar()
    await userEvent.click(await screen.findByText('Ana López'))
    await userEvent.type(await screen.findByLabelText('Nuevo PIN'), '1234')
    await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))
    await waitFor(() => expect(m.guardarPin).toHaveBeenCalledWith('org-1', 's1', '1234'))
    await userEvent.keyboard('{Escape}')
    await userEvent.click(await screen.findByText('Beto Ruiz'))
    const deBeto = (await screen.findByLabelText('Nuevo PIN')) as HTMLInputElement
    fireEvent.change(deBeto, { target: { value: '1234' } })

    await act(async () => soltar({}))

    expect(deBeto.value).toBe('1234')
  })

  it('«Mostrar» con la primera lectura de «Actividad» todavía en camino la vuelve a pedir (Codex r2 #3)', async () => {
    m.actividad.mockImplementationOnce(() => new Promise(() => {}))
    pintar()
    await userEvent.click(await screen.findByText('Ana López'))
    await waitFor(() => expect(m.actividad).toHaveBeenCalledTimes(1))
    const ojos = await screen.findAllByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })

    await userEvent.click(ojos[ojos.length - 1])

    await waitFor(() => expect(m.actividad).toHaveBeenCalledTimes(2))
  })
})
