/**
 * hz:1764cda1:D2: un periodo que trae la devolución y no su cobro tiene la comisión en NEGATIVO (regresó). «Formas de pago» y la línea de
 * tiempo la escondían («—») y el desglose por tipo de tarjeta la pintaba con dos signos («--$3.00»). Devuelta suma («+$3.00»); cobrada resta.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const red = vi.hoisted(() => ({
  respuesta: {} as unknown,
  venue: { id: 'v1', name: 'Mi negocio', slug: 'mi-negocio', role: 'OWNER', timezone: 'America/Mexico_City', currency: 'MXN', features: [] },
  t: (k: string) => k,
}))
vi.mock('@/api', () => {
  const cliente = { get: async () => ({ data: red.respuesta }), interceptors: { request: { use() {} }, response: { use() {} } } }
  return { default: cliente, publicApi: cliente, getConnectionStatus: () => ({ isOnline: true, isServerReachable: true }), subscribeToConnection: () => () => {} }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: red.venue, allVenues: [red.venue], user: { role: 'OWNER' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venueSlug: 'mi-negocio', venue: red.venue, fullBasePath: '/venues/mi-negocio' }) }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('react-i18next', async original => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: red.t, i18n: { language: 'es' } }),
}))

import { CardTypeBreakdownStrip } from '@/pages/AvailableBalance/CardTypeBreakdownStrip'
import { SettlementTimelineTable } from '@/pages/AvailableBalance/SettlementTimelineTable'
import PaymentMethods from '@/pages/Reports/PaymentMethods'
import { Currency } from '@/utils/currency'

const pintar = (pantalla: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{pantalla as ReactElement}</MemoryRouter>
    </QueryClientProvider>,
  )
afterEach(cleanup)
const celdas = (renglon: HTMLElement) => within(renglon).getAllByRole('cell').map(c => c.textContent)

const CASOS: [string, number, string][] = [
  ['devuelta', -3, '+$3.00'],
  ['cobrada', 3, '−$3.00'],
  ['ninguna', 0, '—'],
  ['un residuo de sumar decimales', -0.0000001, '—'],
]

describe.each(CASOS)('comisión %s (%d)', (_caso, comision, texto) => {
  it('Formas de pago: el método, su tipo de tarjeta y el total', async () => {
    red.respuesta = {
      data: {
        dateRange: {},
        summary: { refunds: 100, tips: 0, platformFees: comision, totalCollected: -100, transactionCount: 1 },
        byPaymentMethodDetailed: [
          {
            bucket: 'CARD',
            amount: -100,
            count: 1,
            percentage: 100,
            tips: 0,
            refunds: 100,
            platformFees: comision,
            subBuckets: [{ type: 'CREDIT', amount: -100, count: 1, percentage: 100, platformFees: comision }],
          },
        ],
      },
    }
    pintar(<PaymentMethods />)
    fireEvent.click((await screen.findByText('paymentMethods.methods.CARD', { selector: 'td span' })).closest('tr')!)
    const [, metodo, tipo, total] = screen.getAllByRole('row')
    expect([metodo, tipo, total].map(r => celdas(r)[5])).toEqual([texto, texto, texto])
    expect(celdas(metodo)[4]).toBe('−$100.00') // Reembolsos, con el mismo signo que la comisión cobrada
  })

  it('Saldo Disponible · desglose por tipo de tarjeta: el renglón y el total', () => {
    pintar(
      <CardTypeBreakdownStrip
        items={[{ cardType: 'CREDIT', baseSales: -100, tips: 0, netAmount: -97, fees: comision, transactionCount: 1, settlementDays: 1 }]}
        formatCurrency={Currency}
        cardTypeLabel={k => k}
      />,
    )
    const [, renglon, total] = screen.getAllByRole('row')
    expect([celdas(renglon)[3], celdas(total)[3]]).toEqual([texto, texto])
  })

  it('Saldo Disponible · línea de tiempo: en computadora y en celular', () => {
    pintar(
      <SettlementTimelineTable
        data={[
          {
            date: new Date().toISOString(),
            cardType: 'CREDIT',
            transactionCount: 1,
            grossAmount: -100,
            fees: comision,
            netAmount: -97,
            settlementStatus: 'PENDING',
            estimatedSettlementDate: null,
          } as never,
        ]}
        formatCurrency={Currency}
        cardTypeLabel={k => k}
      />,
    )
    const veces = screen.queryAllByText((_, el) => el?.tagName === 'SPAN' && (el.textContent ?? '').endsWith(texto) && el.children.length === 0)
    // «—» también es la fecha sin estimar, y en celular una comisión en cero no se escribe.
    expect(veces).toHaveLength(texto === '—' ? 3 : 2)
  })
})
