/**
 * «Ventas por categoría» con costo, ganancia y margen (hz:5fad4f26:D19).
 *
 * 🔴 Lo que protege:
 *  1. Sin `costIncluded` (la persona no ve el inventario, o un SERVIDOR viejo) la tabla y el CSV son los de siempre.
 *  2. Con costo: tres columnas al final, el margen es ganancia / ventas netas, lo estimado y los productos sin costo se avisan, y un
 *     grupo sin ningún costo dice «Sin costo» con «—», nunca $0 con 100 % de margen.
 *  3. Con áreas, el subtotal del área suma el costo y la ganancia de sus categorías, y es «Sin costo» sólo si ninguna tiene.
 *  4. Lo vendido sin costo no entra a la ganancia ni al margen, con la MISMA regla en renglón, subtotal y total (Codex D19 #9).
 *  5. «Margen» ordena, y lo desconocido («Sin costo», «—») va al final en los dos sentidos (Codex D19 #11).
 *  6. El CSV lleva «Costo estimado» y «Productos sin costo» (Codex D19 #10).
 */
import i18n from '@/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CategorySalesMetrics, SalesByCategoryResponse } from '@/services/reports/salesByCategory.service'
import { agruparPorArea, ajusteDeRedondeo, csvDeVentasPorCategoria, margen, ordenarCategorias } from '../salesByCategoryAreas'

const m = vi.hoisted(() => ({ respuesta: null as unknown, veCostos: true }))

vi.mock('@/services/reports/salesByCategory.service', () => ({
  fetchSalesByCategory: () => Promise.resolve(m.respuesta),
  salesByCategoryKeys: { all: ['salesByCategory'], report: (f: unknown) => ['salesByCategory', 'report', f] },
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-ver-costos', () => ({ useVerCostos: () => m.veCostos }))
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
    netSalesWithCost: cost === null ? 0 : netSales,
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
            netSalesWithCost: categories.reduce((s, c) => s + (c.netSalesWithCost ?? 0), 0),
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
  articulos: 'Productos vendidos',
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
  costoEstimado: 'Costo estimado',
  articulosSinCosto: 'Productos sin costo',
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

  it('🔴 un reporte guardado con costos no los enseña si a la persona ya le quitaron la casilla (hz:e255fb63:D1)', async () => {
    m.veCostos = false
    m.respuesta = respuesta([conCosto('BIZCOCHERO', 600, 210)], true)
    montar()
    expect(await renglon('BIZCOCHERO')).toHaveLength(6)
    expect(document.querySelector('[data-resumen-ganancia]')).toBeNull()
    m.veCostos = true
  })

  it('con costo: costo, ganancia y margen por categoría, y «Sin costo» con «—» donde no hay', async () => {
    m.respuesta = respuesta([conCosto('BIZCOCHERO', 600, 210), conCosto('FRANCESERO', 240, 96), conCosto('PASTELERÍA', 300, null)], true)
    montar()
    const bizcochero = await renglon('BIZCOCHERO')
    expect(bizcochero).toHaveLength(9)
    expect(bizcochero.slice(6)).toEqual(['$210.00', '$390.00', '65.0%'])
    expect((await renglon('PASTELERÍA')).slice(6)).toEqual(['Sin costo', '—', '—'])
    // El pie: costo de lo que tiene costo y su ganancia; el margen contra las ventas de lo que TIENE costo (534 / 840), no contra
    // todas: la pastelería sin costo no entra, igual que en su renglón.
    const pie = [...(document.querySelector('tfoot tr') as HTMLElement).querySelectorAll('td')].map(td => td.textContent?.trim())
    expect(pie.slice(6)).toEqual(['$306.0010 productos sin costo', '$534.00', '63.6%'])
    expect(screen.getByText(/10 productos no tienen costo/)).toBeInTheDocument()
  })

  it('lo estimado y los productos sin costo se avisan debajo del costo del renglón', async () => {
    m.respuesta = respuesta([conCosto('BIZCOCHERO', 600, 210, { estimatedCost: 60, itemsWithoutCost: 2 })], true)
    montar()
    await renglon('BIZCOCHERO')
    expect(document.querySelector('tbody [data-costo-estimado]')?.textContent).toBe('$60.00 estimado')
    expect(document.querySelector('tbody [data-sin-costo]')?.textContent).toBe('2 productos sin costo')
    expect(document.querySelector('[data-aviso-costo]')?.textContent).toContain('$60.00 del costo es estimado')
  })

  it('el margen es «—» sin costo o sin ventas netas, nunca 100 % inventado', () => {
    expect(margen({ grossProfit: null, netSales: 300 })).toBeNull()
    expect(margen({ grossProfit: 0, netSales: 0 })).toBeNull()
    expect(margen({ grossProfit: 25, netSales: 100 })).toBe(25)
    // Con ventas sin costo, el margen es sobre las que sí tienen.
    expect(margen({ grossProfit: 25, netSales: 200, netSalesWithCost: 100 })).toBe(25)
  })

  it('subtotal y total con la misma regla: una sola área con Pan ($100, costo $40) y Pastel ($100, sin costo)', () => {
    const categorias = [conCosto('Pan', 100, 40, { reportArea: 'Panadería' }), conCosto('Pastel', 100, null, { reportArea: 'Panadería' })]
    const sub = agruparPorArea(categorias, POR_VENTAS)[0].subtotal
    const total = respuesta(categorias, true).totals
    expect([sub.grossProfit, margen(sub)]).toEqual([60, 60])
    expect([total.grossProfit, margen(total)]).toEqual([60, 60])
  })

  it('«Margen» ordena con la cuenta que enseña, y «Sin costo» va al final en los dos sentidos', () => {
    const categorias = [conCosto('Alto', 100, 20), conCosto('Sin', 100, null), conCosto('Pérdida', 100, 110), conCosto('Medio', 100, 50)]
    const nombres = (field: 'margin' | 'grossProfit', direction: 'asc' | 'desc') =>
      ordenarCategorias(categorias, { field, direction }).map(c => c.categoryName)
    expect(nombres('margin', 'desc')).toEqual(['Alto', 'Medio', 'Pérdida', 'Sin'])
    expect(nombres('margin', 'asc')).toEqual(['Pérdida', 'Medio', 'Alto', 'Sin'])
    expect(nombres('grossProfit', 'desc')).toEqual(['Alto', 'Medio', 'Pérdida', 'Sin'])
  })

  it('el ajuste por redondeo también cubre costo y ganancia', () => {
    const categorias = [conCosto('A', 1, 0.004), conCosto('B', 1, 0.004)]
    const totales = { ...respuesta(categorias, true).totals, cost: 0.008, grossProfit: 1.992 }
    // Cada renglón enseña $0.00 de costo y $1.00 de ganancia; el total, $0.01 y $1.99.
    expect(ajusteDeRedondeo(categorias, totales)).toMatchObject({ cost: 0.01, grossProfit: -0.01 })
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

  it('el CSV agrega Costo, Ganancia, Margen, Costo estimado y Productos sin costo AL FINAL; sin costo, el de siempre', () => {
    const categorias = [conCosto('BIZCOCHERO', 600, 210), conCosto('PASTELERÍA', 300, null)]
    const lineas = csvDeVentasPorCategoria(categorias, respuesta(categorias, true).totals, POR_VENTAS, ENCABEZADOS).split('\n')
    expect(lineas[0]).toBe(
      '﻿"Categoría","Productos vendidos","Unidades vendidas","Ventas brutas","Descuentos","% de ventas","Costo","Ganancia","Margen","Costo estimado","Productos sin costo"',
    )
    expect(lineas[1]).toBe('"BIZCOCHERO","10","10","600.00","0.00","66.7%","210.00","390.00","65.0%","0.00","0"')
    expect(lineas[2]).toBe('"PASTELERÍA","10","10","300.00","0.00","33.3%","Sin costo","","","","10"')
    expect(lineas[3]).toBe('"Total","20","20","900.00","0.00","100%","210.00","390.00","65.0%","0.00","10"')

    // Le quitaron «Ver costos» con el reporte abierto (hz:e255fb63:D1, Codex panel r2 #1): el archivo sale sin ellos.
    const quitado = csvDeVentasPorCategoria(categorias, respuesta(categorias, true).totals, POR_VENTAS, ENCABEZADOS, false)
    expect(quitado).not.toMatch(/Costo|210|390|65\.0/)
    expect(quitado.split('\n')[1]).toBe('"BIZCOCHERO","10","10","600.00","0.00","66.7%"')

    const sinCosto = [cat('BIZCOCHERO', 600)]
    const deSiempre = csvDeVentasPorCategoria(sinCosto, respuesta(sinCosto, false).totals, POR_VENTAS, ENCABEZADOS).split('\n')
    expect(deSiempre[0]).toBe('﻿"Categoría","Productos vendidos","Unidades vendidas","Ventas brutas","Descuentos","% de ventas"')
  })
})
