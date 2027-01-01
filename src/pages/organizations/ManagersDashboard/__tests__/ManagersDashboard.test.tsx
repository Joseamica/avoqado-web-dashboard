import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const ANA = {
  id: 'm1',
  name: 'Ana Ruiz',
  email: 'ana@ejemplo.mx',
  storeCount: 2,
  activeStores: 1,
  todaySales: 150,
  stores: [
    { id: 's1', todaySales: 150 },
    { id: 's2', todaySales: 0 },
  ],
}
const red = vi.hoisted(() => ({ managers: [] as unknown[] }))
vi.mock('@/api', () => ({
  default: {
    get: async (url: string) => ({
      data: {
        success: true,
        data: url.endsWith('/managers')
          ? { managers: red.managers }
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

const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ManagersDashboard />
    </QueryClientProvider>,
  )
/** El número que enseña una tarjeta de arriba. */
const tarjeta = async (titulo: string) => (await screen.findByText(titulo)).nextElementSibling?.textContent

beforeEach(() => {
  red.managers = [ANA]
})
afterEach(cleanup)

it('🔴 sin elegir a nadie, una tienda con dos gerentes se cuenta UNA vez, y «Tiendas Activas» son tiendas (hz:20588f57:D2)', async () => {
  const beto = { id: 'm2', name: 'Beto', storeCount: 1, activeStores: 1, todaySales: 150, stores: [{ id: 's1', todaySales: 150 }] }
  const carla = {
    id: 'm3',
    name: 'Carla',
    storeCount: 3,
    activeStores: 3,
    todaySales: 230,
    stores: [
      { id: 's1', todaySales: 150 },
      { id: 's3', todaySales: 50 },
      { id: 's4', todaySales: 30 },
    ],
  }
  red.managers = [ANA, beto, carla]
  abrir()
  expect(await tarjeta('Gerentes Activos')).toBe('3/3')
  expect(await tarjeta('Tiendas Gestionadas')).toBe('4') // s1, s2, s3 y s4; sumando salían 6
  expect(await tarjeta('Tiendas Activas')).toBe('3') // s1, s3 y s4
  expect(await tarjeta('Ventas Hoy')).toBe('$230') // sumando salían $530
})

it('con un SERVIDOR que todavía no manda las tiendas de cada gerente dice «—», no un número equivocado', async () => {
  red.managers = [{ ...ANA, stores: undefined }]
  abrir()
  expect(await tarjeta('Tiendas Activas')).toBe('—')
  expect(await tarjeta('Ventas Hoy')).toBe('—')
})

it('🔴 al elegir un gerente salen sus datos y sus tiendas, no «¡Ups!»', async () => {
  abrir()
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
