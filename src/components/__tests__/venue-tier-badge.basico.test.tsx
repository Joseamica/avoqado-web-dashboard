// Plan Básico (full-testing 17-nov): el chip del negocio decía «Free» con un Básico vigente. El Básico no es un tier: lo
// dice `/plan-tier` aparte (`basicPlanActive`), y el chip lo enseña sólo donde el tier es Gratis.
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { VenueTierBadge, VenueTierBadgeById } from '@/components/venue-tier-badge'
import { getVenuePlanTierInfo, parseVenuePlanTierInfo } from '@/services/features.service'

vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/common.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return { useTranslation: () => ({ t: (key: string) => lookup(key) ?? key }) }
})
vi.mock('@/services/features.service', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/features.service')>()),
  getVenuePlanTierInfo: vi.fn(),
}))

const renderBadge = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <VenueTierBadgeById venueId="venue" />
    </QueryClientProvider>,
  )
const FREE = { tier: 'FREE', grandfathered: false, exempt: false } as const

beforeEach(() => vi.mocked(getVenuePlanTierInfo).mockReset())

describe('chip del negocio con el Plan Básico', () => {
  it('🔴 Gratis con el Básico vigente → «Básico», nunca «Gratis»', async () => {
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({ ...FREE, basicPlanActive: true })
    renderBadge()
    expect(await screen.findByText('Básico')).toBeInTheDocument()
    expect(screen.queryByText('Gratis')).not.toBeInTheDocument()
  })

  it('sin Básico → «Gratis», no el «Free» en inglés (hz:4830814c:D3)', async () => {
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({ ...FREE })
    renderBadge()
    expect(await screen.findByText('Gratis')).toBeInTheDocument()
  })

  it('Pro (la prueba con todo Pro) gana sobre el Básico: el chip dice el plan que da acceso', async () => {
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({ ...FREE, tier: 'PRO', basicPlanActive: true })
    renderBadge()
    expect(await screen.findByText('Pro')).toBeInTheDocument()
  })

  it('el lector conserva `basicPlanActive` (zod quitaría la llave si no la conoce)', () => {
    expect(parseVenuePlanTierInfo({ ...FREE, basicPlanActive: true }).basicPlanActive).toBe(true)
    expect(parseVenuePlanTierInfo({ ...FREE }).basicPlanActive).toBeUndefined()
  })
})

// Planes libres (B2-D1): con una v2, /plan-tier trae el nombre del plan del negocio y la etiqueta lo dice.
describe('etiqueta con planes libres', () => {
  it('el chip dice el plan del negocio por su nombre («Básico» de los planes libres)', async () => {
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({
      ...FREE,
      planId: 'BASICO_2',
      planName: 'Básico',
      planFeaturePlans: {},
      planLadder: [],
    })
    renderBadge()
    expect(await screen.findByText('Básico')).toBeInTheDocument()
  })

  it('🔴 quien ya paga el Básico clásico sigue viendo «Básico» aunque la v2 lo nombre «Gratis» (Codex D1 plan r1 #6)', async () => {
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({
      ...FREE,
      basicPlanActive: true,
      planId: 'FREE',
      planName: 'Gratis',
      planFeaturePlans: {},
      planLadder: [],
    })
    renderBadge()
    expect(await screen.findByText('Básico')).toBeInTheDocument()
    expect(screen.queryByText('Gratis')).not.toBeInTheDocument()
  })

  it('el plan que abre una función, aunque no sea un tier de hoy: se ve con su nombre', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <VenueTierBadge tier={null} nombre="Básico" />
      </QueryClientProvider>,
    )
    expect(screen.getByText('Básico')).toBeInTheDocument()
  })

  it('regresión: sin tier ni nombre, nada', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <VenueTierBadge tier={null} />
      </QueryClientProvider>,
    )
    expect(container).toBeEmptyDOMElement()
  })
})
