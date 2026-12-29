/** hz:5c5a6715:D2 — un negocio viejo con «GMT-6» guardado (no es IANA) pedía «Invalid DateTime» como fecha en estas tres pantallas. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, waitFor } from '@testing-library/react'
import type { ComponentType } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import BankAndCash from '../BankAndCash'
import BusinessSummary from '../BusinessSummary'
import IncomeStatement from '../IncomeStatement'

const m = vi.hoisted(() => ({ get: vi.fn(), t: (k: string) => k }))
vi.mock('@/api', () => ({ default: { get: m.get } }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/x', venue: { id: 'v1', timezone: 'GMT-6' } }),
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'GMT-6' } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-tier-feature-access', () => ({ useTierFeatureAccess: () => ({ hasAccess: true }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: m.t, i18n: { language: 'es' } }) }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2027-01-01T01:00:00Z')) // 31-dic-2026 19:00 en Ciudad de México
  m.get.mockReset().mockReturnValue(new Promise(() => {}))
})
afterEach(() => vi.useRealTimers())

it.each<[string, ComponentType]>([
  ['¿Cuánto gané?', IncomeStatement],
  ['Resumen del negocio', BusinessSummary],
  ['Bancos y cajas', BankAndCash],
])('%s pide los últimos 7 días en la hora de Ciudad de México', async (_, Pantalla) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Pantalla />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(m.get).toHaveBeenCalled())
  const pedido = JSON.stringify(m.get.mock.calls)
  expect(pedido).toContain('2026-12-25')
  expect(pedido).toContain('2026-12-31')
  expect(pedido).not.toContain('Invalid')
})
