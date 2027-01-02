// «Usuarios» de Organización (hz:4ee4657b:D1). Dos fallas al guardar el rol:
// 1. La dueña del negocio cuya primera tienda dice «Gerente» salía como Gerente; elegirle «Gerente» no mandaba nada y seguía siendo dueña.
// 2. Rol y tiendas salían al mismo tiempo: el SERVIDOR rechaza quitarle una tienda a quien todavía es dueña, y la tienda nueva nace con el
//    rol que la persona tiene en ese momento. Ahora va uno después del otro, y si falla, «Guardar» se vuelve a prender.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrgUsersPage from '../OrgUsersPage'

const m = vi.hoisted(() => ({ rol: vi.fn(), tiendas: vi.fn(), pin: vi.fn(), avisos: [] as string[], equipo: { team: [] as unknown[] } }))
const ficha = (id: string, role: string, active = true) => ({
  staffVenueId: `sv-${id}`,
  id,
  venueName: `Tienda ${id}`,
  role,
  active,
  pin: null,
})
const ana = (extra: Record<string, unknown>) => ({
  id: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  createdAt: '2026-01-01',
  accountActive: true,
  orgRole: 'MEMBER',
  venues: [ficha('v1', 'MANAGER')],
  ...extra,
})

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'org-1', venues: [] }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (a: { title: string }) => m.avisos.push(a.title) }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' }, user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, getColor: () => undefined }) }))
vi.mock('@/hooks/useIsOrgWhiteLabel', () => ({ useIsOrgWhiteLabel: () => false }))
vi.mock('@/hooks/useOrganizationConfig', () => ({
  useOrgTeam: () => ({ data: m.equipo, isLoading: false }),
  useOrgZones: () => ({ data: [{ id: 'z', name: 'Zona', venues: ['v1', 'v2'].map(id => ({ id, name: `Tienda ${id}` })) }] }),
}))
vi.mock('@/services/organizationConfig.service', () => ({
  getOrgTeamMemberActivity: async () => [],
  resetOrgTeamMemberPassword: vi.fn(),
  syncOrgTeamMemberVenues: (...a: unknown[]) => m.tiendas(...a),
  updateOrgTeamMemberEmployeeCode: vi.fn(),
  updateOrgTeamMemberPin: (...a: unknown[]) => m.pin(...a),
  updateOrgTeamMemberRole: (...a: unknown[]) => m.rol(...a),
  updateOrgTeamMemberStatus: vi.fn(),
}))
vi.mock('../components/OrgInviteForm', async () => {
  const { forwardRef } = await import('react')
  return { default: forwardRef(() => null) }
})
vi.mock('../../Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

async function abrir(persona: Record<string, unknown>) {
  m.equipo = { team: [ana(persona)] }
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <OrgUsersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await userEvent.click(await screen.findByText('Ana López'))
  return screen.findByRole('dialog')
}
const elegir = (rol: string) => userEvent.click(screen.getByRole('button', { name: rol }))
// La primera es la de «Tiendas Asignadas»; la otra, el renglón de su PIN.
const tocarTienda = (nombre: string) => userEvent.click(within(screen.getByRole('dialog')).getAllByText(nombre)[0])
const botonGuardar = () => screen.getByRole('button', { name: /Guardar Cambios|Guardando/ })
const guardar = () => userEvent.click(botonGuardar())
function pendiente() {
  let resolver!: (v: unknown) => void
  let rechazar!: (e: unknown) => void
  const promesa = new Promise((a, b) => ((resolver = a), (rechazar = b)))
  return { promesa, resolver, rechazar }
}

beforeEach(() => {
  m.avisos.length = 0
  m.rol.mockReset().mockResolvedValue(undefined)
  m.tiendas.mockReset().mockResolvedValue({ added: 0, removed: 1 })
  m.pin.mockReset().mockResolvedValue({})
})

describe('Organización › Usuarios › el rol de una dueña del negocio', () => {
  it('🔴 sale como Propietario aunque su tienda diga Gerente, y elegirle Gerente sí se manda', async () => {
    const dialogo = await abrir({ orgRole: 'OWNER' })
    expect(within(dialogo).getByText('OWNER')).toBeInTheDocument()
    await elegir('MANAGER')
    await guardar()
    await waitFor(() => expect(m.rol).toHaveBeenCalledWith('org-1', 's1', 'MANAGER'))
  })

  it('su ficha avisa qué pasa al elegirle otro rol; la de un gerente, no', async () => {
    await abrir({ orgRole: 'OWNER' })
    expect(screen.getByText(/entra a todas las tiendas/)).toBeInTheDocument()
  })

  it('regresión: un gerente sigue saliendo como Gerente y elegirle lo mismo no manda nada', async () => {
    const dialogo = await abrir({})
    expect(within(dialogo).queryByText('OWNER')).not.toBeInTheDocument()
    expect(screen.queryByText(/entra a todas las tiendas/)).not.toBeInTheDocument()
    await elegir('MANAGER')
    await guardar()
    expect(m.rol).not.toHaveBeenCalled()
    expect(m.avisos).toEqual(['No hay cambios por guardar'])
  })

  it('la invitada como Propietario que no ha aceptado no cuenta como dueña', async () => {
    await abrir({ orgRole: 'OWNER', accountActive: false, venues: [] })
    expect(within(screen.getByRole('dialog')).queryByText('OWNER')).not.toBeInTheDocument()
  })
})

describe('Organización › Usuarios › rol y tiendas en el mismo «Guardar»', () => {
  const dosTiendas = { orgRole: 'OWNER', venues: [ficha('v1', 'OWNER'), ficha('v2', 'OWNER')] }

  it('🔴 las tiendas esperan a que el rol haya quedado', async () => {
    const rol = pendiente()
    m.rol.mockReturnValue(rol.promesa)
    await abrir(dosTiendas)
    await elegir('MANAGER')
    await tocarTienda('Tienda v2')
    await guardar()
    await waitFor(() => expect(m.rol).toHaveBeenCalledTimes(1))
    expect(m.tiendas).not.toHaveBeenCalled()
    expect(botonGuardar()).toBeDisabled()
    await act(async () => rol.resolver(undefined))
    await waitFor(() => expect(m.tiendas).toHaveBeenCalledWith('org-1', 's1', ['v1']))
  })

  it('🔴 si el rol falla, no se mandan las tiendas, dice por qué y «Guardar» se vuelve a prender', async () => {
    m.rol.mockRejectedValue({ response: { status: 409, data: { message: 'Es el único Propietario del negocio.' } } })
    await abrir(dosTiendas)
    await elegir('MANAGER')
    await tocarTienda('Tienda v2')
    await guardar()
    await waitFor(() => expect(m.avisos).toContain('Es el único Propietario del negocio.'))
    expect(m.tiendas).not.toHaveBeenCalled()
    await waitFor(() => expect(botonGuardar()).toBeEnabled())
  })

  it('🔴 sin ninguna tienda activa van primero las tiendas: la nueva nace sin su rol y el rol se escribe después sobre ella', async () => {
    const tiendas = pendiente()
    m.tiendas.mockReturnValue(tiendas.promesa)
    await abrir({ venues: [ficha('v1', 'WAITER', false)] })
    await elegir('MANAGER')
    await tocarTienda('Tienda v2')
    await guardar()
    await waitFor(() => expect(m.tiendas).toHaveBeenCalledWith('org-1', 's1', ['v2']))
    expect(m.rol).not.toHaveBeenCalled()
    await act(async () => tiendas.resolver({ added: 1, removed: 0 }))
    await waitFor(() => expect(m.rol).toHaveBeenCalledWith('org-1', 's1', 'MANAGER'))
  })

  it('si cerró la ficha y abrió otra, el fallo tardío no le prende «Guardar» a la otra', async () => {
    const rol = pendiente()
    m.rol.mockReturnValue(rol.promesa)
    await abrir(dosTiendas)
    await elegir('MANAGER')
    await guardar()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await act(async () => rol.rechazar(new Error('sin red')))
    await userEvent.click(await screen.findByText('Ana López'))
    await screen.findByRole('dialog')
    expect(botonGuardar()).toBeDisabled()
  })
})

// Auditoría del plan, r1: el rol elegido se comparaba contra UNA sola ficha.
describe('Organización › Usuarios › lo que enseña la ficha es lo que queda', () => {
  it('🔴 devolverle una tienda a un mesero apagado lo deja de Mesero, no en «Sólo lectura»', async () => {
    await abrir({ venues: [ficha('v1', 'WAITER', false)] })
    await tocarTienda('Tienda v1')
    await guardar()
    await waitFor(() => expect(m.rol).toHaveBeenCalledWith('org-1', 's1', 'WAITER'))
    expect(m.tiendas.mock.invocationCallOrder[0]).toBeLessThan(m.rol.mock.invocationCallOrder[0])
  })

  it('🔴 Gerente en una y Mesero en otra: tocar «Gerente» lo deja Gerente en las dos', async () => {
    await abrir({ venues: [ficha('v1', 'MANAGER'), ficha('v2', 'WAITER')] })
    await elegir('MANAGER')
    await guardar()
    await waitFor(() => expect(m.rol).toHaveBeenCalledWith('org-1', 's1', 'MANAGER'))
  })

  it('con roles distintos, cambiar sólo una tienda no los empareja', async () => {
    await abrir({ venues: [ficha('v1', 'MANAGER'), ficha('v2', 'WAITER')] })
    await tocarTienda('Tienda v2')
    await guardar()
    await waitFor(() => expect(m.tiendas).toHaveBeenCalledWith('org-1', 's1', ['v1']))
    expect(m.rol).not.toHaveBeenCalled()
  })

  it('🔴 devolverle su tienda a quien era dueña sólo de esa tienda nunca la hace dueña de todo el negocio', async () => {
    await abrir({ venues: [ficha('v1', 'OWNER', false)] })
    await tocarTienda('Tienda v1')
    await guardar()
    await waitFor(() => expect(m.tiendas).toHaveBeenCalled())
    await act(async () => undefined)
    expect(m.rol).not.toHaveBeenCalled()
  })

  it('🔴 si se pierde la respuesta de las tiendas, no dice que falló y cierra la ficha para no enseñar algo viejo', async () => {
    m.tiendas.mockRejectedValue(new Error('Network Error'))
    await abrir({ venues: [ficha('v1', 'MANAGER'), ficha('v2', 'MANAGER')] })
    await tocarTienda('Tienda v2')
    await guardar()
    await waitFor(() => expect(m.avisos.join()).toMatch(/No se supo si se guardaron las tiendas/))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('la dueña del negocio sin ninguna tienda no ofrece «Activar»: no hay nada que prender', async () => {
    await abrir({ orgRole: 'OWNER', venues: [] })
    expect(screen.queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument()
  })

  it('a quien trae un rol de soporte no se le puede editar aunque sea dueña del negocio', async () => {
    await abrir({ orgRole: 'OWNER', venues: [ficha('v1', 'SUPERADMIN')] })
    expect(screen.queryByRole('button', { name: 'Desactivar' })).not.toBeInTheDocument()
  })
})
