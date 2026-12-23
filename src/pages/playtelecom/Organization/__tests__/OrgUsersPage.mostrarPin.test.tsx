// «Usuarios» de la organización: el PIN ya no viaja en la lista; se ve con «Mostrar», que se lo pide al SERVIDOR (y él lo deja en
// la bitácora). «Mostrar» y «Nuevo PIN» son cosas distintas: ver el PIN no lo vuelve un cambio por guardar (hz:4f44541a:D2).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ mostrar: vi.fn(), guardarPin: vi.fn(), toast: vi.fn(), actividad: vi.fn(), lectura: 1 }))
const equipo = {
  team: [
    {
      id: 's1',
      firstName: 'Ana',
      lastName: 'López',
      email: 'ana@example.com',
      createdAt: '2026-01-01',
      accountActive: true,
      // La primera tienda no tiene PIN; la segunda sí (Codex p1 #3).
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
      venues: [
        { staffVenueId: 'sv-s2-a', id: 'v2', name: 'Sucursal Sur', role: 'WAITER', active: true, pin: '••••' },
        { staffVenueId: 'sv-s2-b', id: 'v3', name: 'Sucursal Este', role: 'WAITER', active: true, pin: '••••' },
        { staffVenueId: 'sv-s2-c', id: 'v4', name: 'Sucursal Vieja', role: 'WAITER', active: false, pin: '••••' },
      ],
    },
    {
      id: 's3',
      firstName: 'Sofía',
      lastName: 'Soporte',
      email: 'sofia@example.com',
      createdAt: '2026-01-01',
      accountActive: true,
      venues: [{ staffVenueId: 'sv-s3', id: 'v1', name: 'Sucursal Centro', role: 'SUPERADMIN', active: true, pin: '••••' }],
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
  useOrgTeam: () => ({ data: equipo, isLoading: false, dataUpdatedAt: m.lectura }),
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const pagina = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const { rerender, unmount } = render(pagina())
  return { unmount, otraLectura: () => rerender(pagina()), client }
}
const ojo = () => screen.findByRole('button', { name: 'Mostrar PIN de Sucursal Centro' })
async function abrirFicha(nombre = 'Ana López') {
  await userEvent.click(await screen.findByText(nombre))
  return (await screen.findByLabelText('Nuevo PIN')) as HTMLInputElement
}

describe('Organización › Usuarios: «Mostrar» el PIN (hz:4f44541a:D2)', () => {
  beforeEach(() => {
    m.mostrar.mockReset()
    m.guardarPin.mockReset()
    m.toast.mockReset()
    m.actividad.mockReset()
    m.actividad.mockResolvedValue([])
    m.mostrar.mockResolvedValue('4821')
    m.lectura = 1
    m.guardarPin.mockResolvedValue({})
  })

  it('la lista sólo dice quién tiene PIN: no hay ojo ahí, como en Square; «Mostrar» vive en la ficha', async () => {
    pintar()
    await screen.findByText('Ana López')

    expect(screen.getAllByText('••••')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /Mostrar PIN/ })).not.toBeInTheDocument()
  })

  it('en la ficha, «Mostrar» pide el de la tienda donde tiene PIN y lo enseña; otra vez lo tapa', async () => {
    pintar()
    await abrirFicha()

    await userEvent.click(await ojo())

    expect(m.mostrar).toHaveBeenCalledWith('org-1', 's1', 'v1')
    expect(await screen.findByText('4821')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar PIN de Sucursal Centro' }))
    expect(screen.queryByText('4821')).not.toBeInTheDocument()
  })

  it('cada tienda activa tiene su renglón: el PIN puede ser distinto en cada una, y donde falta lo dice', async () => {
    m.mostrar.mockImplementation((_org: string, _quien: string, tienda: string) => Promise.resolve(tienda === 'v2' ? '1111' : '2222'))
    pintar()
    await abrirFicha('Beto Ruiz')

    await userEvent.click(await screen.findByRole('button', { name: 'Mostrar PIN de Sucursal Este' }))

    expect(await screen.findByText('2222')).toBeInTheDocument()
    expect(screen.queryByText('1111')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mostrar PIN de Sucursal Sur' })).toBeEnabled()
    // En la que ya no trabaja ese PIN no sirve: enseñarlo confundiría.
    expect(screen.queryByRole('button', { name: 'Mostrar PIN de Sucursal Vieja' })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await abrirFicha('Ana López')
    expect(screen.getByText('Sin PIN')).toBeInTheDocument()
  })

  it('a alguien de soporte de Avoqado la dueña no le ve «Mostrar»: el SERVIDOR se lo negaría', async () => {
    pintar()
    await abrirFicha('Sofía Soporte')

    expect(screen.getByText(/PIN actual/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Mostrar PIN/ })).not.toBeInTheDocument()
  })

  it('dos clics juntos piden el PIN una sola vez', async () => {
    let soltar: (v: string) => void = () => {}
    m.mostrar.mockImplementation(() => new Promise<string>(r => (soltar = r)))
    pintar()
    await abrirFicha()
    const boton = await ojo()

    act(() => {
      fireEvent.click(boton)
      fireEvent.click(boton)
    })
    await act(async () => soltar('4821'))

    expect(m.mostrar).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('4821')).toBeInTheDocument()
  })

  it('si el SERVIDOR no lo entrega, no enseña ningún número y lo dice', async () => {
    m.mostrar.mockRejectedValue(Object.assign(new Error('500'), { response: { status: 500 } }))
    pintar()
    await abrirFicha()

    await userEvent.click(await ojo())

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se pudo mostrar el PIN. Intenta de nuevo.' })),
    )
    expect(screen.queryByText('4821')).not.toBeInTheDocument()
    expect(await ojo()).toBeEnabled()
  })

  it('si ya no tiene PIN, dice de quién y en qué tienda, y vuelve a leer la lista', async () => {
    m.mostrar.mockResolvedValue(null)
    const { client } = pintar()
    const releer = vi.spyOn(client, 'invalidateQueries')
    await abrirFicha()

    await userEvent.click(await ojo())

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ana López ya no tiene PIN en Sucursal Centro.' })),
    )
    expect(releer).toHaveBeenCalledWith({ queryKey: ['org-config', 'org-1', 'team'] })
  })

  it('ver el PIN no lo vuelve un cambio: «Nuevo PIN» sigue vacío y no hay nada que guardar', async () => {
    pintar()
    const nuevo = await abrirFicha()
    expect(nuevo.value).toBe('')

    await userEvent.click(await ojo())

    expect(await screen.findByText('4821')).toBeInTheDocument()
    expect(nuevo.value).toBe('')
    expect(screen.getByRole('button', { name: /Guardar Cambios/ })).toBeDisabled()
    expect(m.guardarPin).not.toHaveBeenCalled()
  })

  it('se tapa solo al rato: no se queda pintado en una pantalla abierta', async () => {
    pintar()
    await abrirFicha()
    const boton = await ojo()
    vi.useFakeTimers()
    try {
      await act(async () => void fireEvent.click(boton))
      expect(screen.getByText('4821')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(29_999))
      expect(screen.getByText('4821')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(1))
      expect(screen.queryByText('4821')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
    expect(await ojo()).toBeEnabled()
  })

  it('cuando la lista se vuelve a leer, el número se tapa: alguien más pudo cambiarlo (Codex r2 #1)', async () => {
    const { otraLectura } = pintar()
    await abrirFicha()
    await userEvent.click(await ojo())
    await screen.findByText('4821')

    m.lectura = 2
    otraLectura()

    await waitFor(() => expect(screen.queryByText('4821')).not.toBeInTheDocument())
  })

  it('si la lista se vuelve a leer mientras «Mostrar» espera, la respuesta sí se enseña', async () => {
    let soltar: (v: string) => void = () => {}
    m.mostrar.mockImplementation(() => new Promise<string>(r => (soltar = r)))
    const { otraLectura } = pintar()
    await abrirFicha()
    await userEvent.click(await ojo())
    m.lectura = 2
    otraLectura()

    await act(async () => soltar('4821'))

    expect(await screen.findByText('4821')).toBeInTheDocument()
  })

  it('si se guarda un PIN nuevo mientras «Mostrar» espera, el anterior no se enseña', async () => {
    let soltar: (v: string) => void = () => {}
    m.mostrar.mockImplementation(() => new Promise<string>(r => (soltar = r)))
    pintar()
    const nuevo = await abrirFicha()
    await userEvent.type(nuevo, '1234')
    await userEvent.click(await ojo())
    await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))
    await waitFor(() => expect(m.guardarPin).toHaveBeenCalledWith('org-1', 's1', '1234'))

    await act(async () => soltar('4821'))

    expect(screen.queryByText('4821')).not.toBeInTheDocument()
  })

  it('mientras se guarda un PIN nuevo «Mostrar» está apagado: leería el anterior (Codex r3 #2)', async () => {
    let soltar: (v: object) => void = () => {}
    m.guardarPin.mockImplementation(() => new Promise<object>(r => (soltar = r)))
    pintar()
    await userEvent.type(await abrirFicha(), '1234')
    await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))
    await waitFor(() => expect(m.guardarPin).toHaveBeenCalled())

    expect(await ojo()).toBeDisabled()
    await act(async () => soltar({}))

    await waitFor(async () => expect(await ojo()).toBeEnabled())
  })

  it('el guardado colgado de Ana no apaga «Mostrar» en la ficha de Beto (Codex r4 #1)', async () => {
    m.guardarPin.mockImplementation(() => new Promise(() => {}))
    pintar()
    await userEvent.type(await abrirFicha(), '1234')
    await userEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }))
    await waitFor(() => expect(m.guardarPin).toHaveBeenCalled())
    await userEvent.keyboard('{Escape}')

    await abrirFicha('Beto Ruiz')

    expect(screen.getByRole('button', { name: 'Mostrar PIN de Sucursal Sur' })).toBeEnabled()
  })

  it('al guardar un PIN nuevo, el número que se había mostrado se vuelve a tapar (Codex r1 #1)', async () => {
    pintar()
    const nuevo = await abrirFicha()
    await userEvent.click(await ojo())
    await screen.findByText('4821')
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
    const nuevo = await abrirFicha()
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

    await userEvent.click(await ojo())

    await waitFor(() => expect(m.actividad).toHaveBeenCalledTimes(2))
  })

  it('si la respuesta llega cuando ya se cerró la pantalla, no avisa nada (Codex r1 #5)', async () => {
    let soltar: (v: string | null) => void = () => {}
    m.mostrar.mockImplementation(() => new Promise<string | null>(r => (soltar = r)))
    const { unmount } = pintar()
    await abrirFicha()
    await userEvent.click(await ojo())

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

    await userEvent.click(await ojo())

    await waitFor(() => expect(m.actividad).toHaveBeenCalledTimes(2))
  })
})
