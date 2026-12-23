import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
const m = vi.hoisted(() => ({ actualizar: vi.fn() }))
vi.mock('@/services/team.service', () => ({ default: { updateTeamMember: (...a: unknown[]) => m.actualizar(...a) } }))
vi.mock('@/services/permissionSet.service', () => ({
  default: { getAll: vi.fn().mockResolvedValue({ data: [] }), assignToStaff: vi.fn() },
}))

import EditTeamMemberForm from '../EditTeamMemberForm'

const miembro: any = {
  id: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  role: 'WAITER',
  active: true,
  permissionSetId: null,
  startDate: '2026-01-01',
  endDate: null,
  pin: null,
  totalSales: 0,
  totalTips: 0,
  totalOrders: 0,
  averageRating: 0,
}
function montar() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EditTeamMemberForm venueId="v1" teamMember={miembro} onSuccess={() => undefined} />
    </QueryClientProvider>,
  )
  return document.querySelector('#pin') as HTMLInputElement
}
const guardar = () => screen.getByRole('button', { name: /edit.saveChanges/ })

describe('Editar miembro: campo PIN', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.actualizar.mockResolvedValue({ data: { role: 'WAITER', active: true } })
  })

  it('teclear ab12 deja 12', async () => {
    const campo = montar()
    await userEvent.type(campo, 'ab12')
    expect(campo.value).toBe('12')
    expect(screen.queryByText('edit.validation.pinOnlyDigits')).not.toBeInTheDocument()
  })

  it('pegar «12-34» manda pin 1234 (el valor del formulario también queda en dígitos)', async () => {
    const campo = montar()
    await userEvent.click(campo)
    await userEvent.paste('12-34')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.actualizar).toHaveBeenCalledTimes(1))
    expect(m.actualizar.mock.calls[0][2]).toStrictEqual({ pin: '1234' })
  })

  it('pegar «1234-567890» manda los 10 dígitos (el guion no cuenta para el tope)', async () => {
    const campo = montar()
    await userEvent.click(campo)
    await userEvent.paste('1234-567890')
    expect(campo.value).toBe('1234567890')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.actualizar).toHaveBeenCalledTimes(1))
    expect(m.actualizar.mock.calls[0][2]).toStrictEqual({ pin: '1234567890' })
  })

  it('un PIN de 8 se rechaza y no se manda', async () => {
    const campo = montar()
    await userEvent.type(campo, '12345678')
    await userEvent.click(guardar())
    expect(await screen.findByText('edit.validation.pinOcho')).toBeInTheDocument()
    expect(m.actualizar).not.toHaveBeenCalled()
  })
})

describe('Editar miembro: «Estado del miembro» (hz:4f44541a:D3, Codex r3 #5)', () => {
  const montarCon = (extra: Record<string, unknown>) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <EditTeamMemberForm venueId="v1" teamMember={{ ...miembro, ...extra }} onSuccess={() => undefined} />
      </QueryClientProvider>,
    )

  it('🔴 la dueña de la organización con puesto de GERENTE aquí: el interruptor sale apagado y dice por qué', () => {
    montarCon({ role: 'MANAGER', effectiveRole: 'OWNER' })
    expect(screen.getByRole('switch')).toBeDisabled()
    expect(screen.getByText('edit.cannotDeactivateOwner')).toBeInTheDocument()
  })

  // Codex r4 #2: una dueña con su ficha de DUEÑA que además es superadmin en otra sucursal sigue sin poderse apagar aquí.
  it('🔴 dueña local que además es superadmin en otra sucursal: el interruptor sigue apagado', () => {
    montarCon({ role: 'OWNER', effectiveRole: 'SUPERADMIN' })
    expect(screen.getByRole('switch')).toBeDisabled()
  })

  it('una GERENTE común sí se puede apagar', () => {
    montarCon({ role: 'MANAGER', effectiveRole: 'MANAGER' })
    expect(screen.getByRole('switch')).not.toBeDisabled()
  })
})
