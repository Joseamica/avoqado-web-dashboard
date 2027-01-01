/**
 * Dos tablas que el dueño suma y no le daban:
 *  - hz:52f90cc6:D2 · «Formas de pago»: el Total no era la suma de sus renglones (ni en pantalla ni en el CSV).
 *  - hz:52f90cc6:D3 · Saldo Disponible: el desglose por tipo de tarjeta deja fuera, a propósito, lo que no trae tipo; ahora lo dice.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  rutas: [] as Array<[RegExp, unknown]>,
  venue: {
    id: 'v1',
    name: 'Mi negocio',
    slug: 'mi-negocio',
    role: 'OWNER',
    timezone: 'America/Mexico_City',
    currency: 'MXN',
    modules: [],
    features: [],
  },
  t: (k: string, o?: unknown) => (k === 'breakdown.uncosted' || k === 'hero.inTransit' ? `${k} ${JSON.stringify(o)}` : k),
}))
vi.mock('@/api', () => {
  const get = async (url: string) => ({ data: red.rutas.find(([patron]) => patron.test(url))?.[1] ?? { success: true, data: [] } })
  const cliente = { get, post: get, interceptors: { request: { use() {} }, response: { use() {} } } }
  return {
    default: cliente,
    publicApi: cliente,
    getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }),
    subscribeToConnection: () => () => {},
  }
})
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    activeVenue: red.venue,
    allVenues: [red.venue],
    user: { role: 'OWNER' },
    checkFeatureAccess: () => true,
    checkModuleAccess: () => true,
  }),
}))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', venue: red.venue, fullBasePath: '/venues/mi-negocio' }),
}))
vi.mock('@/hooks/use-access', async original => ({
  ...(await original<typeof import('@/hooks/use-access')>()),
  useAccess: () => ({
    role: 'OWNER',
    can: () => true,
    canAny: () => true,
    canAll: () => true,
    getDataScope: () => 'venue',
    isLoading: false,
  }),
}))
vi.mock('@/components/billing/FeatureGate', () => ({ FeatureGate: ({ children }: { children: ReactNode }) => <>{children}</> }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))

import AvailableBalance from '@/pages/AvailableBalance/AvailableBalance'
import PaymentMethods from '@/pages/Reports/PaymentMethods'

const pintar = (pantalla: ReactNode, rutas: Array<[RegExp, unknown]>) => {
  red.rutas = rutas
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{pantalla}</MemoryRouter>
    </QueryClientProvider>,
  )
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
// jsdom no trae `Blob.text()`.
const leer = (b: Blob) =>
  new Promise<string>(listo => {
    const r = new FileReader()
    r.onload = () => listo(r.result as string)
    r.readAsText(b)
  })
const celdas = (renglon: HTMLElement) =>
  within(renglon)
    .getAllByRole('cell')
    .map(c => c.textContent)

describe('Formas de pago (D2)', () => {
  // Los números de un negocio de prueba el 30-dic: `summary` ya trae restada la comisión y no cuenta las devoluciones.
  const REPORTE: Array<[RegExp, unknown]> = [
    [
      /sales-summary/,
      {
        data: {
          dateRange: {},
          summary: { refunds: 239.9, tips: -19.98, platformFees: 9.86, totalCollected: 100.14, transactionCount: 5 },
          byPaymentMethodDetailed: [
            { bucket: 'CARD', amount: 110, count: 8, percentage: 100, tips: -19.98, refunds: 259.88, platformFees: 9.86, subBuckets: [] },
          ],
        },
      },
    ],
  ]

  it('el Total repite su único renglón, y una propina devuelta no se esconde', async () => {
    pintar(<PaymentMethods />, REPORTE)
    await screen.findByText('paymentMethods.totals.label')
    const [, tarjeta, total] = screen.getAllByRole('row')
    expect(celdas(tarjeta).slice(1, 6)).toEqual(['8', '$110.00', '-$19.98', '−$259.88', '−$9.86'])
    expect(celdas(total).slice(1, 6)).toEqual(celdas(tarjeta).slice(1, 6))
  })

  it('el CSV dice lo mismo que la pantalla', async () => {
    let archivo: Blob | undefined
    URL.createObjectURL = vi.fn(b => ((archivo = b as Blob), 'blob:x'))
    URL.revokeObjectURL = vi.fn()
    pintar(<PaymentMethods />, REPORTE)
    await screen.findByText('paymentMethods.totals.label')
    fireEvent.click(screen.getAllByRole('button').find(b => b.querySelector('.lucide-download'))!)
    const [, tarjeta, total] = (await leer(archivo!)).split('\n').map(r => r.split(',').slice(1, 6))
    expect(total).toEqual(tarjeta)
  })
})

describe('Saldo Disponible · desglose por tipo de tarjeta (D3)', () => {
  const saldo = (extra: object): Array<[RegExp, unknown]> => [
    [
      /available-balance\/by-card-type/,
      {
        data: [
          {
            cardType: 'DEBIT',
            transactionCount: 7,
            totalSales: 10,
            fees: 1,
            netAmount: 9,
            settledAmount: 9,
            pendingAmount: 0,
            baseSales: 10,
            tips: 0,
            settlementDays: 1,
          },
        ],
      },
    ],
    [
      /available-balance\/settlement-week/,
      { data: { weekStart: '2026-12-28', weekEnd: '2027-01-03', days: [], weekTotal: { gross: 0, fees: 0, net: 0, transactionCount: 0 } } },
    ],
    [/available-balance\/(timeline|settlement-calendar)/, { data: [] }],
    [
      /available-balance$/,
      {
        data: {
          totalSales: 0,
          totalFees: 0,
          availableNow: 0,
          pendingSettlement: 0,
          estimatedNextSettlement: { date: null, amount: 0 },
          ...extra,
        },
      },
    ],
    [/cash-closeouts\/expected/, { data: { needsCloseout: false, daysSinceLastCloseout: 0, hasCloseouts: false, expectedAmount: 0 } }],
  ]

  it('dice cuántos cobros sin tipo de tarjeta no trae y por cuánto, en «Todos» y en «Tarjetas»', async () => {
    pintar(<AvailableBalance />, saldo({ uncostedCount: 3, uncostedAmount: 1250 }))
    const nota = 'breakdown.uncosted {"count":3,"amount":"$1,250.00"}'
    await screen.findByText(nota)
    fireEvent.click(await screen.findByRole('button', { name: /tabs\.cards/ }))
    expect(screen.getByText(nota)).toBeTruthy()
  })

  it.each([
    ['si no falta nada', { uncostedCount: 0, uncostedAmount: 0 }],
    ['si el servidor no lo manda', {}],
  ])('%s, no sale', async (_caso, extra) => {
    pintar(<AvailableBalance />, saldo(extra))
    await waitFor(() => expect(screen.getByText('breakdown.title')).toBeTruthy())
    expect(screen.queryByText(/breakdown\.uncosted/)).toBeNull()
  })

  // hz:52f90cc6:D9: «Tarjetas» sumaba el desglose, que no trae los pagos en línea: su dinero en camino desaparecía.
  it('«Tarjetas» enseña el mismo dinero en camino que «Todo» y cuenta también los pagos en línea; «Efectivo» sólo lo suyo', async () => {
    const rutas = saldo({ availableNow: 59, pendingSettlement: 1250, uncostedCount: 3, uncostedAmount: 1250 })
    const tarjeta = (rutas[0][1] as { data: object[] }).data[0]
    rutas[0][1] = { data: [tarjeta, { ...tarjeta, cardType: 'CASH', transactionCount: 2, settledAmount: 50, netAmount: 50, fees: 0 }] }
    pintar(<AvailableBalance />, rutas)

    const pestana = (nombre: string) => screen.getByRole('button', { name: new RegExp(`tabs\\.${nombre}`) })
    await waitFor(() => expect(pestana('all').textContent).toContain('12'))
    expect(pestana('cards').textContent).toContain('10')
    expect(pestana('cash').textContent).toContain('2')
    const enCamino = () => screen.queryAllByText('hero.inTransit {"amount":"$1,250.00"}').length
    expect(enCamino()).toBe(1)

    fireEvent.click(pestana('cards'))
    expect(enCamino()).toBe(1)

    fireEvent.click(pestana('cash'))
    expect(enCamino()).toBe(0)
    expect(screen.getByText('$50.00')).toBeTruthy()
  })
})
