// «La asistencia afecta la comisión» avisa lo que dice la ley y NO bloquea (founder, 26-dic-2026; hz:47a60776:D4).
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommissionConfig } from '@/types/commission'
import es from '@/locales/es/commissions.json'
import en from '@/locales/en/commissions.json'
import EditConfigDialog from '../components/EditConfigDialog'

const m = vi.hoisted(() => ({ editar: vi.fn(async (_input: unknown) => ({})) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-role-config', () => {
  const valor = { activeRoles: [{ role: 'WAITER' }], getDisplayName: (r: string) => r }
  return { useRoleConfig: () => valor, default: () => valor }
})
vi.mock('@/hooks/useCommissions', () => ({
  useUpdateCommissionConfig: () => ({ mutateAsync: m.editar, isPending: false }),
  useEffectiveCommissionConfigs: () => ({ data: [] }),
}))
vi.mock('@/services/team.service', () => ({ teamService: { getTeamMembers: vi.fn(async () => ({ data: [] })) } }))
vi.mock('../components/wizard/LiveExample', () => ({ default: () => null, TieredExample: () => null }))
vi.mock('../components/wizard/CategoryFilter', () => ({ default: () => null }))

const CONFIG = {
  id: 'c1',
  venueId: 'v1',
  name: 'Meseros',
  priority: 1,
  recipient: 'SERVER',
  calcType: 'PERCENTAGE',
  defaultRate: 0.03,
  minAmount: null,
  maxAmount: null,
  includeTips: false,
  includeDiscount: false,
  includeTax: false,
  roleRates: null,
  filterByCategories: false,
  categoryIds: [],
  useGoalAsTier: false,
  goalBonusRate: null,
  attendanceLinked: false,
  attendanceLatePenaltyRate: null,
  effectiveFrom: '2026-09-01T06:00:00.000Z',
  effectiveTo: null,
  aggregationPeriod: 'MONTHLY',
  active: true,
  tiers: [],
  overrides: [],
} as unknown as CommissionConfig

const AVISO = 'wizard.step2.attendanceLawNotice'
const abrir = (cambios: Partial<CommissionConfig> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EditConfigDialog open onOpenChange={() => {}} config={{ ...CONFIG, ...cambios }} />
    </QueryClientProvider>,
  )

beforeEach(() => vi.clearAllMocks())

describe('aviso de la ley en «La asistencia afecta la comisión»', () => {
  it('sale al prender el ajuste y se va al apagarlo', () => {
    abrir()
    expect(screen.queryByText(AVISO)).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'wizard.step2.attendanceLinked' }))
    expect(screen.getByRole('note')).toHaveTextContent(AVISO)
    fireEvent.click(screen.getByRole('switch', { name: 'wizard.step2.attendanceLinked' }))
    expect(screen.queryByText(AVISO)).toBeNull()
  })

  it('también le sale a quien ya lo tenía prendido', () => {
    abrir({ attendanceLinked: true, attendanceLatePenaltyRate: 0.25 })
    expect(screen.getByText(AVISO)).toBeInTheDocument()
  })

  it('🔴 sólo avisa: con el aviso a la vista se guarda igual', async () => {
    abrir()
    fireEvent.click(screen.getByRole('switch', { name: 'wizard.step2.attendanceLinked' }))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(m.editar).toHaveBeenCalledTimes(1))
    expect(JSON.stringify(m.editar.mock.calls[0])).toContain('"attendanceLinked":true')
  })

  it('el texto cita los dos artículos y manda con el contador o abogado, en español y en inglés', () => {
    for (const texto of [es.wizard.step2, en.wizard.step2].map(s => (s as Record<string, string>).attendanceLawNotice)) {
      expect(texto).toMatch(/107/)
      expect(texto).toMatch(/84/)
      expect(texto).toMatch(/abogado|lawyer/)
    }
  })
})
