// «Desactivar» y «Activar» de la ficha de «Usuarios» de Organización (hz:4f44541a:D8). Un doble clic mandaba dos PATCH; y si la
// primera respuesta llegaba antes del segundo clic, el mismo botón ya decía «Activar» y el segundo clic volvía a prender a la
// persona (medido en el navegador). Ahora «Desactivar» pide confirmación, como «Equipo» de la sucursal: un doble clic sólo abre la
// ventana. El candado síncrono frena el clic del mismo instante (`isPending` de TanStack llega en el siguiente tick).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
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

describe('Organización › Usuarios › «Desactivar» pide confirmación', () => {
  it('doble clic en «Desactivar» sólo abre la confirmación: ningún PATCH', async () => {
    m.equipo = { team: [ana(true)] }
    await abrirFicha()

    const boton = screen.getByRole('button', { name: 'Desactivar' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    await unRato()

    expect(m.cambiarEstado).not.toHaveBeenCalled()
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('doble clic en la confirmación manda UNA petición y la ventana sigue, con el botón apagado, mientras guarda', async () => {
    m.equipo = { team: [ana(true)] }
    m.cambiarEstado.mockReturnValue(new Promise(() => {})) // sigue en vuelo
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    const confirmar = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Desactivar' })
    fireEvent.click(confirmar)
    fireEvent.click(confirmar)
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)
    expect(m.cambiarEstado).toHaveBeenCalledWith('org-1', 's1', false)
    await waitFor(() => expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desactivando...' })).toBeDisabled())
  })

  it('al guardar se cierra la confirmación', async () => {
    m.equipo = { team: [ana(true)] }
    m.cambiarEstado.mockResolvedValue({})
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Desactivar' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)
  })

  it('si falla, la confirmación sigue abierta y se puede volver a intentar', async () => {
    m.equipo = { team: [ana(true)] }
    m.cambiarEstado.mockRejectedValueOnce({ response: { status: 500, data: { message: 'falló' } } })
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }))
    await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Desactivar' })).toBeEnabled())
    m.cambiarEstado.mockReturnValue(new Promise(() => {}))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }))
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  // Codex r4 #1: «Cancelar» durante «Desactivando...» cerraba la ventana y la baja seguía; la DUEÑA creía haberla cancelado.
  it('mientras guarda no se puede cancelar: «Cancelar» apagado y la ventana no se cierra con Escape', async () => {
    m.equipo = { team: [ana(true)] }
    m.cambiarEstado.mockReturnValue(new Promise(() => {})) // sigue en vuelo
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }))
    await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeDisabled())
    fireEvent.keyDown(dialogo, { key: 'Escape' })
    await unRato()

    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  it('«Cancelar» no manda nada', async () => {
    m.equipo = { team: [ana(true)] }
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(m.cambiarEstado).not.toHaveBeenCalled()
  })
})

describe('Organización › Usuarios › doble clic en «Activar»', () => {
  it('manda UNA petición y el botón se queda apagado mientras guarda', async () => {
    m.equipo = { team: [ana(false)] }
    m.cambiarEstado.mockReturnValue(new Promise(() => {})) // sigue en vuelo
    await abrirFicha()

    const elBoton = screen.getByRole('button', { name: 'Activar' })
    fireEvent.click(elBoton)
    fireEvent.click(elBoton) // el mismo instante: React aún no repinta
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)
    expect(m.cambiarEstado).toHaveBeenCalledWith('org-1', 's1', true)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activar' })).toBeDisabled())
  })

  it('el segundo clic que cae en «Desactivar» justo tras activar no abre su confirmación; un clic después sí', async () => {
    // Medido en el navegador: con la red rápida la respuesta llega entre los dos clics, el botón ya dice «Desactivar» y el segundo
    // clic abría «¿Desactivar miembro del equipo?» (la dueña podía confirmar lo contrario de lo que quiso).
    m.equipo = { team: [ana(false)] }
    m.cambiarEstado.mockImplementation(async () => {
      m.equipo = { team: [ana(true)] }
      return { success: true }
    })
    // El reloj que lee la pantalla lo mueve la prueba: con el real, una máquina lenta pasaba del rato antes del segundo clic y el
    // CI salía rojo sin que nada estuviera roto (hz:76936011:D5).
    let ahora = Date.now()
    const reloj = vi.spyOn(Date, 'now').mockImplementation(() => ahora)
    onTestFinished(() => reloj.mockRestore())
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Activar' }))
    const desactivar = await screen.findByRole('button', { name: 'Desactivar' })
    ahora += RATO_DEL_DOBLE_CLIC_MS - 1
    fireEvent.click(desactivar) // el segundo clic del doble clic
    await unRato()
    expect(screen.queryByRole('alertdialog')).toBeNull()

    ahora += 1 // se cumple el rato
    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' })) // un clic deliberado, después
    expect(await screen.findByRole('alertdialog')).toBeTruthy()
    expect(m.cambiarEstado).toHaveBeenCalledTimes(1)
  })

  it('si falla, se vuelve a poder (el candado se suelta)', async () => {
    m.equipo = { team: [ana(false)] }
    m.cambiarEstado.mockRejectedValueOnce({ response: { status: 500, data: { message: 'falló' } } })
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Activar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activar' })).toBeEnabled())
    m.cambiarEstado.mockReturnValue(new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Activar' }))
    await unRato()

    expect(m.cambiarEstado).toHaveBeenCalledTimes(2)
  })
})
