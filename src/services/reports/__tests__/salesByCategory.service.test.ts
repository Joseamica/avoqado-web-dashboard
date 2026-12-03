/**
 * «Ventas por categoría» y el área de reportes (hz:5fad4f26:D1, auditoría r3): esta pantalla es la ÚNICA que pide las áreas al
 * endpoint que comparte con «Ventas por artículo», y si el servidor no pudo leerlas conserva su marca para avisarlo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getMock = vi.fn()
vi.mock('@/api', () => ({ default: { get: (...args: unknown[]) => getMock(...args) } }))

import { fetchSalesByCategory } from '@/services/reports/salesByCategory.service'

const RANGO = { venueId: 'v1', startDate: '2026-11-01T06:00:00.000Z', endDate: '2026-12-01T05:59:59.999Z' }
const TOTALES = { itemsSold: 1, unitsSold: 1, grossSales: 600, discounts: 0, netSales: 600 }
const delServidor = (extra: Record<string, unknown> = {}) => ({
  data: {
    success: true,
    data: {
      dateRange: { startDate: RANGO.startDate, endDate: RANGO.endDate },
      reportType: 'summary',
      items: [{ productName: 'BIZCOCHERO', ...TOTALES, reportArea: 'Panadería' }],
      totals: TOTALES,
      ...extra,
    },
  },
})

describe('fetchSalesByCategory', () => {
  beforeEach(() => getMock.mockReset())

  it('🔴 pide las áreas de reportes: agrupa por categoría y manda `includeReportAreas`', async () => {
    getMock.mockResolvedValueOnce(delServidor())

    const reporte = await fetchSalesByCategory(RANGO)

    const [ruta, opciones] = getMock.mock.calls[0]
    expect(ruta).toBe('/api/v1/dashboard/reports/sales-by-item')
    expect(opciones.params).toMatchObject({ groupBy: 'category', includeReportAreas: true })
    expect(reporte.categories).toEqual([{ categoryName: 'BIZCOCHERO', ...TOTALES, reportArea: 'Panadería' }])
    expect(reporte).not.toHaveProperty('reportAreasUnavailable')
  })

  it('🔴 conserva la marca de que el servidor no pudo leer las áreas', async () => {
    getMock.mockResolvedValueOnce(delServidor({ reportAreasUnavailable: true }))

    const reporte = await fetchSalesByCategory(RANGO)

    expect(reporte.reportAreasUnavailable).toBe(true)
    expect(reporte.totals).toEqual(TOTALES) // las ventas que sí llegaron siguen
  })
})
