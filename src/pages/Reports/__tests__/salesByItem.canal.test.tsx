/**
 * «Ventas por artículo → Mostrar por: Canal» (hz:5fad4f26:D21). El SERVIDOR manda la clave del canal (la misma del Resumen de
 * ventas) y el panel la nombra en su idioma: en inglés no sale «Mostrador».
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SalesByItemResponse } from '@/services/reports/salesByItem.service'

const m = vi.hoisted(() => ({
  respuesta: null as unknown,
  pendiente: null as Promise<unknown> | null,
  client: null as unknown as import('@tanstack/react-query').QueryClient,
}))

vi.mock('@/services/reports/salesByItem.service', () => ({
  fetchSalesByItem: () => m.pendiente ?? Promise.resolve(m.respuesta),
  salesByItemKeys: { all: ['salesByItem'], report: (f: unknown) => ['salesByItem', 'report', f] },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/components/billing/FeatureGate', () => ({
  FeatureGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('../components/SalesByItemChart', () => ({ SalesByItemChart: () => null }))

import SalesByItem from '../SalesByItem'

const renglon = (over: Partial<SalesByItemResponse['items'][number]> = {}) => ({
  productId: null as string | null,
  productName: 'Mostrador',
  productSku: null,
  categoryName: null,
  unit: 'c/u',
  itemsSold: 5,
  unitsSold: 5,
  grossSales: 500,
  discounts: 0,
  netSales: 500,
  ...over,
})

function respuesta(items: SalesByItemResponse['items'], totals: SalesByItemResponse['totals']): SalesByItemResponse {
  return {
    dateRange: { startDate: '2026-11-14T06:00:00.000Z', endDate: '2026-11-21T05:59:59.999Z' },
    reportType: 'summary',
    items,
    totals,
  }
}

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  m.client = client
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SalesByItem />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Ventas por artículo — «Mostrar por: Canal»', () => {
  beforeEach(() => {
    m.pendiente = null
    localStorage.clear()
    localStorage.setItem('avoqado:salesByItem:preferences', JSON.stringify({ groupBy: 'channel' }))
    m.respuesta = respuesta(
      [
        renglon({ productId: null, productName: 'Mesas', channelKey: 'TABLES', netSales: 100, grossSales: 100 }),
        renglon({ productId: null, productName: 'Mostrador', channelKey: 'COUNTER', netSales: 50, grossSales: 50 }),
      ],
      { itemsSold: 10, unitsSold: 10, grossSales: 150, discounts: 0, netSales: 150 },
    )
  })

  it('en español: el nombre del canal como en el Resumen de ventas', async () => {
    await i18n.changeLanguage('es')
    montar()
    expect(await screen.findByText('Mesas')).toBeInTheDocument()
    expect(screen.getByText('Mostrador')).toBeInTheDocument()
  })

  it('en inglés: el canal se traduce, no se queda el respaldo en español', async () => {
    await i18n.changeLanguage('en')
    montar()
    expect(await screen.findByText(i18n.t('reports:salesSummary.channels.names.COUNTER'))).toBeInTheDocument()
    expect(i18n.t('reports:salesSummary.channels.names.COUNTER')).not.toBe('Mostrador')
    expect(screen.queryByText('Mostrador')).toBeNull()
    await i18n.changeLanguage('es')
  })
})
