/**
 * «Ventas por artículo → Mostrar por: Marca» (hz:5fad4f26:D18). Cada renglón es el subtotal de una marca, con «Sin marca» para lo
 * que no tiene. Si por centavos los renglones (como se ven) no suman el total, la diferencia sale en «Ajuste de redondeo».
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SalesByItemResponse } from '@/services/reports/salesByItem.service'

const m = vi.hoisted(() => ({
  respuesta: null as unknown,
  pendiente: null as Promise<unknown> | null,
  client: null as unknown as import('@tanstack/react-query').QueryClient,
}))

const pedidos = vi.hoisted(() => [] as Array<Record<string, unknown>>)
vi.mock('@/services/reports/salesByItem.service', () => ({
  fetchSalesByItem: (f: Record<string, unknown>) => {
    pedidos.push(f)
    return m.pendiente ?? Promise.resolve(m.respuesta)
  },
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
  productId: 'p-paquete',
  productName: 'Paquete 3 flautas',
  productSku: null,
  categoryName: 'Paquetes',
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

const marca = (productName: string, grossSales: number, itemsSold = 1) =>
  renglon({ productId: null, productName, categoryName: null, itemsSold, unitsSold: itemsSold, grossSales, netSales: grossSales })

describe('Ventas por artículo — Mostrar por: Marca', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    m.pendiente = null
    pedidos.length = 0
    // El localStorage de las pruebas es un simulacro (src/test/setup.ts): «Mostrar por: Marca» guardado.
    vi.mocked(localStorage.getItem).mockImplementation(k =>
      k === 'avoqado:salesByItem:preferences' ? JSON.stringify({ groupBy: 'brand' }) : null,
    )
  })

  it('pide groupBy=brand y enseña un renglón por marca con «Sin marca» y la columna «Marca»', async () => {
    m.respuesta = respuesta([marca('Sabritas', 800, 30), marca('Peñafiel', 300, 10), marca('Sin marca', 150, 5)], {
      itemsSold: 45,
      unitsSold: 45,
      grossSales: 1250,
      discounts: 0,
      netSales: 1250,
    })
    montar()
    expect(await screen.findByText('Sabritas')).toBeInTheDocument()
    expect(screen.getByText('Peñafiel')).toBeInTheDocument()
    expect(screen.getByText('Sin marca')).toBeInTheDocument()
    expect(pedidos[0]).toMatchObject({ groupBy: 'brand' })
    expect(screen.getAllByText('Marca').length).toBeGreaterThan(0)
    expect(screen.queryByText('Ajuste de redondeo')).not.toBeInTheDocument()
  })

  it('🔴 si por centavos los renglones no suman el total, sale «Ajuste de redondeo»', async () => {
    m.respuesta = respuesta([marca('Bimbo', 1.005), marca('Marinela', 1.005)], {
      itemsSold: 2,
      unitsSold: 2,
      grossSales: 2.01,
      discounts: 0,
      netSales: 2.01,
    })
    montar()
    const ajuste = await screen.findByText('Ajuste de redondeo')
    expect(within(ajuste.closest('tr') as HTMLElement).getByText(/-\$0\.01|\$-0\.01|−\$0\.01/)).toBeInTheDocument()
  })
})
