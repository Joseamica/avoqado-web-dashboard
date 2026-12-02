/**
 * «Ventas por categoría» — agrupado por ÁREA de reportes (hz:5fad4f26:D1, founder 1-dic-2026).
 *
 * Sin ninguna área la tabla es la de siempre (un renglón por categoría, sin renglones de área). Con áreas, cada área lleva su
 * renglón con el subtotal, sus categorías debajo y «Sin área» al final; el pie (total general) no cambia.
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategorySalesMetrics, SalesByCategoryResponse } from '@/services/reports/salesByCategory.service'

const m = vi.hoisted(() => ({ respuesta: null as unknown }))

vi.mock('@/services/reports/salesByCategory.service', () => ({
  fetchSalesByCategory: () => Promise.resolve(m.respuesta),
  salesByCategoryKeys: { all: ['salesByCategory'], report: (f: unknown) => ['salesByCategory', 'report', f] },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { timezone: 'America/Mexico_City' } }) }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))
vi.mock('../components/SalesByCategoryChart', () => ({ SalesByCategoryChart: () => null }))

import SalesByCategory from '../SalesByCategory'

const cat = (categoryName: string, grossSales: number, over: Partial<CategorySalesMetrics> = {}): CategorySalesMetrics => ({
  categoryName,
  itemsSold: 10,
  unitsSold: 12,
  grossSales,
  discounts: 0,
  netSales: grossSales,
  ...over,
})

function respuesta(categories: CategorySalesMetrics[]): SalesByCategoryResponse {
  return {
    dateRange: { startDate: '2026-11-24T06:00:00.000Z', endDate: '2026-12-01T05:59:59.999Z' },
    reportType: 'summary',
    categories,
    totals: {
      itemsSold: categories.reduce((s, c) => s + c.itemsSold, 0),
      unitsSold: categories.reduce((s, c) => s + c.unitsSold, 0),
      grossSales: categories.reduce((s, c) => s + c.grossSales, 0),
      discounts: categories.reduce((s, c) => s + c.discounts, 0),
      netSales: categories.reduce((s, c) => s + c.netSales, 0),
    },
  }
}

function montar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SalesByCategory />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** El texto de la primera celda de cada renglón del cuerpo de la tabla, en orden. */
async function primeraColumna(): Promise<string[]> {
  const tabla = await screen.findByRole('table', undefined, { timeout: 5000 })
  const cuerpo = tabla.querySelector('tbody') as HTMLElement
  return within(cuerpo)
    .getAllByRole('row')
    .map(tr => (tr.querySelector('td')?.textContent ?? '').trim())
}

describe('Ventas por categoría — área de reportes', { timeout: 20_000 }, () => {
  beforeAll(async () => {
    await i18n.changeLanguage('es')
  })
  beforeEach(() => {
    try {
      localStorage.clear()
    } catch {
      /* sin almacenamiento */
    }
  })

  it('sin ninguna área: la tabla de siempre, un renglón por categoría y ningún renglón de área', async () => {
    m.respuesta = respuesta([cat('BIZCOCHERO', 600), cat('BEBIDAS CALIENTES', 900), cat('FRANCESERO', 240)])
    montar()

    expect(await primeraColumna()).toEqual(['BEBIDAS CALIENTES', 'BIZCOCHERO', 'FRANCESERO'])
    expect(document.querySelectorAll('[data-area-row]')).toHaveLength(0)
    expect(screen.queryByText('Sin área')).not.toBeInTheDocument()
  })

  it('aunque el servidor mande el campo en null en todas, sigue siendo la tabla de siempre', async () => {
    m.respuesta = respuesta([cat('BIZCOCHERO', 600, { reportArea: null }), cat('BEBIDAS CALIENTES', 900, { reportArea: null })])
    montar()

    expect(await primeraColumna()).toEqual(['BEBIDAS CALIENTES', 'BIZCOCHERO'])
    expect(document.querySelectorAll('[data-area-row]')).toHaveLength(0)
  })

  it('con áreas: cada área con su subtotal, sus categorías debajo y «Sin área» al final', async () => {
    m.respuesta = respuesta([
      cat('BIZCOCHERO', 600, { reportArea: 'Panadería', itemsSold: 10, unitsSold: 30 }),
      cat('BEBIDAS CALIENTES', 900, { reportArea: 'Cafetería', itemsSold: 20, unitsSold: 25 }),
      cat('SOUVENIRS', 100, { reportArea: null, itemsSold: 2, unitsSold: 2 }),
      cat('FRANCESERO', 240, { reportArea: 'Panadería', itemsSold: 5, unitsSold: 12 }),
    ])
    montar()

    expect(await primeraColumna()).toEqual([
      'Cafetería1 categoría',
      'BEBIDAS CALIENTES',
      'Panadería2 categorías',
      'BIZCOCHERO',
      'FRANCESERO',
      'Sin área1 categoría',
      'SOUVENIRS',
    ])

    const areas = [...document.querySelectorAll('[data-area-row]')] as HTMLElement[]
    expect(areas).toHaveLength(3)
    // Panadería = BIZCOCHERO + FRANCESERO: 15 artículos, 42 unidades, $840.
    const panaderia = areas[1]
    expect(within(panaderia).getByText('15')).toBeInTheDocument()
    expect(within(panaderia).getByText('42')).toBeInTheDocument()
    expect(panaderia.textContent).toContain('840')
  })

  it('con áreas el total general del pie es el mismo', async () => {
    m.respuesta = respuesta([
      cat('BIZCOCHERO', 600, { reportArea: 'Panadería', itemsSold: 10, unitsSold: 30 }),
      cat('BEBIDAS CALIENTES', 900, { reportArea: 'Cafetería', itemsSold: 20, unitsSold: 25 }),
    ])
    montar()

    const tabla = await screen.findByRole('table', undefined, { timeout: 5000 })
    const pie = tabla.querySelector('tfoot') as HTMLElement
    expect(within(pie).getByText('Total')).toBeInTheDocument()
    expect(within(pie).getByText('30')).toBeInTheDocument()
    expect(within(pie).getByText('55')).toBeInTheDocument()
    expect(pie.textContent).toContain('1,500')
  })
})
