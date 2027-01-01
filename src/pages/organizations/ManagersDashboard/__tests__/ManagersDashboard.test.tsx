import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => ({
      data: {
        success: true,
        data: url.endsWith('/managers')
          ? { managers: [{ id: 'm1', name: 'Ana Ruiz', email: 'ana@ejemplo.mx', storeCount: 2, activeStores: 1, todaySales: 150 }] }
          : // Tal cual lo contesta el SERVIDOR (`getManagerDashboard`), no como el panel creía (hz:172a60d9:D3).
            {
              manager: { id: 'm1', name: 'Ana Ruiz', email: 'ana@ejemplo.mx', phone: null },
              stores: [
                {
                  id: 's1',
                  name: 'Centro',
                  slug: 'centro',
                  todaySales: 150,
                  weekSales: 1200,
                  promoterCount: 4,
                  activePromoters: 3,
                  monthGoal: 50000,
                  goalProgress: 11,
                },
              ],
              aggregateMetrics: { totalSales: 150, totalUnits: 0, avgGoalProgress: 11, promotersActive: 3, promotersTotal: 4 },
            },
      },
    }),
  },
}))
vi.mock('@/hooks/use-current-organization', () => ({ useCurrentOrganization: () => ({ orgId: 'o1' }) }))
vi.mock('react-i18next', async original => ({
  ...(await original<object>()),
  useTranslation: () => ({ t: (k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? k }),
}))

import { ManagersDashboard } from '../ManagersDashboard'

afterEach(cleanup)

it('🔴 al elegir un gerente salen sus datos y sus tiendas, no «¡Ups!»', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ManagersDashboard />
    </QueryClientProvider>,
  )
  fireEvent.keyDown(await screen.findByRole('button', { name: /Seleccionar gerente/ }), { key: 'Enter' })
  fireEvent.click(await screen.findByText('Ana Ruiz'))

  expect(await screen.findByRole('heading', { name: 'Ana Ruiz' })).toBeInTheDocument()
  expect(screen.getByText('Promotores activos')).toBeInTheDocument()
  expect(screen.getAllByText('3/4')).toHaveLength(2) // en su ficha y en el renglón de su tienda
  expect(screen.getByText('Centro')).toBeInTheDocument()
  expect(screen.getByText(/1,200/)).toBeInTheDocument()
  // La meta de $50,000 la inventa el SERVIDOR cuando nadie la fijó: ese «%» no se enseña.
  expect(screen.queryByText(/%/)).toBeNull()
})
