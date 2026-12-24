/**
 * Prender a alguien con el plan lleno (hz:4f44541a:D15): el SERVIDOR contesta 403 SEAT_CAP_REACHED. La ficha enseña su mensaje
 * y el interruptor regresa a «apagado» (no dice que ya puede entrar).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' } }) }))
const m = vi.hoisted(() => ({ actualizar: vi.fn(), asignar: vi.fn(), toast: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: m.toast }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/services/team.service', () => ({ default: { updateTeamMember: (...a: unknown[]) => m.actualizar(...a) } }))
vi.mock('@/hooks/use-permission-sets', () => ({
  usePermissionSets: () => ({ data: { data: [{ id: 'ps-1', name: 'Caja', color: null, permissions: [] }] } }),
}))
vi.mock('@/services/permissionSet.service', () => ({
  default: {
    getAll: vi.fn().mockResolvedValue({ data: [{ id: 'ps-1', name: 'Caja', color: null, permissions: [] }] }),
    assignToStaff: (...a: unknown[]) => m.asignar(...a),
  },
}))

import EditTeamMemberForm from '../EditTeamMemberForm'

const apagada: any = {
  id: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  role: 'WAITER',
  active: false,
  permissionSetId: null,
  startDate: '2026-01-01',
  endDate: null,
  pin: null,
  totalSales: 0,
  totalTips: 0,
  totalOrders: 0,
  averageRating: 0,
}
const LLENO = { response: { status: 403, data: { code: 'SEAT_CAP_REACHED', message: 'Llegaste al límite de 2 usuarios del plan Gratis' } } }

function montar(onSuccess = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EditTeamMemberForm venueId="v1" teamMember={apagada} onSuccess={onSuccess} />
    </QueryClientProvider>,
  )
  return onSuccess
}
const guardar = () => userEvent.click(screen.getByRole('button', { name: /edit.saveChanges/ }))

describe('Editar miembro: prender con el plan lleno', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.actualizar.mockRejectedValue(LLENO)
    m.asignar.mockResolvedValue({})
  })

  it('enseña el mensaje del SERVIDOR y el interruptor regresa a apagado', async () => {
    const onSuccess = montar()
    await userEvent.click(screen.getByRole('switch'))
    expect(screen.getByText('edit.memberActive')).toBeInTheDocument()
    await guardar()

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: LLENO.response.data.message })))
    expect(screen.getByRole('switch')).not.toBeChecked()
    expect(screen.getByText('edit.memberInactive')).toBeInTheDocument()
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('con conjunto cambiado y el plan lleno: el conjunto se guarda (es seguro) y la persona sigue apagada', async () => {
    // Orden de siempre: conjunto primero, luego estado. Si el estado rebota, la persona NO entra; su conjunto nuevo la espera.
    // El orden inverso dejaba prendida a alguien con permisos viejos si el conjunto fallaba (Codex r3 de D15).
    montar()
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'ps-1' }).length).toBeGreaterThan(0))
    await userEvent.selectOptions(screen.getAllByRole('combobox')[1], 'ps-1')
    await userEvent.click(screen.getByRole('switch'))
    await guardar()

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: LLENO.response.data.message })))
    expect(m.asignar).toHaveBeenCalledWith('v1', 's1', 'ps-1')
    expect(screen.getByRole('switch')).not.toBeChecked()
  })

  // hz:76b83345:D1: el SERVIDOR nombra el permiso por su clave; la ficha enseña el nombre de la casilla.
  it('un conjunto que quien guarda no puede otorgar: el aviso nombra la casilla, no la clave', async () => {
    m.asignar.mockRejectedValue({
      response: {
        status: 403,
        data: { code: 'TECHO_DE_PERMISOS', message: 'No puedes asignar un conjunto con permisos que tu rol no tiene: staffpay:close' },
      },
    })
    montar()
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'ps-1' }).length).toBeGreaterThan(0))
    await userEvent.selectOptions(screen.getAllByRole('combobox')[1], 'ps-1')
    await guardar()

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'No puedes asignar un conjunto con permisos que tu rol no tiene: rolePermissions.permissionLabels.staffpay_close',
        }),
      ),
    )
  })

  it('otro error al asignar conserva su texto', async () => {
    m.asignar.mockRejectedValue({ response: { status: 403, data: { message: 'No puedes cambiar a alguien de rango mayor' } } })
    montar()
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'ps-1' }).length).toBeGreaterThan(0))
    await userEvent.selectOptions(screen.getAllByRole('combobox')[1], 'ps-1')
    await guardar()

    await waitFor(() =>
      expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'No puedes cambiar a alguien de rango mayor' })),
    )
  })

  // Lo que no cambia.
  it('con lugar: guarda estado y conjunto, y cierra', async () => {
    m.actualizar.mockResolvedValue({ data: { role: 'WAITER', active: true } })
    const onSuccess = montar()
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'ps-1' }).length).toBeGreaterThan(0))
    await userEvent.selectOptions(screen.getAllByRole('combobox')[1], 'ps-1')
    await userEvent.click(screen.getByRole('switch'))
    await guardar()

    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.actualizar.mock.calls[0][2]).toStrictEqual({ active: true })
    expect(m.asignar).toHaveBeenCalledWith('v1', 's1', 'ps-1')
  })

  it('otro error (no de tope) también se enseña, y el interruptor se queda como lo dejó', async () => {
    m.actualizar.mockRejectedValue({ response: { status: 400, data: { message: 'PIN no disponible' } } })
    montar()
    await userEvent.click(screen.getByRole('switch'))
    await guardar()

    await waitFor(() => expect(m.toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'PIN no disponible' })))
    expect(screen.getByRole('switch')).toBeChecked()
  })
})
