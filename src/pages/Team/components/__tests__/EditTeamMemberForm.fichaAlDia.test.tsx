/**
 * hz:30cef9bc:D5 — El conjunto de permisos del formulario «Editar» sólo se manda si la persona lo tocó, y mientras no lo toque
 * sigue a lo guardado. Si la ficha se recarga con el formulario abierto (justo después de guardar, o porque otra pestaña lo
 * cambió), el selector enseña lo nuevo y un guardado de otra cosa (el PIN) no devuelve el conjunto de antes (Codex r1 #1, r2 #1).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'es' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
const sesion = vi.hoisted(() => ({ actual: { staffInfo: { role: 'OWNER' } } as Record<string, unknown> }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => sesion.actual }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r }) }))
vi.mock('@/components/ui/select', () => import('@/test/nativeSelectShim'))
vi.mock('@/hooks/use-permission-sets', () => ({
  usePermissionSets: () => ({
    data: {
      data: [
        { id: 'ps1', name: 'Caja' },
        { id: 'ps2', name: 'Masivos' },
      ],
    },
  }),
}))
const m = vi.hoisted(() => ({ actualizar: vi.fn(), asignar: vi.fn() }))
vi.mock('@/services/team.service', () => ({ default: { updateTeamMember: (...a: unknown[]) => m.actualizar(...a) } }))
vi.mock('@/services/permissionSet.service', () => ({ default: { assignToStaff: (...a: unknown[]) => m.asignar(...a) } }))

import EditTeamMemberForm from '../EditTeamMemberForm'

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

function montar(inicial = miembro) {
  const qc = new QueryClient()
  const onSuccess = vi.fn()
  const arbol = (tm: any) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <EditTeamMemberForm venueId="v1" teamMember={tm} onSuccess={onSuccess} />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const r = render(arbol(inicial))
  return { qc, onSuccess, recargar: (tm: any) => r.rerender(arbol(tm)) }
}
const guardar = () => screen.getByRole('button', { name: /edit.saveChanges/ })
const selectorDeConjunto = () => screen.getAllByRole('combobox')[1] as HTMLSelectElement

describe('Editar miembro: el conjunto sólo se manda si se tocó (D5)', () => {
  beforeEach(() => {
    m.actualizar.mockReset().mockResolvedValue({ data: { role: 'WAITER', active: true } })
    m.asignar.mockReset().mockResolvedValue({ success: true, data: { permissionSetId: null, permissionSetName: null } })
  })

  it('enseña el conjunto que tiene y se puede quitar', async () => {
    const { onSuccess } = montar()
    expect(selectorDeConjunto().value).toBe('ps1')
    expect(guardar()).toBeDisabled()
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    expect(guardar()).toBeEnabled()
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.asignar).toHaveBeenCalledWith('v1', 's1', null)
  })

  it('si la ficha se recarga sin que se toque el conjunto, enseña lo nuevo y «Guardar» sigue apagado', async () => {
    const { recargar } = montar()
    recargar({ ...miembro, permissionSetId: null, permissionSetName: null })
    await waitFor(() => expect(selectorDeConjunto().value).toBe('_none'))
    expect(guardar()).toBeDisabled()
  })

  it('guardar otra cosa (el PIN) después de la recarga no devuelve el conjunto de antes', async () => {
    const { recargar, onSuccess } = montar()
    recargar({ ...miembro, permissionSetId: null, permissionSetName: null })
    await userEvent.type(document.querySelector('#pin') as HTMLInputElement, '1234')
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.asignar).not.toHaveBeenCalled()
    expect(m.actualizar.mock.calls[0][2]).toStrictEqual({ pin: '1234' })
  })

  it('si la persona ya eligió otro conjunto, una recarga no se lo cambia', async () => {
    const { recargar } = montar()
    await userEvent.selectOptions(selectorDeConjunto(), 'ps2')
    recargar({ ...miembro, permissionSetId: null, permissionSetName: null })
    await waitFor(() => expect(selectorDeConjunto().value).toBe('ps2'))
    expect(guardar()).toBeEnabled()
  })

  it('un aviso vacío del selector (su valor no está en la lista) no cuenta como elección (r3 #1)', async () => {
    montar()
    await userEvent.selectOptions(selectorDeConjunto(), '')
    expect(selectorDeConjunto().value).toBe('ps1')
    expect(guardar()).toBeDisabled()
  })

  it('si la persona cambia y vuelve a lo guardado, se queda con su elección aunque la ficha cambie y «Guardar» manda eso (r3 #2)', async () => {
    const { recargar, onSuccess } = montar()
    await userEvent.selectOptions(selectorDeConjunto(), 'ps2')
    await userEvent.selectOptions(selectorDeConjunto(), 'ps1')
    recargar({ ...miembro, permissionSetId: null, permissionSetName: null })
    await waitFor(() => expect(selectorDeConjunto().value).toBe('ps1'))
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.asignar).toHaveBeenLastCalledWith('v1', 's1', 'ps1')
  })

  it('tras un guardado parcial, volver a elegir lo que dice la ficha atrasada sí se manda (r7)', async () => {
    m.actualizar.mockRejectedValueOnce({ response: { data: { message: 'no' } } })
    const { onSuccess } = montar() // la ficha sigue diciendo «Caja» (no se recarga en esta prueba)
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    await userEvent.type(document.querySelector('#pin') as HTMLInputElement, '1234')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.actualizar).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(selectorDeConjunto()).toBeEnabled())
    await userEvent.selectOptions(selectorDeConjunto(), 'ps1')
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.asignar).toHaveBeenLastCalledWith('v1', 's1', 'ps1')
  })

  it('si el conjunto se guardó y el PIN falla, la ficha y la lista se recargan igual (r3 #3)', async () => {
    m.actualizar.mockRejectedValue({ response: { data: { message: 'no' } } })
    const { qc, onSuccess } = montar()
    const recarga = vi.spyOn(qc, 'invalidateQueries')
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    await userEvent.type(document.querySelector('#pin') as HTMLInputElement, '1234')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.actualizar).toHaveBeenCalled())
    expect(recarga).toHaveBeenCalledWith({ queryKey: ['team-member', 'v1', 's1'] })
    expect(recarga).toHaveBeenCalledWith({ queryKey: ['team-members', 'v1'] })
    expect(onSuccess).not.toHaveBeenCalled()
  })

  it('tras un guardado parcial, el selector sigue con lo que eligió la persona aunque la ficha cambie; reintentar lo vuelve a mandar (r4, r6)', async () => {
    m.actualizar.mockRejectedValueOnce({ response: { data: { message: 'no' } } })
    const { recargar, onSuccess } = montar()
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    await userEvent.type(document.querySelector('#pin') as HTMLInputElement, '1234')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.actualizar).toHaveBeenCalledTimes(1))
    recargar({ ...miembro, permissionSetId: 'ps2', permissionSetName: 'Masivos' }) // otra pestaña le da otro
    await waitFor(() => expect(selectorDeConjunto().value).toBe('_none')) // lo que ve es lo que se manda
    await userEvent.click(guardar())
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    expect(m.asignar).toHaveBeenLastCalledWith('v1', 's1', null)
  })

  it('tras un guardado parcial, el selector enseña lo que se guardó aunque la ficha no se haya recargado (r5)', async () => {
    m.actualizar.mockRejectedValue({ response: { data: { message: 'no' } } })
    montar()
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    await userEvent.type(document.querySelector('#pin') as HTMLInputElement, '1234')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.actualizar).toHaveBeenCalled())
    expect(selectorDeConjunto().value).toBe('_none') // la ficha sigue diciendo «Caja»: lo guardado gana
  })

  it('mientras dice «Guardando…» el selector no deja elegir otro (r5, r6)', async () => {
    let terminar: (v: unknown) => void = () => {}
    m.asignar.mockReturnValueOnce(new Promise(res => (terminar = res)))
    montar()
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    await userEvent.click(guardar())
    await waitFor(() => expect(selectorDeConjunto()).toBeDisabled())
    terminar({ success: true, data: { permissionSetId: null, permissionSetName: null } })
    await waitFor(() => expect(selectorDeConjunto()).toBeEnabled())
  })

  it('si guardar el conjunto falla, no sigue con el resto ni deja un error sin atender', async () => {
    m.asignar.mockRejectedValue({ response: { data: { message: 'no' } } })
    const { onSuccess } = montar()
    await userEvent.selectOptions(selectorDeConjunto(), '_none')
    await userEvent.type(document.querySelector('#pin') as HTMLInputElement, '1234')
    await userEvent.click(guardar())
    await waitFor(() => expect(m.asignar).toHaveBeenCalled())
    expect(m.actualizar).not.toHaveBeenCalled()
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

it('hz:4ee4657b:D1 — a la dueña con puesto menor aquí no se le ofrece cambiar el rol, y dice dónde se hace', () => {
  montar({ ...miembro, role: 'MANAGER', effectiveRole: 'OWNER' })
  expect(screen.getByText('edit.cannotChangeOwnerRole')).toBeInTheDocument()
  expect(screen.getAllByRole('combobox')[0]).toBeDisabled()
  expect(screen.queryByRole('link')).not.toBeInTheDocument() // quien mira no es dueña del negocio
})

it('hz:4ee4657b:D1 — a la dueña del negocio le da el botón que la lleva a cambiarlo (con una sucursal el menú no llega)', () => {
  const antes = sesion.actual
  sesion.actual = {
    staffInfo: { role: 'OWNER' },
    user: { role: 'OWNER', organizationMemberships: [{ organizationId: 'org-1', role: 'OWNER' }] },
    activeVenue: { id: 'v1', organizationId: 'org-1' },
  }
  montar({ ...miembro, role: 'OWNER' })
  expect(screen.getByRole('link', { name: 'edit.goToBusinessTeam' })).toHaveAttribute('href', '/organizations/org-1/team')
  sesion.actual = antes
})
