// hz:db4e970e:D2 · una comisión de todo el negocio (`venueId` null) decía «No encontrado» al tocarla. Ahora abre: dice que es de todo
// el negocio, y sólo quien la administra (`commissions:org-manage`) la edita o desactiva, por la ruta del negocio.
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CommissionConfigDetailPage from '../CommissionConfigDetailPage'

const m = vi.hoisted(() => ({
  config: null as unknown,
  tiers: [] as unknown[],
  delNegocio: [] as unknown[],
  permisos: new Set<string>(),
  updateConfig: vi.fn(async (..._a: unknown[]) => ({})),
  updateOrgConfig: vi.fn(async (..._a: unknown[]) => ({})),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: null }) }))
vi.mock('@/hooks/use-role-config', () => ({ useRoleConfig: () => ({ getDisplayName: (r: string) => r, activeRoles: [], roles: [] }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/commission.service', () => ({
  commissionService: {
    getConfig: async () => m.config,
    getTiers: async () => m.tiers,
    getOverrides: async () => [],
    getConfigs: async () => [],
    getOrgConfigs: async () => m.delNegocio,
    updateConfig: m.updateConfig,
    updateOrgConfig: m.updateOrgConfig,
  },
}))
vi.mock('@/services/menu.service', () => ({ getMenuCategories: vi.fn(async () => [{ id: 'cat-aqui', name: 'Cortes', active: true }]) }))
vi.mock('@/services/team.service', () => ({
  teamService: { getTeamMembers: vi.fn(async () => ({ data: [{ staffId: 's-aqui', firstName: 'Ana', lastName: 'Ruiz' }] })) },
}))
vi.mock('@/components/PermissionGate', () => ({
  PermissionGate: ({ permission, children, fallback = null }: { permission: string; children: ReactNode; fallback?: ReactNode }) => (
    <>{m.permisos.has(permission) ? children : fallback}</>
  ),
}))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))

const DEL_NEGOCIO = {
  id: 'c1', venueId: null, orgId: 'o1', name: 'Todas 10 %', priority: 1, recipient: 'SERVER', calcType: 'PERCENTAGE', defaultRate: 0.1,
  minAmount: null, maxAmount: null, includeTips: false, includeDiscount: false, includeTax: false, roleRates: null,
  filterByCategories: false, categoryIds: [] as string[], filterByStaff: false, staffIds: [] as string[], useGoalAsTier: false,
  goalBonusRate: null, attendanceLinked: false, attendanceLatePenaltyRate: null, effectiveFrom: '2026-09-01T06:00:00.000Z',
  effectiveTo: null, aggregationPeriod: 'MONTHLY', active: true, createdAt: '', updatedAt: '', _count: { tiers: 0, overrides: 0, calculations: 0 },
}
const NIVEL = {
  id: 'n1', configId: 'c1', tierLevel: 1, tierName: 'Bronce', tierType: 'BY_AMOUNT', tierPeriod: 'MONTHLY', minThreshold: 0, maxThreshold: null, rate: 0.01, active: true,
}
const DE_LA_SEDE = ['commissions:create', 'commissions:update', 'commissions:delete']

const Ajustes = () => <p>AJUSTES DE LA ORGANIZACIÓN · {(useLocation().state as { pestana?: string } | null)?.pestana}</p>

const pintar = async (state?: unknown) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[{ pathname: '/venues/x/commissions/config/c1', state }]}>
        <Routes>
          <Route path="/venues/x/commissions/config/:configId" element={<CommissionConfigDetailPage />} />
          <Route path="/venues/x/commissions" element={<p>LISTA DE LA SUCURSAL</p>} />
          <Route path="/organizations/o1/settings" element={<Ajustes />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1 })
}

beforeEach(() => {
  vi.clearAllMocks()
  m.config = DEL_NEGOCIO
  m.tiers = []
  m.delNegocio = []
  m.permisos = new Set([...DE_LA_SEDE, 'commissions:org-manage'])
})

describe('ficha de una comisión de todo el negocio', () => {
  it('🔴 dice que es de todo el negocio, y una de la sucursal no lo dice', async () => {
    await pintar()
    expect(screen.getByText('orgConfig.ficha.aviso orgConfig.ficha.cambia')).toBeInTheDocument()
  })
  it('una de la sucursal se ve como siempre: sin aviso, con borrar y con sus excepciones', async () => {
    m.config = { ...DEL_NEGOCIO, venueId: 'v1' }
    await pintar()
    expect(screen.queryByText(/orgConfig.ficha.aviso/)).toBeNull()
    expect(screen.getByText('overrides.create')).toBeInTheDocument()
  })
  it('🔴 quien sólo administra la sucursal la ve sin botones para cambiarla', async () => {
    m.permisos = new Set(DE_LA_SEDE)
    m.config = { ...DEL_NEGOCIO, calcType: 'TIERED' }
    m.tiers = [NIVEL]
    await pintar()
    expect(await screen.findByText('Bronce')).toBeInTheDocument()
    expect(screen.getByText('orgConfig.ficha.aviso orgConfig.ficha.soloVer')).toBeInTheDocument()
    for (const boton of ['config.edit', 'config.deactivate', 'tiers.create', 'overrides.create']) expect(screen.queryByText(boton)).toBeNull()
  })
  it('🔴 los niveles se leen y no se tocan ahí, tampoco con el permiso del negocio: su ruta es la de la sucursal', async () => {
    m.config = { ...DEL_NEGOCIO, calcType: 'TIERED' }
    m.tiers = [NIVEL]
    await pintar()
    const nivel = await screen.findByText('Bronce')
    expect(nivel.closest('.rounded-lg')!.querySelectorAll('button')).toHaveLength(0)
    expect(screen.getByText('orgConfig.ficha.niveles')).toBeInTheDocument()
  })
  it('🔴 desactivarla va por la ruta del negocio, nunca por la de la sucursal', async () => {
    await pintar()
    fireEvent.click(screen.getByText('config.deactivate'))
    fireEvent.click(await screen.findByText('config.deactivateConfirm'))
    await waitFor(() => expect(m.updateOrgConfig).toHaveBeenCalledWith('v1', 'c1', { active: false }))
    expect(m.updateConfig).not.toHaveBeenCalled()
  })
  it('🔴 editarla manda sólo lo que cambió por la ruta del negocio', async () => {
    await pintar()
    fireEvent.click(screen.getByText('config.edit'))
    fireEvent.change(await screen.findByLabelText('config.name'), { target: { value: 'Todas, nuevo nombre' } })
    fireEvent.click(screen.getByText('actions.save'))
    await waitFor(() => expect(m.updateOrgConfig).toHaveBeenCalledWith('v1', 'c1', { name: 'Todas, nuevo nombre' }))
    expect(m.updateConfig).not.toHaveBeenCalled()
  })
  it('🔴 cambiar el nombre de una con prioridad 0 no le sube la prioridad: decide cuál regla paga', async () => {
    m.config = { ...DEL_NEGOCIO, priority: 0 }
    await pintar()
    fireEvent.click(screen.getByText('config.edit'))
    fireEvent.change(await screen.findByLabelText('config.name'), { target: { value: 'Otro nombre' } })
    fireEvent.click(screen.getByText('actions.save'))
    await waitFor(() => expect(m.updateOrgConfig).toHaveBeenCalledWith('v1', 'c1', { name: 'Otro nombre' }))
  })
  it('🔴 con comisiones calculadas no ofrece «Duplicar con cambios»: la copia nacería en la sucursal y dejaría de heredar', async () => {
    m.config = { ...DEL_NEGOCIO, _count: { tiers: 0, overrides: 0, calculations: 3 } }
    await pintar()
    fireEvent.click(screen.getByText('config.edit'))
    expect(await screen.findByText('config.locked.title')).toBeInTheDocument()
    expect(screen.queryByText('config.duplicateWithChanges')).toBeNull()
  })
  it.each([
    ['del negocio: dice dónde se cambian los niveles y no nombra las excepciones', null, ['orgConfig.ficha.niveles'], ['config.tiersManagedSeparately', 'config.overridesManagedSeparately']],
    ['de la sucursal: manda a sus secciones', 'v1', ['config.tiersManagedSeparately', 'config.overridesManagedSeparately'], ['orgConfig.ficha.niveles']],
  ])('🔴 el editor no manda a secciones que esa ficha no tiene · %s', async (_caso, venueId, salen, noSalen) => {
    m.config = { ...DEL_NEGOCIO, venueId, calcType: 'TIERED' }
    m.tiers = [NIVEL]
    await pintar()
    fireEvent.click(screen.getByText('config.edit'))
    const editor = within(await screen.findByRole('dialog'))
    for (const texto of salen) expect(await editor.findByText(texto)).toBeInTheDocument()
    for (const texto of noSalen) expect(editor.queryByText(texto)).toBeNull()
  })
  it('🔴 al reactivarla avisa si choca con otra del negocio', async () => {
    m.config = { ...DEL_NEGOCIO, active: false }
    m.delNegocio = [m.config, { ...DEL_NEGOCIO, id: 'c2', name: 'Otra de todas' }]
    await pintar()
    fireEvent.click(screen.getByText('config.reactivate'))
    expect(await screen.findByText('config.overlap.generalTie')).toBeInTheDocument()
  })
  it.each([
    ['desde los ajustes de la organización', { volverA: '/organizations/o1/settings' }, 'AJUSTES DE LA ORGANIZACIÓN · commissions'],
    ['desde la sucursal', undefined, 'LISTA DE LA SUCURSAL'],
  ])('🔴 la flecha regresa a donde se tocó: %s', async (_caso, state, destino) => {
    await pintar(state)
    fireEvent.click(document.querySelector('.lucide-arrow-left')!.closest('button')!)
    expect(await screen.findByText(destino)).toBeInTheDocument()
  })
  it('🔴 una categoría o una persona que no es de esta sucursal no sale como código', async () => {
    m.config = { ...DEL_NEGOCIO, filterByCategories: true, categoryIds: ['cat-aqui', 'cat-otra'], filterByStaff: true, staffIds: ['s-aqui', 's-otra'] }
    await pintar()
    expect(await screen.findByText('Cortes')).toBeInTheDocument()
    expect(await screen.findByText('Ana Ruiz')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/cat-otra|s-otra/)).toBeNull())
    expect(screen.getByText('config.otraCategoria')).toBeInTheDocument()
    expect(screen.getByText('config.otraPersona')).toBeInTheDocument()
  })
})
