// hz:15ec4b14 · tres huecos del panel de comisiones:
// - D10: con «Filtrar por categorías» prendido y ninguna elegida se podía guardar, y la regla pagaba comisión de TODO.
// - D15: «Agregar excepción» dejaba a la persona excluida y sin regreso; quien quería otro % la dejaba en cero. Y el % que se tecleaba
//   se reescribía a media captura («15» quedaba en 1.1).
// - D21: el panel no decía qué meta cuenta, y un nivel con tope «Meta del empleado» salía «$30,000 - $0».
import { useReducer, type ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommissionConfig, CommissionTier } from '@/types/commission'
import CommissionSetupPanel from '../components/setup-panel/CommissionSetupPanel'
import StaffCard from '../components/setup-panel/cards/StaffCard'
import TiersCard from '../components/setup-panel/cards/TiersCard'
import EditConfigDialog from '../components/EditConfigDialog'
import StepAmount from '../components/wizard/StepAmount'
import CommissionTierList from '../components/CommissionTierList'
import CreateTierDialog from '../components/CreateTierDialog'
import StepConfirm from '../components/wizard/StepConfirm'
import CommissionOverrideList from '../components/CommissionOverrideList'
import CreateOverrideDialog from '../components/CreateOverrideDialog'
import type { WizardData } from '../components/wizard/CreateCommissionWizard'
import { initialState, setupReducer } from '../components/setup-panel/useSetupReducer'
import type { CommissionSetupState } from '../components/setup-panel/types'
import es from '@/locales/es/commissions.json'

const m = vi.hoisted(() => ({ crear: vi.fn(), estado: null as unknown, nivel: vi.fn(), excepcion: vi.fn(), final: null as unknown }))
// Los textos reales en español: aquí importa lo que lee el dueño.
vi.mock('react-i18next', async () => {
  const textos = (await import('@/locales/es/commissions.json')).default
  const t = (k: string, o: Record<string, unknown> = {}) => {
    const v = k.split('.').reduce<unknown>((a, p) => (a as Record<string, unknown>)?.[p], textos)
    return typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, x) => String(o[x])) : k
  }
  return { useTranslation: () => ({ t, i18n: { language: 'es' } }) }
})
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-role-config', () => {
  const valor = { activeRoles: [{ role: 'WAITER' }], getDisplayName: (r: string) => r }
  return { useRoleConfig: () => valor, default: () => valor }
})
vi.mock('@/hooks/useCommissions', async importOriginal => ({
  commissionKeys: (await importOriginal<typeof import('@/hooks/useCommissions')>()).commissionKeys,
  useUpdateCommissionConfig: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEffectiveCommissionConfigs: () => ({ data: [] }),
  useDeleteCommissionTier: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateCommissionTier: () => ({ mutateAsync: m.nivel, isPending: false }),
  useUpdateCommissionTier: () => ({ mutateAsync: m.nivel, isPending: false }),
  useDeleteCommissionOverride: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateCommissionOverride: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateCommissionOverride: () => ({ mutateAsync: m.excepcion, isPending: false }),
}))
vi.mock('@/services/commission.service', () => ({
  commissionService: { createConfig: m.crear, deleteConfig: vi.fn() },
}))
vi.mock('@/services/team.service', () => ({
  teamService: { getTeamMembers: vi.fn(async () => ({ data: [{ staffId: 's-ana', firstName: 'Ana', lastName: 'Ruiz', role: 'WAITER' }] })) },
}))
vi.mock('@/services/menu.service', () => ({ getMenuCategories: vi.fn(async () => [{ id: 'cat-1', name: 'Masajes', active: true }]) }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('../components/setup-panel/useSetupReducer', async importOriginal => {
  const real = await importOriginal<typeof import('../components/setup-panel/useSetupReducer')>()
  return { ...real, initialState: () => (m.estado ? structuredClone(m.estado as CommissionSetupState) : real.initialState()) }
})

const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)
const estado = (cambios: Partial<CommissionSetupState> = {}): CommissionSetupState => {
  const s = initialState()
  return { ...s, name: { ...s.name, value: 'Regla' }, ...cambios }
}
/** Una tarjeta con el estado de verdad; `m.final` es lo que quedó capturado. */
function Tarjeta({ que: Que, inicial }: { que: typeof StaffCard; inicial: CommissionSetupState }) {
  const [state, dispatch] = useReducer(setupReducer, inicial)
  m.final = state
  return <Que state={state} dispatch={dispatch} />
}
const final = () => m.final as CommissionSetupState
/** Como en el navegador: tras cada tecla el campo muestra lo tecleado; si se reescribe («1» → «1.0»), la siguiente tecla cae mal.
 *  Con `userEvent` no sirve: intercepta el campo y tapa justo ese defecto. */
const teclear = (campo: HTMLElement, texto: string) => {
  for (let i = 1; i <= texto.length; i++) {
    if (texto[i - 1] === '.') continue // un número a medias («2.») el navegador lo entrega vacío
    fireEvent.change(campo, { target: { value: texto.slice(0, i) } })
    expect((campo as HTMLInputElement).value).toBe(texto.slice(0, i))
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  m.estado = null
  m.crear.mockImplementation(async (_v: string, cuerpo: object) => ({ id: 'c1', ...cuerpo }))
})

const FALTA = 'Elige al menos una categoría'

describe('D10 · «Filtrar por categorías» exige al menos una', () => {
  const conFiltro = (categoryIds: string[]) => estado({ categories: { filterEnabled: true, categoryIds } })

  it('🔴 alta: no deja crear, la tarjeta dice qué falta; al elegir una, sí', async () => {
    m.estado = conFiltro([])
    const { unmount } = render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    expect(screen.getByRole('button', { name: es.setup.createButton })).toBeDisabled()
    expect(screen.getByRole('button', { name: new RegExp(`${es.setup.categories.title}.*${es.setup.status.pending}.*${FALTA}`) })).toBeVisible()
    unmount()
    m.estado = conFiltro(['cat-1'])
    render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    expect(screen.getByRole('button', { name: es.setup.createButton })).toBeEnabled()
  })

  it('🔴 «Editar configuración»: prender el filtro sin elegir no deja guardar y lo dice', async () => {
    const config = {
      id: 'c1', venueId: 'v1', name: 'Regla', priority: 1, recipient: 'SERVER', calcType: 'PERCENTAGE', defaultRate: 0.03,
      filterByCategories: true, categoryIds: [], filterByStaff: false, staffIds: [], effectiveFrom: '2026-09-01T06:00:00.000Z',
      effectiveTo: null, aggregationPeriod: 'MONTHLY', active: true,
    } as unknown as CommissionConfig
    const { rerender } = render(<EditConfigDialog open onOpenChange={() => {}} config={config} />, { wrapper: envolver })
    expect(screen.getByRole('button', { name: es.actions.save })).toBeDisabled()
    expect(screen.getByText(FALTA)).toBeVisible()
    rerender(<EditConfigDialog key="2" open onOpenChange={() => {}} config={{ ...config, categoryIds: ['cat-1'] }} />)
    expect(screen.getByRole('button', { name: es.actions.save })).toBeEnabled()
  })

  it('🔴 asistente de la organización: no pasa al siguiente paso sin elegir', () => {
    const data = { calcType: 'PERCENTAGE', defaultRate: 0.03, goalBonusRate: 0.06, filterByCategories: true, categoryIds: [] as string[], tiers: [], overrides: [], roleRates: {} }
    const paso = (d: object) => <StepAmount data={d as unknown as WizardData} updateData={() => {}} onNext={() => {}} />
    const { rerender } = render(paso(data), { wrapper: envolver })
    const siguiente = () => screen.getByRole('button', { name: new RegExp(es.wizard.buttons.next) })
    expect(siguiente()).toBeDisabled()
    expect(screen.getByText(FALTA)).toBeVisible()
    rerender(paso({ ...data, categoryIds: ['cat-1'] }))
    expect(siguiente()).toBeEnabled()
  })
})

describe('D15 · «Agregar excepción» deja poner otro porcentaje', () => {
  const abrir = async (inicial: CommissionSetupState) => {
    render(<Tarjeta que={StaffCard} inicial={inicial} />, { wrapper: envolver })
    fireEvent.click(screen.getByRole('button', { name: new RegExp(es.setup.staff.title) }))
    fireEvent.click(await screen.findByRole('button', { name: /Ana Ruiz/ }))
  }

  it('🔴 nace sin excluir, con su campo de %: teclear 15 guarda 15 %, y 2.25 guarda 2.25 %', async () => {
    await abrir(estado())
    expect(screen.getByRole('switch')).not.toBeChecked()
    const campo = screen.getByRole('spinbutton')
    teclear(campo, '15')
    expect(final().staff.overrides).toEqual([{ staffId: 's-ana', staffName: 'Ana Ruiz', customRate: 0.15, excluded: false }])
    teclear(campo, '2.25')
    expect(final().staff.overrides[0].customRate).toBeCloseTo(0.0225, 6)
  })

  it('🔴 lo que no cabe se corrige a la vista: 150 se ve 100, y 12.345 se ve con los dos decimales que se guardan', async () => {
    await abrir(estado())
    const campo = screen.getByRole('spinbutton') as HTMLInputElement
    for (const [texto, ve, guarda] of [['150', '100', 1], ['-5', '0', 0], ['12.345', '12.35', 0.1235]] as const) {
      fireEvent.change(campo, { target: { value: texto } })
      expect([texto, Number(campo.value), final().staff.overrides[0].customRate]).toEqual([texto, Number(ve), guarda])
    }
  })

  it('🔴 vacío no sugiere una tasa que no le va a tocar: dice que le toca lo normal', async () => {
    await abrir(estado())
    expect(screen.getByRole('spinbutton')).not.toHaveAttribute('placeholder')
    expect(screen.getByText(es.setup.staff.emptyRateHint)).toBeVisible()
    teclear(screen.getByRole('spinbutton'), '15')
    expect(screen.queryByText(es.setup.staff.emptyRateHint)).toBeNull()
  })

  it('🔴 «Excluir» se puede prender y apagar, y al regresar conserva su %', async () => {
    await abrir(estado())
    teclear(screen.getByRole('spinbutton'), '15')
    fireEvent.click(screen.getByRole('switch'))
    expect(final().staff.overrides[0].excluded).toBe(true)
    expect(screen.queryByRole('spinbutton')).toBeNull()
    fireEvent.click(screen.getByRole('switch'))
    expect(final().staff.overrides[0]).toMatchObject({ excluded: false, customRate: 0.15 })
    expect(screen.getByRole('spinbutton')).toHaveValue(15)
  })

  it('en un monto fijo sigue naciendo excluida: ahí es lo único que se puede hacer', async () => {
    const s = estado()
    await abrir({ ...s, rate: { ...s.rate, calcType: 'FIXED' } })
    expect(screen.getByRole('switch')).toBeChecked()
    expect(screen.queryByRole('spinbutton')).toBeNull()
  })

  it('🔴 quien se agrega sin % ni excluir no manda excepción: con la tasa base se brincaba los niveles', async () => {
    const persona = { staffId: 's-ana', staffName: 'Ana Ruiz', customRate: null, excluded: false }
    m.estado = estado({ staff: { mode: 'all', overrides: [persona, { ...persona, staffId: 's-bea', customRate: 0.15 }] } })
    render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    await userEvent.click(screen.getByRole('button', { name: es.setup.createButton }))
    await waitFor(() => expect(m.crear).toHaveBeenCalled())
    // En la MISMA llamada que la regla: aparte, un cobro en ese hueco pagaba la tasa general.
    expect(m.crear.mock.calls[0][1].overrides).toEqual([{ staffId: 's-bea', customRate: 0.15, excludeFromCommissions: false }])
  })

  it('🔴 el % de un nivel también se queda como se teclea', () => {
    const s = estado()
    render(<Tarjeta que={TiersCard} inicial={{ ...s, tiers: { ...s.tiers, enabled: true } }} />, { wrapper: envolver })
    fireEvent.click(screen.getByRole('button', { name: new RegExp(es.setup.tiers.title) }))
    teclear(screen.getAllByRole('spinbutton')[2], '12.5')
    expect(final().tiers.items[0].rate).toBeCloseTo(0.125, 6)
  })

  it('🔴 «Editar excepción»: el % guardado se ve sin decimales de más; a un excluido sin % le sale vacío, no 0', () => {
    const o = { id: 'o1', staffId: 's-ana', staff: { firstName: 'Ana', lastName: 'Ruiz' }, customRate: '0.07', excludeFromCommissions: false, active: true }
    const ventana = (override: object, key: string) => (
      <CreateOverrideDialog key={key} open onOpenChange={() => {}} configId="c1" override={override as never} calcType="PERCENTAGE" />
    )
    const { rerender } = render(ventana(o, '1'), { wrapper: envolver })
    expect(screen.getByRole('spinbutton')).toHaveValue(7)
    teclear(screen.getByRole('spinbutton'), '12.5')
    rerender(ventana({ ...o, customRate: '0', excludeFromCommissions: true }, '2'))
    fireEvent.click(screen.getAllByRole('switch')[0]) // quitarle «Excluir»
    expect(screen.getByRole('spinbutton')).toHaveValue(null)
  })

  it('🔴 «Editar excepción» manda lo que se cambió y la versión que se veía, con su llave; borrar borra', async () => {
    const o = {
      id: 'o1', staffId: 's-ana', staff: { firstName: 'Ana', lastName: 'Ruiz' }, customRate: '0.12', excludeFromCommissions: false, active: true,
      notes: 'x', effectiveFrom: '2026-01-01T06:00:00.000Z', effectiveTo: '2026-02-01T05:59:59.999Z',
      updatedAt: '2026-12-30T10:00:00.000Z',
    }
    const ventana = (key: string, calcType: 'PERCENTAGE' | 'FIXED') => (
      <CreateOverrideDialog key={key} open onOpenChange={() => {}} configId="c1" override={o as never} calcType={calcType} />
    )
    const guardar = async () => {
      m.excepcion.mockClear()
      await userEvent.click(screen.getByRole('button', { name: es.actions.save }))
      await waitFor(() => expect(m.excepcion).toHaveBeenCalled())
      expect(m.excepcion.mock.calls[0][0].clave).toBeTruthy()
      return m.excepcion.mock.calls[0][0].data
    }
    const { rerender } = render(ventana('1', 'PERCENTAGE'), { wrapper: envolver })
    fireEvent.change(screen.getByLabelText(es.overrides.notes), { target: { value: 'y' } })
    expect(await guardar()).toEqual({ notes: 'y', expectedUpdatedAt: o.updatedAt })

    // En un monto fijo (la regla era de %) también se edita, sin tener que excluir a la persona.
    rerender(ventana('2', 'FIXED'))
    fireEvent.change(screen.getByLabelText(es.overrides.notes), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText(es.overrides.effectiveTo), { target: { value: '' } })
    expect(await guardar()).toEqual({ notes: null, effectiveTo: null, expectedUpdatedAt: o.updatedAt })

    // «Activa» sólo al editar: al agregar no se guardaba y la excepción nacía activa.
    expect(screen.getByRole('switch', { name: es.overrides.active })).toBeVisible()
    rerender(<CreateOverrideDialog key="3" open onOpenChange={() => {}} configId="c1" calcType="PERCENTAGE" />)
    expect(screen.queryByRole('switch', { name: es.overrides.active })).toBeNull()
  })

  it('🔴 en la ficha, a un excluido le sale «Excluido» y no una tasa que no cobra', () => {
    const excluida = {
      id: 'o1', staffId: 's-ana', staff: { firstName: 'Ana', lastName: 'Ruiz' }, customRate: 0.1, excludeFromCommissions: true, active: true,
    }
    render(<CommissionOverrideList configId="c1" overrides={[excluida] as never} isLoading={false} calcType="PERCENTAGE" />, { wrapper: envolver })
    expect(screen.getByText(es.setup.staff.excluded)).toBeVisible()
    expect(screen.queryByText(/10\.00%/)).toBeNull()
  })
})

describe('D21 · el panel dice qué meta cuenta', () => {
  it('🔴 «Meta como escalón» dice que sólo cuenta la meta Mensual y Por monto', () => {
    const data = { calcType: 'PERCENTAGE', defaultRate: 0.03, goalBonusRate: 0.06, useGoalAsTier: true, filterByCategories: false, categoryIds: [], tiers: [], overrides: [], roleRates: {} }
    render(<StepAmount data={data as unknown as WizardData} updateData={() => {}} onNext={() => {}} />, { wrapper: envolver })
    expect(screen.getByText(/Sólo cuenta una meta «Mensual» y «Por monto»/)).toBeVisible()
  })

  it('🔴 niveles con «Meta del empleado»: dice de qué periodo, y con Quincenal avisa que no hay metas así', async () => {
    const user = userEvent.setup()
    const s = estado()
    const conMeta = (tierPeriod: 'MONTHLY' | 'BIWEEKLY') => ({
      ...s,
      tiers: { ...s.tiers, enabled: true, tierPeriod, items: s.tiers.items.map((n, i) => (i === 0 ? { ...n, maxThresholdType: 'STAFF_GOAL' as const } : n)) },
    })
    const { unmount } = render(<Tarjeta que={TiersCard} inicial={conMeta('MONTHLY')} />, { wrapper: envolver })
    await user.click(screen.getByRole('button', { name: new RegExp(es.setup.tiers.title) }))
    expect(screen.getByText(/meta «Mensual» y «Por monto»/)).toBeVisible()
    unmount()
    render(<Tarjeta que={TiersCard} inicial={conMeta('BIWEEKLY')} />, { wrapper: envolver })
    await user.click(screen.getByRole('button', { name: new RegExp(es.setup.tiers.title) }))
    expect(screen.getByText(/No hay metas con el periodo «Quincenal»/)).toBeVisible()
  })

  it('🔴 la lista de niveles dice «Meta del empleado», no $0', () => {
    const nivel = (tierLevel: number, extra: object) =>
      ({
        id: `t${tierLevel}`, tierLevel, tierName: `N${tierLevel}`, tierType: 'BY_AMOUNT', tierPeriod: 'MONTHLY', rate: 0.05, active: true,
        minThreshold: 0, maxThreshold: null, minThresholdType: 'FIXED', maxThresholdType: 'FIXED', ...extra,
      }) as unknown as CommissionTier
    render(
      <CommissionTierList
        configId="c1"
        isLoading={false}
        tiers={[nivel(1, { minThreshold: 30000, maxThreshold: 0, maxThresholdType: 'STAFF_GOAL' }), nivel(2, { minThresholdType: 'STAFF_GOAL' })]}
      />,
      { wrapper: envolver },
    )
    expect(screen.getByText(/\$30,000 - Meta del empleado/)).toBeVisible()
    expect(screen.getByText(/^Meta del empleado\+/)).toBeVisible()
    expect(screen.queryByText(/\$0/)).toBeNull()
  })

  it('🔴 un nivel nuevo se mide igual que los otros: el tipo y el periodo salen apagados, y dice por qué', async () => {
    const semanal = { id: 't1', tierLevel: 1, tierName: 'Bajo', tierType: 'BY_AMOUNT', tierPeriod: 'WEEKLY' } as CommissionTier
    const { rerender } = render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={1} />, { wrapper: envolver })
    expect(screen.queryByText(es.tiers.sameForAll)).toBeNull()
    rerender(<CreateTierDialog key="2" open onOpenChange={() => {}} configId="c1" nextLevel={2} otro={semanal} />)
    expect(screen.getByText(es.tiers.sameForAll)).toBeVisible()
    const [tipo, periodo] = screen.getAllByRole('combobox')
    expect(periodo.textContent).toBe(es.tierPeriods.WEEKLY)
    for (const campo of [tipo, periodo]) expect(campo).toBeDisabled()
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Alto' } })
    await userEvent.click(screen.getByRole('button', { name: es.actions.create }))
    await waitFor(() => expect(m.nivel).toHaveBeenCalled())
    expect(m.nivel.mock.calls[0][0]).toMatchObject({ period: 'WEEKLY', tierType: 'BY_AMOUNT' })
  })

  // Los importes llegan del SERVIDOR como texto; con ellos el formulario rechazaba guardar y no decía por qué.
  const guardado = {
    id: 't1', tierLevel: 1, tierName: 'Bajo', tierType: 'BY_AMOUNT', tierPeriod: 'MONTHLY', rate: '0.07', active: true,
    minThreshold: '0', maxThreshold: '10000', minThresholdType: 'FIXED', maxThresholdType: 'FIXED', updatedAt: '2026-12-30T10:00:00.000Z',
  } as unknown as CommissionTier

  it('🔴 un nivel ya guardado se puede editar y manda sólo lo que se cambió; su número no se mueve', async () => {
    render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={2} tier={guardado} />, { wrapper: envolver })
    const campos = screen.getAllByRole('spinbutton') as HTMLInputElement[]
    expect(campos.map(c => c.value)).toEqual(['1', '0', '10000', '7'])
    expect(campos[0]).toBeDisabled()
    fireEvent.change(campos[2], { target: { value: '9000' } })
    await userEvent.click(screen.getAllByRole('button', { name: es.wizard.advanced.tiers.useGoalBoundary })[0])
    await userEvent.click(screen.getByRole('button', { name: es.actions.save }))
    await waitFor(() => expect(m.nivel).toHaveBeenCalled())
    expect(m.nivel.mock.calls[0][0].data).toEqual({
      maxThreshold: 9000,
      minThresholdType: 'STAFF_GOAL',
      expectedUpdatedAt: guardado.updatedAt,
    })
  })

  it('🔴 si otra persona lo cambió mientras estaba abierto, se cierra para ver cómo quedó; otro rechazo la deja abierta', async () => {
    const cerrar = vi.fn()
    render(<CreateTierDialog open onOpenChange={cerrar} configId="c1" nextLevel={2} tier={guardado} />, { wrapper: envolver })
    fireEvent.change(screen.getAllByRole('spinbutton')[2], { target: { value: '9000' } })
    m.nivel.mockRejectedValueOnce({ response: { status: 400, data: { message: 'El rango se sobrepone' } } })
    await userEvent.click(screen.getByRole('button', { name: es.actions.save }))
    await waitFor(() => expect(m.nivel).toHaveBeenCalledTimes(1))
    expect(cerrar).not.toHaveBeenCalled()
    m.nivel.mockRejectedValueOnce({ response: { status: 409, data: { code: 'CAMBIO_MIENTRAS_EDITABAS', message: 'Cambió' } } })
    await waitFor(() => expect(screen.getByRole('button', { name: es.actions.save })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: es.actions.save }))
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))
  })

  it('🔴 el % de un nivel se queda como se teclea también en su ventana, y ningún texto sale en clave', () => {
    render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={2} tier={guardado} />, { wrapper: envolver })
    teclear(screen.getAllByRole('spinbutton')[3], '12.5')
    expect(screen.getByRole('dialog').textContent).not.toMatch(/tiers\./)
  })

  it('🔴 con un solo nivel, cambiar el periodo sí lo manda', async () => {
    const { rerender } = render(<CreateTierDialog open onOpenChange={() => {}} configId="c1" nextLevel={2} tier={guardado} />, { wrapper: envolver })
    fireEvent.change(document.querySelectorAll('select')[1], { target: { value: 'WEEKLY' } })
    await userEvent.click(screen.getByRole('button', { name: es.actions.save }))
    await waitFor(() => expect(m.nivel).toHaveBeenCalled())
    expect([m.nivel.mock.calls[0][0].data.period, m.nivel.mock.calls[0][0].data.tierType]).toEqual(['WEEKLY', undefined])

    m.nivel.mockClear()
    rerender(<CreateTierDialog key="2" open onOpenChange={() => {}} configId="c1" nextLevel={1} />)
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'Bajo' } })
    await userEvent.click(screen.getByRole('button', { name: es.actions.create }))
    await waitFor(() => expect(m.nivel).toHaveBeenCalled())
    expect(m.nivel.mock.calls[0][0]).toMatchObject({ period: 'MONTHLY', tierType: 'BY_AMOUNT' })
  })

  it('🔴 el resumen del asistente dice «Meta del empleado» y la tasa sin redondear', () => {
    const data = {
      name: 'Regla', calcType: 'PERCENTAGE', defaultRate: 0.125, tiersEnabled: true, tierPeriod: 'MONTHLY', roleRates: {}, overrides: [],
      tiers: [{ tierLevel: 1, name: 'Bajo', minThreshold: 0, maxThreshold: 0, maxThresholdType: 'STAFF_GOAL', rate: 0.125 }],
    } as unknown as WizardData
    render(<StepConfirm data={data} updateData={() => {}} onPrevious={() => {}} onSubmit={() => {}} isSubmitting={false} />)
    expect(screen.getByText(new RegExp(`${es.wizard.advanced.tiers.boundaryGoal} → 12\\.5%`))).toBeVisible()
  })

  it('la nota de la base ya no dice que la propina nunca cuenta: hay un interruptor para incluirla', () => {
    expect(es.wizard.step2.commissionBaseNetHint).toContain('«Incluir propinas»')
  })
})
