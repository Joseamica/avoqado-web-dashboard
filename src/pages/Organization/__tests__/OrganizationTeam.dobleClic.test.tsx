// «Desactivar» y «Activar» por sucursal en «Equipo» de la organización (hz:4f44541a:D10). Mismo defecto que se arregló en «Usuarios»
// (D8): un doble clic mandaba dos PATCH; y si la primera respuesta llegaba antes del segundo clic, el mismo botón ya decía
// «Activar» y el segundo clic volvía a prender a la persona. Ahora «Desactivar» pide confirmación, como «Equipo» de la sucursal
// (un doble clic sólo abre la ventana), y un candado síncrono frena el clic del mismo instante.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { RATO_DEL_DOBLE_CLIC_MS } from '@/lib/llaveDeEnvio'
import OrganizationTeam from '../OrganizationTeam'

const m = vi.hoisted(() => ({ actualizar: vi.fn(), activa: true }))

vi.mock('react-i18next', () => {
  const t = (k: string, o?: Record<string, unknown>) => String(o?.defaultValue ?? k)
  const traduccion = { t, i18n: { language: 'es' } }
  return { useTranslation: () => traduccion }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    allVenues: [{ id: 'v1', name: 'Sucursal Centro', organizationId: 'org-1', role: 'OWNER' }],
    activeVenue: { id: 'v1' },
    staffInfo: { role: 'OWNER' },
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
        { venueId: 'v1', venueName: 'Sucursal Centro', venueSlug: 'centro', role: 'WAITER', staffVenueId: 'sv-s1', active: m.activa },
      ],
    },
  ],
}))
vi.mock('@/services/storesAnalysis.service', () => ({
  getTeam: async () => ({
    team: [{ id: 's1', venues: [{ id: 'v1', staffVenueId: 'sv-s1', role: 'WAITER', active: m.activa }] }],
  }),
  adminResetPassword: vi.fn(),
  getStaffActivityLog: async () => [],
}))
vi.mock('@/services/organizationConfig.service', () => ({ updateOrgTeamMemberEmployeeCode: vi.fn() }))
vi.mock('@/services/team.service', () => ({
  teamService: { updateTeamMember: (...a: unknown[]) => m.actualizar(...a) },
}))
vi.mock('@/pages/Team/components/InviteTeamMemberDialog', () => ({ default: () => null }))
vi.mock('@/pages/playtelecom/Users/components/AuditLogTerminal', () => ({ AuditLogTerminal: () => null }))

// TanStack llama a la petición unos microtiempos después del clic: se cuenta cuando ya salió.
const unRato = () => new Promise(r => setTimeout(r, 20))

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
  await screen.findByRole('button', { name: m.activa ? 'Desactivar' : 'Activar' })
}

beforeEach(() => {
  m.actualizar.mockReset()
  m.activa = true
})

describe('Organización › Equipo › «Desactivar» pide confirmación', () => {
  it('doble clic en «Desactivar» sólo abre la confirmación: ningún PATCH', async () => {
    await abrirFicha()

    const boton = screen.getByRole('button', { name: 'Desactivar' })
    fireEvent.click(boton)
    fireEvent.click(boton)
    await unRato()

    expect(m.actualizar).not.toHaveBeenCalled()
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
  })

  it('doble clic en la confirmación manda UNA petición y la ventana sigue, con el botón apagado, mientras guarda', async () => {
    m.actualizar.mockReturnValue(new Promise(() => {})) // sigue en vuelo
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    const confirmar = within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Desactivar' })
    fireEvent.click(confirmar)
    fireEvent.click(confirmar)
    await unRato()

    expect(m.actualizar).toHaveBeenCalledTimes(1)
    expect(m.actualizar).toHaveBeenCalledWith('v1', 'sv-s1', { active: false })
    await waitFor(() => expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Desactivando...' })).toBeDisabled())
  })

  it('al guardar se cierra la confirmación', async () => {
    m.actualizar.mockResolvedValue({})
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Desactivar' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(m.actualizar).toHaveBeenCalledTimes(1)
  })

  it('si falla, la confirmación sigue abierta y se puede volver a intentar', async () => {
    m.actualizar.mockRejectedValueOnce({ response: { status: 500, data: { message: 'falló' } } })
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    const dialogo = await screen.findByRole('alertdialog')
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }))
    await waitFor(() => expect(within(dialogo).getByRole('button', { name: 'Desactivar' })).toBeEnabled())
    m.actualizar.mockReturnValue(new Promise(() => {}))
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Desactivar' }))
    await unRato()

    expect(m.actualizar).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })

  // Codex r4 #1 de D8: «Cancelar» durante «Desactivando...» cerraba la ventana y la baja seguía.
  it('mientras guarda no se puede cancelar: «Cancelar» apagado y la ventana no se cierra con Escape', async () => {
    m.actualizar.mockReturnValue(new Promise(() => {}))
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
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar' }))
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }))

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(m.actualizar).not.toHaveBeenCalled()
  })
})

describe('Organización › Equipo › doble clic en «Activar»', () => {
  it('manda UNA petición y el botón se queda apagado mientras guarda', async () => {
    m.activa = false
    m.actualizar.mockReturnValue(new Promise(() => {}))
    await abrirFicha()

    const elBoton = screen.getByRole('button', { name: 'Activar' })
    fireEvent.click(elBoton)
    fireEvent.click(elBoton) // el mismo instante: React aún no repinta
    await unRato()

    expect(m.actualizar).toHaveBeenCalledTimes(1)
    expect(m.actualizar).toHaveBeenCalledWith('v1', 'sv-s1', { active: true })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activar' })).toBeDisabled())
  })

  it('el segundo clic que cae en «Desactivar» justo tras activar no abre su confirmación; un clic después sí', async () => {
    // Con la red rápida la respuesta llega entre los dos clics, el botón ya dice «Desactivar» y el segundo clic reabría lo contrario.
    m.activa = false
    m.actualizar.mockImplementation(async () => {
      m.activa = true
      return { success: true }
    })
    // El reloj que lee la pantalla lo mueve la prueba: con el real, una máquina lenta pasaba del rato antes del segundo clic y el
    // CI salía rojo sin que nada estuviera roto (hz:76936011:D6).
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
    expect(m.actualizar).toHaveBeenCalledTimes(1)
  })

  it('si falla, se vuelve a poder (el candado se suelta)', async () => {
    m.activa = false
    m.actualizar.mockRejectedValueOnce({ response: { status: 500, data: { message: 'falló' } } })
    await abrirFicha()

    fireEvent.click(screen.getByRole('button', { name: 'Activar' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activar' })).toBeEnabled())
    m.actualizar.mockReturnValue(new Promise(() => {}))
    fireEvent.click(screen.getByRole('button', { name: 'Activar' }))
    await unRato()

    expect(m.actualizar).toHaveBeenCalledTimes(2)
  })
})
