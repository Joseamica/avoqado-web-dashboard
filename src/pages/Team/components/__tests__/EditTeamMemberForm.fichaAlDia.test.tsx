/**
 * hz:30cef9bc:D5 (Codex r1 #1): al guardar, la ficha del empleado (TeamId, clave ['team-member', venue, id]) queda con lo
 * guardado de inmediato. Si el DUEÑO vuelve a abrir «Editar» antes de que llegue la recarga, el formulario no arranca con
 * el conjunto (o el rol) de antes, que con «Guardar Cambios» le devolvería lo que acababa de quitar.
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
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-permission-sets', () => ({ usePermissionSets: () => ({ data: { data: [{ id: 'ps1', name: 'Caja' }] } }) }))
const m = vi.hoisted(() => ({ actualizar: vi.fn(), asignar: vi.fn() }))
vi.mock('@/services/team.service', () => ({ default: { updateTeamMember: (...a: unknown[]) => m.actualizar(...a) } }))
vi.mock('@/services/permissionSet.service', () => ({
  default: {
    assignToStaff: (...a: unknown[]) => m.asignar(...a),
  },
}))

import EditTeamMemberForm from '../EditTeamMemberForm'

const CLAVE = ['team-member', 'v1', 's1']
const miembro: any = {
  id: 's1',
  firstName: 'Ana',
  lastName: 'López',
  email: 'ana@example.com',
  role: 'WAITER',
  active: true,
  permissionSetId: 'ps1',
  permissionSetName: 'Caja',
  startDate: '2026-01-01',
  endDate: null,
  pin: null,
  totalSales: 0,
  totalTips: 0,
  totalOrders: 0,
  averageRating: 0,
}

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(CLAVE, { ...miembro, venue: { name: 'Sede' } })
  const onSuccess = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <EditTeamMemberForm venueId="v1" teamMember={miembro} onSuccess={onSuccess} />
    </QueryClientProvider>,
  )
  return { qc, onSuccess }
}
const guardar = () => screen.getByRole('button', { name: /edit.saveChanges/ })
/** El selector de conjunto aparece cuando llegan los conjuntos de la sucursal (es el segundo). */
async function selectorDeConjunto() {
  await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(2))
  const conjunto = screen.getAllByRole('combobox')[1] as HTMLSelectElement
  expect(conjunto.value).toBe('ps1')
  return conjunto
}

describe('Editar miembro: la ficha queda con lo guardado (D5)', () => {
  beforeEach(() => {
    m.actualizar.mockReset()
    m.asignar.mockReset()
  })

  it('quitar el conjunto deja la ficha sin conjunto antes de la recarga', async () => {
    m.asignar.mockResolvedValue({ success: true, data: { permissionSetId: null, permissionSetName: null } })
    const { qc, onSuccess } = montar()
    const conjunto = await selectorDeConjunto()
    await userEvent.selectOptions(conjunto, '_none')
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.asignar).toHaveBeenCalledWith('v1', 's1', null)
    expect(qc.getQueryData<any>(CLAVE)).toMatchObject({ permissionSetId: null, permissionSetName: null, venue: { name: 'Sede' } })
  })

  it('cambiar el rol deja la ficha con el rol nuevo antes de la recarga', async () => {
    m.actualizar.mockResolvedValue({ data: { role: 'CASHIER', active: true } })
    const { qc, onSuccess } = montar()
    const [rol] = await screen.findAllByRole('combobox')
    await userEvent.selectOptions(rol, 'CASHIER')
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(qc.getQueryData<any>(CLAVE)).toMatchObject({ role: 'CASHIER', active: true, permissionSetId: 'ps1' })
  })

  it('si el guardado falla, la ficha no cambia', async () => {
    m.asignar.mockRejectedValue({ response: { data: { message: 'no' } } })
    const { qc, onSuccess } = montar()
    const conjunto = await selectorDeConjunto()
    await userEvent.selectOptions(conjunto, '_none')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.asignar).toHaveBeenCalled())
    expect(onSuccess).not.toHaveBeenCalled()
    expect(qc.getQueryData<any>(CLAVE)).toMatchObject({ permissionSetId: 'ps1', permissionSetName: 'Caja' })
  })
})
