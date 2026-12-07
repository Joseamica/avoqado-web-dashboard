/**
 * «Ventas por categoría» con costo, ganancia y margen (hz:5fad4f26:D19).
 *
 * 🔴 Lo que protege:
 *  1. Sin `costIncluded` (la persona no ve el inventario, o un SERVIDOR viejo) la tabla y el CSV son los de siempre.
 *  2. Con costo: tres columnas al final, el margen es ganancia / ventas netas, lo estimado y los artículos sin costo se avisan, y un
 *     grupo sin ningún costo dice «Sin costo» con «—», nunca $0 con 100 % de margen.
 *  3. Con áreas, el subtotal del área suma el costo y la ganancia de sus categorías, y es «Sin costo» sólo si ninguna tiene.
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategorySalesMetrics, SalesByCategoryResponse } from '@/services/reports/salesByCategory.service'
import { agruparPorArea, csvDeVentasPorCategoria, margen } from '../salesByCategoryAreas'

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

const cat = (categoryName: string, netSales: number, over: Partial<CategorySalesMetrics> = {}): CategorySalesMetrics => ({
  categoryName,
  itemsSold: 10,
  unitsSold: 10,
  grossSales: netSales,
  discounts: 0,
  netSales,
  ...over,
})

/** Una categoría con costo, como la manda el SERVIDOR con `costIncluded`. */
const conCosto = (
  categoryName: string,
  netSales: number,
  cost: number | null,
  over: Partial<CategorySalesMetrics> = {},
): CategorySalesMetrics =>
  cat(categoryName, netSales, {
    cost,
    estimatedCost: 0,
    itemsWithoutCost: cost === null ? 10 : 0,
    grossProfit: cost === null ? null : Math.round((netSales - cost) * 100) / 100,
    ...over,
  })

function respuesta(categories: CategorySalesMetrics[], costIncluded: boolean): SalesByCategoryResponse {
  const suma = (campo: 'itemsSold' | 'unitsSold' | 'grossSales' | 'discounts' | 'netSales') => categories.reduce((s, c) => s + c[campo], 0)
  const conCostoReal = categories.filter(c => c.cost !== null && c.cost !== undefined)
  return {
    dateRange: { startDate: '2026-11-24T06:00:00.000Z', endDate: '2026-12-01T05:59:59.999Z' },
    reportType: 'summary',
    categories,
    totals: {
      itemsSold: suma('itemsSold'),
      unitsSold: suma('unitsSold'),
      grossSales: suma('grossSales'),
      discounts: suma('discounts'),
      netSales: suma('netSales'),
      ...(costIncluded
        ? {
            cost: conCostoReal.reduce((s, c) => s + (c.cost ?? 0), 0),
            estimatedCost: categories.reduce((s, c) => s + (c.estimatedCost ?? 0), 0),
            itemsWithoutCost: categories.reduce((s, c) => s + (c.itemsWithoutCost ?? 0), 0),
            grossProfit: conCostoReal.reduce((s, c) => s + (c.grossProfit ?? 0), 0),
          }
        : {}),
    },
    ...(costIncluded ? { costIncluded: true as const } : {}),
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

/** Las celdas de texto de un renglón del cuerpo, por el nombre de su primera celda. */
async function renglon(nombre: string): Promise<string[]> {
  const tabla = await screen.findByRole('table', undefined, { timeout: 5000 })
  const tr = within(tabla.querySelector('tbody') as HTMLElement)
    .getAllByRole('row')
    .find(r => (r.querySelector('td')?.textContent ?? '').trim() === nombre)
  if (!tr) throw new Error(`sin renglón ${nombre}`)
  return [...tr.querySelectorAll('td')].map(td => (td.textContent ?? '').trim())
}

const ENCABEZADOS = {
  categoria: 'Categoría',
  articulos: 'Artículos vendidos',
  unidades: 'Unidades vendidas',
  brutas: 'Ventas brutas',
  descuentos: 'Descuentos',
  participacion: '% de ventas',
  total: 'Total',
  area: 'Área',
  sinArea: 'Sin área',
  subtotal: 'Subtotal',
  ajuste: 'Ajuste por redondeo',
  costo: 'Costo',
  ganancia: 'Ganancia',
  margen: 'Margen',
  sinCosto: 'Sin costo',
}
const POR_VENTAS = { field: 'grossSales' as const, direction: 'desc' as const }

describe('Ventas por categoría — costo, ganancia y margen', { timeout: 20_000 }, () => {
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

  it('sin `costIncluded` la tabla es la de siempre: ni columnas ni resumen de ganancia', async () => {
    m.respuesta = respuesta([cat('BIZCOCHERO', 600), cat('FRANCESERO', 240)], false)
    montar()
    expect(await renglon('BIZCOCHERO')).toHaveLength(6)
    expect(screen.queryByText('Ganancia')).not.toBeInTheDocument()
    expect(document.querySelector('[data-resumen-ganancia]')).toBeNull()
  })

  it('con costo: costo, ganancia y margen por categoría, y «Sin costo» con «—» donde no hay', async () => {
    m.respuesta = respuesta([conCosto('BIZCOCHERO', 600, 210), conCosto('FRANCESERO', 240, 96), conCosto('PASTELERÍA', 300, null)], true)
    montar()
    const bizcochero = await renglon('BIZCOCHERO')
    expect(bizcochero).toHaveLength(9)
    expect(bizcochero.slice(6)).toEqual(['$210.00', '$390.00', '65.0%'])
    expect((await renglon('PASTELERÍA')).slice(6)).toEqual(['Sin costo', '—', '—'])
    // El pie: costo de lo que tiene costo y su ganancia; el margen contra TODAS las ventas netas (la pastelería sin costo pesa).
    const pie = [...(document.querySelector('tfoot tr') as HTMLElement).querySelectorAll('td')].map(td => td.textContent?.trim())
    expect(pie.slice(6)).toEqual(['$306.0010 artículos sin costo', '$534.00', '46.8%'])
    expect(screen.getByText(/10 artículos no tienen costo/)).toBeInTheDocument()
  })

  it('lo estimado y los artículos sin costo se avisan debajo del costo del renglón', async () => {
    m.respuesta = respuesta([conCosto('BIZCOCHERO', 600, 210, { estimatedCost: 60, itemsWithoutCost: 2 })], true)
    montar()
    await renglon('BIZCOCHERO')
    expect(document.querySelector('tbody [data-costo-estimado]')?.textContent).toBe('$60.00 estimado')
    expect(document.querySelector('tbody [data-sin-costo]')?.textContent).toBe('2 artículos sin costo')
    expect(document.querySelector('[data-aviso-costo]')?.textContent).toContain('$60.00 del costo es estimado')
  })

  it('el margen es «—» sin costo o sin ventas netas, nunca 100 % inventado', () => {
    expect(margen({ grossProfit: null, netSales: 300 })).toBeNull()
    expect(margen({ grossProfit: 0, netSales: 0 })).toBeNull()
    expect(margen({ grossProfit: 25, netSales: 100 })).toBe(25)
  })

  it('con áreas: el subtotal suma costo y ganancia de sus categorías y es «Sin costo» sólo si ninguna tiene', () => {
    const categorias = [
      conCosto('BIZCOCHERO', 600, 210, { reportArea: 'Panadería' }),
      conCosto('FRANCESERO', 240, null, { reportArea: 'Panadería' }),
      conCosto('PASTELERÍA', 300, null, { reportArea: 'Pastelería' }),
    ]
    const grupos = agruparPorArea(categorias, POR_VENTAS)
    const panaderia = grupos.find(g => g.area === 'Panadería')!.subtotal
    expect([panaderia.cost, panaderia.grossProfit, panaderia.itemsWithoutCost]).toEqual([210, 390, 10])
    const pasteleria = grupos.find(g => g.area === 'Pastelería')!.subtotal
    expect([pasteleria.cost, pasteleria.grossProfit]).toEqual([null, null])
  })

  it('el CSV agrega Costo, Ganancia y Margen AL FINAL; sin costo, el de siempre', () => {
    const categorias = [conCosto('BIZCOCHERO', 600, 210), conCosto('PASTELERÍA', 300, null)]
    const lineas = csvDeVentasPorCategoria(categorias, respuesta(categorias, true).totals, POR_VENTAS, ENCABEZADOS).split('\n')
    expect(lineas[0]).toBe(
      '﻿"Categoría","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos","% de ventas","Costo","Ganancia","Margen"',
    )
    expect(lineas[1]).toBe('"BIZCOCHERO","10","10","600.00","0.00","66.7%","210.00","390.00","65.0%"')
    expect(lineas[2]).toBe('"PASTELERÍA","10","10","300.00","0.00","33.3%","Sin costo","",""')
    expect(lineas[3]).toBe('"Total","20","20","900.00","0.00","100%","210.00","390.00","43.3%"')

    const sinCosto = [cat('BIZCOCHERO', 600)]
    const deSiempre = csvDeVentasPorCategoria(sinCosto, respuesta(sinCosto, false).totals, POR_VENTAS, ENCABEZADOS).split('\n')
    expect(deSiempre[0]).toBe('﻿"Categoría","Artículos vendidos","Unidades vendidas","Ventas brutas","Descuentos","% de ventas"')
  })
})
