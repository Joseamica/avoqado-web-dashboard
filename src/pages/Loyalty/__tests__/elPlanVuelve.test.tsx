// hz:39ee10e9:D2 (auditoría r7 #1): la pantalla abierta sin plan se quedaba con su «No tienes permiso» cuando el plan volvía solo.
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import LoyaltySettings from '../LoyaltySettings'

const m = vi.hoisted(() => ({ conPlan: false, avisar: (_: boolean) => {}, getConfig: vi.fn() }))
vi.mock('@/hooks/use-tier-feature-access', async () => {
  const { useState } = await import('react')
  return {
    useTierFeatureAccess: () => {
      const [hasAccess, setHasAccess] = useState(m.conPlan)
      const antes = m.avisar
      m.avisar = v => (antes(v), setHasAccess(v))
      return { hasAccess }
    },
  }
})
vi.mock('@/services/loyalty.service', () => ({ default: { getConfig: m.getConfig, getLoGanado: () => new Promise(() => {}) } }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x' }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: () => {} }) }))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/PermissionGate', () => ({ PermissionGate: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/components/PageTitleWithInfo', () => ({ PageTitleWithInfo: ({ title }: { title: string }) => <h1>{title}</h1> }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ venueTimezone: 'America/Mexico_City' }) }))

it('el plan vuelve con la pantalla abierta: los ajustes se piden otra vez y se ven', async () => {
  m.getConfig.mockRejectedValue({ response: { status: 403 } })
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={cliente}>
      <LoyaltySettings />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(cliente.getQueryState(['loyalty-config', 'v1', 'ajustes'])?.status).toBe('error'))
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull()

  m.getConfig.mockResolvedValue({
    pointsPerDollar: 1,
    pointsPerVisit: 0,
    redemptionRate: 0.01,
    minPointsRedeem: 100,
    pointsExpireDays: null,
    active: true,
    updatedAt: '2026-11-01T00:00:00.000Z',
  })
  act(() => m.avisar(true))
  expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
})
