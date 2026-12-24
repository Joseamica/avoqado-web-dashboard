import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { modifierInventoryApi } from '@/services/inventory.service'
import { ModifierInventoryAnalytics } from '../ModifierInventoryAnalytics'

vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', fullBasePath: '/venues/v1' }) }))
vi.mock('react-i18next', async original => ({ ...(await original<object>()), useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T02:00:00.500Z') }) // 8 p. m. del 24 en CDMX
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// La hora local iba escrita como si fuera UTC: a las 8 p. m. en CDMX el costo sólo contaba ventas hasta las 2 p. m. (hz:76b83345:D7).
it('pide desde hace 30 días en hora real y sin tope: cuenta hasta la última venta', async () => {
  const pedir = vi.spyOn(modifierInventoryApi, 'getSummary').mockReturnValue(new Promise(() => {}) as never)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ModifierInventoryAnalytics />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await waitFor(() => expect(pedir).toHaveBeenCalled())
  const [venueId, filtros] = pedir.mock.calls[0]
  expect(venueId).toBe('v1')
  expect(filtros).toEqual({ startDate: '2026-11-25T02:00:00.500Z' })
})
