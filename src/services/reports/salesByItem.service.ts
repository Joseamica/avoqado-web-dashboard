/**
 * Sales by Item Report Service
 *
 * API client for the Sales by Item dashboard report.
 * Communicates with /api/v1/dashboard/reports/sales-by-item endpoint.
 */

import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'

// ============================================================
// Types
// ============================================================

export type ReportType = 'summary' | 'hours' | 'days' | 'weeks' | 'months' | 'hourlySum' | 'dailySum'

export type GroupByOption =
  | 'none'
  | 'category'
  | 'channel'
  | 'paymentMethod'
  | 'device'
  | 'source'
  | 'serviceOption'
  | 'itemType'
  /** Marca del producto (hz:5fad4f26:D18): un renglón por marca y uno «Sin marca». */
  | 'brand'

export interface ItemSalesMetrics {
  productId: string | null
  productName: string
  productSku: string | null
  categoryName: string | null
  /**
   * Con «Mostrar por: Canal»: la clave del canal (`COUNTER`, `TABLES`, `RAPPI`…), la misma del Resumen de ventas. El panel la traduce
   * con `salesSummary.channels.names`; `productName` trae el nombre en español como respaldo.
   */
  channelKey?: string
  unit: string
  itemsSold: number
  unitsSold: number
  grossSales: number
  discounts: number
  netSales: number
  /**
   * Qué parte del renglón se vendió DENTRO de una promoción, con el nombre del
   * combo tal como se cobró. Sólo viene con `groupBy = 'none'`.
   *
   * Este reporte sigue el modelo SQUARE (desglosa los COMPONENTES) y el reporte
   * de Promociones el de FUDO/TOAST (el combo como renglón): son las dos vistas
   * que el founder decidió dar sin switch (2026-08-18), y esta marca es lo que
   * evita que se lean como contabilidad doble.
   *
   * 🔴 Declarar los campos NO es opcional: el server los manda, pero si el tipo
   * no los tiene TypeScript los tira en silencio — le pasó exactamente eso a
   * `discounts`/`netSales` el 2026-08-17 (ver TimePeriodItemMetrics abajo).
   */
  promotions?: Array<{ name: string; unitsSold: number; netSales: number }>
  /**
   * El nombre cuando TODA la parte promocionada del renglón vino de UNA sola
   * promoción. `null` si vino de varias (la UI dice "en N promociones");
   * ausente si el producto nunca se vendió en promoción.
   */
  promotionName?: string | null
  /**
   * Familia (padre) ACTUAL de la variante: el renglón sigue siendo por variante y con el nombre de la venta, y la
   * familia viaja aparte. `null` en un producto suelto; el server sólo la manda con `groupBy = 'none'`.
   */
  productGroupId?: string | null
  productGroupName?: string | null
  /**
   * «Dentro de paquete» (founder «B», 20-nov-2026, Flautas): unidades de este platillo vendidas como EXTRA ligado a él (p. ej. la
   * flauta de papa dentro del paquete). Aparte de `unitsSold`, que no cambia, y sin dinero: el precio va en el producto principal.
   * El server lo manda sólo con `groupBy = 'none'` (0 si no hay); lee la liga ACTUAL del extra.
   */
  unitsInsidePackages?: number
  /** `unitsSold + unitsInsidePackages`. Sólo con `groupBy = 'none'`. */
  totalUnits?: number
  /** «Mostrar por: Marca» (Codex D18 #9): el renglón de lo que NO tiene marca. El panel lo nombra en su idioma («Sin marca», «No brand»). */
  noBrand?: true
}

export interface TimePeriodItemMetrics {
  period: string
  periodLabel?: string
  /**
   * Precio de lista: SUM(unitPrice * quantity). Deliberadamente BRUTO — la barra de la gráfica
   * dice "Ventas brutas", igual que el encabezado de la tabla (paridad con Square: bruto y
   * descuento como líneas separadas, no un neto disfrazado).
   */
  grossSales: number
  itemsSold: number
  /**
   * El server los manda desde el fix de 2026-08-17 (`sales-by-item.dashboard.service.ts`), pero
   * este tipo no los declaraba: llegaban en el JSON y TypeScript los tiraba, así que la gráfica
   * sólo podía pintar el bruto. Resultado visible: la barra decía 806 y la tabla de abajo 781,
   * sin nada que explicara los 25 de diferencia.
   */
  discounts: number
  netSales: number
}

export interface SalesByItemResponse {
  dateRange: {
    startDate: string
    endDate: string
  }
  reportType: ReportType
  items: ItemSalesMetrics[]
  byPeriod?: TimePeriodItemMetrics[]
  totals: {
    itemsSold: number
    unitsSold: number
    grossSales: number
    discounts: number
    netSales: number
    /** Sólo con `groupBy = 'none'` (ver `ItemSalesMetrics.unitsInsidePackages`). */
    unitsInsidePackages?: number
    totalUnits?: number
  }
}

export interface SalesByItemFilters {
  // Active venue id — sent as the x-venue-id header so the backend scopes the
  // report to the user's current venue (this endpoint has no :venueId in its URL).
  venueId?: string
  startDate: string
  endDate: string
  reportType?: ReportType
  groupBy?: GroupByOption
  // Hour range filter (optional)
  startHour?: string // Format: "HH:mm" e.g. "09:00"
  endHour?: string   // Format: "HH:mm" e.g. "17:00"
  // Optional filters
  categoryId?: string
  productId?: string
  channel?: string
  paymentMethod?: string
}

export interface ApiResponse<T> {
  success: boolean
  data: T
}

// ============================================================
// API Functions
// ============================================================

/**
 * Fetch sales by item report for the authenticated venue
 *
 * @param filters - Date range and optional grouping/report type
 * @returns Sales by item data with item metrics, totals, and time periods
 */
export async function fetchSalesByItem(
  filters: SalesByItemFilters,
): Promise<SalesByItemResponse> {
  const response = await api.get<ApiResponse<SalesByItemResponse>>(
    '/api/v1/dashboard/reports/sales-by-item',
    {
      params: {
        startDate: filters.startDate,
        endDate: filters.endDate,
        reportType: filters.reportType || 'summary',
        groupBy: filters.groupBy || 'none',
        startHour: filters.startHour,
        endHour: filters.endHour,
        categoryId: filters.categoryId,
        productId: filters.productId,
        channel: filters.channel,
        paymentMethod: filters.paymentMethod,
        ...DIA_DE_NEGOCIO, // hz:117e7d39:D6: los días del reporte van de 4:00 a. m. a 4:00 a. m.
      },
      // See salesSummary.service.ts: this endpoint resolves venue from the header
      // (or the stale JWT venue if absent). Send the active venue explicitly.
      ...(filters.venueId ? { headers: { 'x-venue-id': filters.venueId } } : {}),
      withCredentials: true,
    },
  )
  return response.data.data
}

// ============================================================
// Query Key Factory
// ============================================================

export const salesByItemKeys = {
  all: ['salesByItem'] as const,
  report: (filters: SalesByItemFilters) =>
    [...salesByItemKeys.all, 'report', filters] as const,
}
