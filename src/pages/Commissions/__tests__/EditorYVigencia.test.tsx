// hz:523de63d:D2 · tres cosas del panel que no decían la verdad:
//  1. «Período de resumen» se podía elegir al crear y al editar, y el servidor nunca lo guardó: ya no se ofrece.
//  2. una comisión vencida (o que todavía no empieza) salía «Activa» y como la que paga.
//  3. en una por niveles, prender y apagar «Tasas por rol» sin guardar la dejaba como porcentaje parejo, sin manera de regresarla.
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommissionConfig } from '@/types/commission'
import CommissionConfigList from '../components/CommissionConfigList'
import DesactivarEsquema from '../components/DesactivarEsquema'
import EditConfigDialog from '../components/EditConfigDialog'
import CommissionSetupPanel from '../components/setup-panel/CommissionSetupPanel'
import * as fechas from '../fechasDeVigencia'
import { solape } from '../quienPaga'

const m = vi.hoisted(() => ({ editar: vi.fn(async (_input: unknown) => ({})) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'fecha' in o ? `${k}:${String(o.fecha)}` : k),
    i18n: { language: 'es' },
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { id: 'v1', timezone: 'America/Mexico_City' } }),
}))
vi.mock('@/hooks/use-role-config', () => ({
  useRoleConfig: () => ({
    activeRoles: [{ role: 'WAITER', displayName: 'Mesero' }],
    roles: [{ role: 'WAITER', displayName: 'Mesero' }],
    getDisplayName: (r: string) => r,
  }),
}))
vi.mock('@/hooks/useCommissions', () => ({
  commissionKeys: { all: ['commissions'] },
  useUpdateCommissionConfig: () => ({ mutateAsync: m.editar, isPending: false }),
  useDeleteCommissionConfig: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateCommissionConfig: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCommissionConfigs: () => ({ data: [] }),
  useOrgCommissionConfigs: () => ({ data: [] }),
  useEffectiveCommissionConfigs: () => ({ data: [] }),
}))
vi.mock('@/services/commission.service', () => ({ commissionService: {} }))
vi.mock('@/services/menu.service', () => ({ getMenuCategories: vi.fn(async () => []) }))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: vi.fn(async () => ({ data: [] })) } }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: ReactNode }) => <>{children}</> }))

const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)

const DIA = 86_400_000
const enDias = (n: number) => new Date(Date.now() + n * DIA).toISOString()
const regla = (c: Partial<CommissionConfig> = {}) =>
  ({
    id: 'c1', venueId: 'v1', name: 'Cortes 10 %', priority: 1, recipient: 'SERVER', calcType: 'PERCENTAGE', defaultRate: 0.1,
    minAmount: null, maxAmount: null, includeTips: false, includeDiscount: false, includeTax: false, roleRates: null,
    filterByCategories: false, categoryIds: [], filterByStaff: false, staffIds: [], useGoalAsTier: false, goalBonusRate: null,
    attendanceLinked: false, attendanceLatePenaltyRate: null, effectiveFrom: enDias(-60), effectiveTo: null, active: true,
    createdAt: '', updatedAt: '', overrides: [], tiers: [], ...c,
  }) as CommissionConfig
const VENCIDA = regla({ id: 'vieja', name: 'Vieja', effectiveTo: enDias(-1) })
const PROGRAMADA = regla({ id: 'nueva', name: 'Nueva', effectiveFrom: enDias(5) })
const DEL_NEGOCIO = regla({ id: 'org', name: 'Del negocio', venueId: null })

const NIVELES = [
  { id: 'n1', configId: 'c1', tierLevel: 1, tierName: 'Bronce', tierType: 'BY_AMOUNT', tierPeriod: 'MONTHLY', minThreshold: 0, maxThreshold: 1000, rate: 0.05, active: true },
  { id: 'n2', configId: 'c1', tierLevel: 2, tierName: 'Plata', tierType: 'BY_AMOUNT', tierPeriod: 'MONTHLY', minThreshold: 1000, maxThreshold: null, rate: 0.08, active: true },
] as unknown as CommissionConfig['tiers']

beforeEach(() => vi.clearAllMocks())

describe('«Período de resumen» ya no se ofrece: nunca se guardó', () => {
  it('🔴 ni al crear', () => {
    render(<CommissionSetupPanel open onOpenChange={() => {}} />, { wrapper: envolver })
    expect(screen.getByText('setup.name.title')).toBeInTheDocument()
    expect(screen.queryByText('setup.period.title')).toBeNull()
  })

  it('🔴 ni al editar', () => {
    render(<EditConfigDialog open onOpenChange={() => {}} config={regla()} />, { wrapper: envolver })
    expect(screen.getByText('wizard.step3.priority')).toBeInTheDocument()
    expect(screen.queryByText('wizard.step3.aggregationPeriod')).toBeNull()
  })
})

describe('una comisión fuera de sus fechas no se presenta como la que paga', () => {
  it('sus fechas incluyen los dos extremos, igual que el motor (`lte`/`gte`)', () => {
    const desde = '2026-12-01T06:00:00.000Z'
    const hasta = '2026-12-31T05:59:59.999Z'
    const en = (iso: string) => fechas.vigenciaDe({ effectiveFrom: desde, effectiveTo: hasta }, new Date(iso))
    expect(en('2026-12-01T05:59:59.999Z')).toBe('programada')
    expect([en(desde), en(hasta)]).toEqual(['vigente', 'vigente'])
    expect(en('2026-12-31T06:00:00.000Z')).toBe('vencida')
  })

  it('🔴 la lista dice «Vencida» y «Empieza el …»; «Activa», sólo la que paga', () => {
    render(
      <CommissionConfigList
        isLoading={false}
        effectiveConfigs={[
          { config: VENCIDA, source: 'venue' },
          { config: PROGRAMADA, source: 'venue' },
          { config: DEL_NEGOCIO, source: 'organization' },
        ]}
      />,
      { wrapper: envolver },
    )
    expect(screen.getByText('config.expired')).toBeInTheDocument()
    expect(screen.getByText(/^config\.startsOn:.+/)).toBeInTheDocument()
    expect(screen.getAllByText('config.active')).toHaveLength(1)
    // Tres generales, y nunca pagan dos a la vez: no hay choque que avisar.
    expect(screen.queryByText(/config\.overlap/)).toBeNull()
  })

  it('🔴 el choque se avisa sólo si las dos van a pagar al mismo tiempo', () => {
    const vigente = regla({ id: 'hoy' })
    expect(solape(vigente, VENCIDA)).toBeNull()
    expect(solape(vigente, DEL_NEGOCIO)).toBeNull()
    expect(solape(regla({ id: 'hoy', effectiveTo: enDias(2) }), PROGRAMADA)).toBeNull()
    expect(solape(vigente, PROGRAMADA)).not.toBeNull()
    expect(solape(vigente, regla({ id: 'otra' }))).not.toBeNull()
  })

  it('🔴 reactivar una vencida no promete que vuelve a calcular', async () => {
    render(<DesactivarEsquema config={{ ...VENCIDA, active: false }} />, { wrapper: envolver })
    fireEvent.click(screen.getByRole('button', { name: 'config.reactivate' }))
    const dialogo = await screen.findByRole('alertdialog')
    expect(within(dialogo).getByText('config.reactivateExpired')).toBeInTheDocument()
    expect(within(dialogo).queryByText('config.reactivateDesc')).toBeNull()
  })
})

describe('prender y apagar «Tasas por rol» en una por niveles', () => {
  const interruptor = () =>
    within(screen.getByText('wizard.advanced.roleRates.title').closest('div.rounded-xl') as HTMLElement).getAllByRole('switch')[0]
  const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'actions.save' }))
  const mandado = () => (m.editar.mock.calls[0]?.[0] as { data: Record<string, unknown> } | undefined)?.data

  it('🔴 la deja como estaba: no manda ningún cambio', async () => {
    const cerrar = vi.fn()
    render(<EditConfigDialog open onOpenChange={cerrar} config={regla({ calcType: 'TIERED', tiers: NIVELES })} />, { wrapper: envolver })
    fireEvent.click(interruptor())
    fireEvent.click(interruptor())
    guardar()
    await waitFor(() => expect(cerrar).toHaveBeenCalledWith(false))
    expect(m.editar).not.toHaveBeenCalled()
  })

  it('dejarlas prendidas sí la pasa a porcentaje con sus tasas', async () => {
    render(<EditConfigDialog open onOpenChange={() => {}} config={regla({ calcType: 'TIERED', tiers: NIVELES })} />, { wrapper: envolver })
    fireEvent.click(interruptor())
    guardar()
    await waitFor(() => expect(m.editar).toHaveBeenCalled())
    expect(mandado()).toEqual({ calcType: 'PERCENTAGE', roleRates: { WAITER: 0.03 } })
  })

  it('en una de porcentaje, apagarlas no le inventa niveles', async () => {
    render(<EditConfigDialog open onOpenChange={() => {}} config={regla({ roleRates: { WAITER: 0.05 } })} />, { wrapper: envolver })
    fireEvent.click(interruptor())
    guardar()
    await waitFor(() => expect(m.editar).toHaveBeenCalled())
    expect(mandado()).toEqual({ roleRates: null })
  })
})
