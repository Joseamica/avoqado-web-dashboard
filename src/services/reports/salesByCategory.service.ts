/**
 * Sales by Category Report Service
 *
 * API client for the Sales by Category dashboard report.
 *
 * There is no dedicated backend endpoint: this report reuses the
 * /api/v1/dashboard/reports/sales-by-item endpoint with `groupBy=category`
 * forced. The endpoint already aggregates OrderItems by category (using the
 * denormalized `categoryName`, falling back to the linked MenuCategory name),
 * so each returned "item" is actually one category. We remap the raw response
 * into a category-shaped payload so the page never has to know about the
 * underlying item endpoint.
 */

import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'

// ============================================================
// Types
// ============================================================

export type ReportType = 'summary' | 'hours' | 'days' | 'weeks' | 'months' | 'hourlySum' | 'dailySum'

/**
 * Costo de lo vendido (hz:5fad4f26:D19). El SERVIDOR sólo lo manda a quien puede ver el inventario (`costIncluded`).
 *   · `cost`: real + estimado; `null` = ningún artículo del grupo tiene costo («Sin costo», no $0 con 100 % de margen).
 *   · `estimatedCost`: la parte estimada con el costo de HOY de la receta o del producto.
 *   · `itemsWithoutCost`: artículos sin ningún costo; sus ventas no entran a la ganancia ni al margen.
 *   · `netSalesWithCost`: ventas netas de los artículos CON costo.
 *   · `grossProfit`: `netSalesWithCost` − costo (`null` sin costo). El margen es ganancia / `netSalesWithCost`.
 */
export interface CostoDeLoVendido {
  cost?: number | null
  estimatedCost?: number
  itemsWithoutCost?: number
  /** Venta neta de los artículos CON costo: la base de la ganancia y del margen (lo vendido sin costo no cuenta como ganancia). */
  netSalesWithCost?: number
  grossProfit?: number | null
}

export interface CategorySalesMetrics extends CostoDeLoVendido {
  categoryName: string
  itemsSold: number
  unitsSold: number
  grossSales: number
  discounts: number
  netSales: number
  /**
   * Área de reportes de la categoría (hz:5fad4f26:D1). El servidor sólo la manda si ALGUNA categoría del negocio tiene área
   * (`null` = esta no tiene). Sin áreas el campo no viene y el reporte se pinta como siempre.
   */
  reportArea?: string | null
}

export interface TimePeriodCategoryMetrics {
  period: string
  periodLabel?: string
  grossSales: number
  itemsSold: number
}

export interface SalesByCategoryResponse {
  dateRange: {
    startDate: string
    endDate: string
  }
  reportType: ReportType
  categories: CategorySalesMetrics[]
  byPeriod?: TimePeriodCategoryMetrics[]
  totals: CostoDeLoVendido & {
    itemsSold: number
    unitsSold: number
    grossSales: number
    discounts: number
    netSales: number
  }
  /**
   * Las áreas de reportes se pidieron y el SERVIDOR no pudo leerlas (hz:5fad4f26:D1): las ventas son las de siempre, pero sin
   * agrupar. La pantalla lo avisa, para que la tabla plana no parezca la de un negocio sin áreas.
   */
  reportAreasUnavailable?: true
  /** `true` si renglones y totales traen costo y ganancia (hz:5fad4f26:D19). Sin permiso de inventario no viene. */
  costIncluded?: true
}

export interface SalesByCategoryFilters {
  // Active venue id — sent as the x-venue-id header so the backend scopes the
  // report to the user's current venue (this endpoint has no :venueId in its URL).
  venueId?: string
  startDate: string
  endDate: string
  reportType?: ReportType
  // Hour range filter (optional) — Format: "HH:mm"
  startHour?: string
  endHour?: string
}

// Raw shape returned by the sales-by-item endpoint (grouped by category, so
// `productName` carries the category name and product-specific fields are null).
interface RawItemMetrics extends CostoDeLoVendido {
  productName: string
  itemsSold: number
  unitsSold: number
  grossSales: number
  discounts: number
  netSales: number
  reportArea?: string | null
}

interface RawSalesByItemResponse {
  dateRange: { startDate: string; endDate: string }
  reportType: ReportType
  items: RawItemMetrics[]
  byPeriod?: TimePeriodCategoryMetrics[]
  totals: CostoDeLoVendido & {
    itemsSold: number
    unitsSold: number
    grossSales: number
    discounts: number
    netSales: number
  }
  reportAreasUnavailable?: boolean
  costIncluded?: boolean
}

interface ApiResponse<T> {
  success: boolean
  data: T
}

// ============================================================
// API Functions
// ============================================================

/**
 * Fetch the sales-by-category report for the authenticated venue.
 *
 * @param filters - Date range, report type and optional hour range.
 * @returns Category-level sales metrics, totals and time-period breakdown.
 */
export async function fetchSalesByCategory(filters: SalesByCategoryFilters): Promise<SalesByCategoryResponse> {
  const response = await api.get<ApiResponse<RawSalesByItemResponse>>('/api/v1/dashboard/reports/sales-by-item', {
    params: {
      startDate: filters.startDate,
      endDate: filters.endDate,
      reportType: filters.reportType || 'summary',
      groupBy: 'category',
      // Sólo esta pantalla usa el área de reportes de cada categoría: se pide aquí («Ventas por artículo» no la pide).
      includeReportAreas: true,
      // Costo, ganancia y margen (hz:5fad4f26:D19): se piden siempre; el SERVIDOR sólo los manda si la persona ve el inventario.
      includeCost: true,
      startHour: filters.startHour,
      endHour: filters.endHour,
      ...DIA_DE_NEGOCIO, // hz:117e7d39:D6
    },
    // This endpoint resolves the venue from the header (or the stale JWT venue if
    // absent). Send the active venue explicitly to avoid reporting the wrong venue.
    ...(filters.venueId ? { headers: { 'x-venue-id': filters.venueId } } : {}),
    withCredentials: true,
  })

  const raw = response.data.data

  return {
    dateRange: raw.dateRange,
    reportType: raw.reportType,
    categories: raw.items.map(item => ({
      categoryName: item.productName,
      itemsSold: item.itemsSold,
      unitsSold: item.unitsSold,
      grossSales: item.grossSales,
      discounts: item.discounts,
      netSales: item.netSales,
      ...(item.reportArea !== undefined ? { reportArea: item.reportArea } : {}),
      ...(raw.costIncluded ? costoDe(item) : {}),
    })),
    byPeriod: raw.byPeriod,
    totals: raw.totals,
    ...(raw.reportAreasUnavailable ? { reportAreasUnavailable: true as const } : {}),
    ...(raw.costIncluded ? { costIncluded: true as const } : {}),
  }
}

/** Sólo los campos del costo, tal como llegan (hz:5fad4f26:D19). */
function costoDe(item: CostoDeLoVendido): CostoDeLoVendido {
  return {
    cost: item.cost ?? null,
    estimatedCost: item.estimatedCost ?? 0,
    itemsWithoutCost: item.itemsWithoutCost ?? 0,
    ...(item.netSalesWithCost !== undefined ? { netSalesWithCost: item.netSalesWithCost } : {}),
    grossProfit: item.grossProfit ?? null,
  }
}

// ============================================================
// Query Key Factory
// ============================================================

export const salesByCategoryKeys = {
  all: ['salesByCategory'] as const,
  report: (filters: SalesByCategoryFilters) => [...salesByCategoryKeys.all, 'report', filters] as const,
}
