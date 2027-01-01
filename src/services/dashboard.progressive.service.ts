import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'

// Types for chunked data loading
/** «Ventas netas», brutas, descuentos y devoluciones del Inicio: las mismas del Resumen de ventas (Asana 1221065540549451). */
export interface DesgloseDeVentas {
  grossSales: number | null
  discounts: number | null
  refunds: number
  netSales: number | null
}

/** Un periodo de «Ventas por hora laboral» (hz:117e7d39:D5). `ventasPorHora` la calcula el SERVIDOR al centavo; `null` = sin cifra. */
export interface PeriodoPorHora {
  inicio: string
  fin: string
  enCurso: boolean
  cobrado: number
  segundos: number
  checadas: number
  porRevisar: number
  ventasPorHora: number | null
  legacyUnavailable?: true
}

export type VentasPorHoraLaboral =
  | { sinPermiso: string }
  | {
      checadorApagado: boolean
      actual: PeriodoPorHora | { noEmpieza: true; inicio: string }
      anterior: PeriodoPorHora | null
    }

/**
 * Las tarjetas de «Gráficas (Home)» que antes salían siempre en 0 (tablero hz:117e7d39:D1). `null` = el periodo no tiene ese
 * dato (sin órdenes, sin comensales capturados, nadie checó, cero reservas para un %): la tarjeta dice «—», nunca 0.
 */
export interface IndicadoresDelTablero {
  orderStats: { totalOrders: number; avgItemsPerOrder: number | null; uniqueCustomers: number; avgCovers: number | null }
  /** `null` = quien mira no tiene permiso de Reservaciones. */
  reservationStats: { total: number; noShowRate: number | null; cancellationRate: number | null } | null
}

export interface BasicMetricsData {
  /** Listas de compatibilidad, ACOTADAS por el server (ver `meta`). Los KPIs salen de `summary`. */
  payments: any[]
  reviews: any[]
  paymentMethodsData: any[]
  /** Sumado en Postgres sobre todo el rango (2026-09-01). Ausente sólo con un server viejo. */
  summary?: {
    /** Lo cobrado. */
    totalAmount: number
    /** Lo vendido: los abonos de un encargo cuentan el día en que termina de pagarse. Ausente con un SERVIDOR viejo. */
    salesAmount?: number
    /** Cobros. */
    totalTransactions: number
    /** Ventas: una pagada en varios cobros cuenta una vez. Ausente con un SERVIDOR viejo. */
    salesCount?: number
    totalTips: number
    avgTipPercentage: number
  }
  reviewStats?: { total: number; fiveStar: number }
  /** Ventas completas por domingo..sábado; no se deriva de la muestra de filas. */
  performanceByWeekday?: number[]
  responseMode?: 'aggregated-v1'
  meta?: { paymentsTruncated: boolean; paymentsTotal: number; reviewsTruncated: boolean; reviewsTotal: number }
  /** Aditivo (D15): el servidor no pudo leer todos los cobros del sistema anterior de QR; estas cifras pueden estar incompletas. */
  legacyUnavailable?: true
}

export interface ChartData {
  [key: string]: any
}

/**
 * Las filas del detalle de Inicio, con la marca de que a ALGUNA de sus páginas le faltaron cobros del sistema anterior de QR (D15).
 * La marca va en el arreglo (y no en otro retorno) para no cambiarle la forma a quien ya lo recorre: `.map`, `.filter` y el spread
 * la pierden, así que se lee antes de transformar.
 */
export type FilasDeDetalle = any[] & { legacyUnavailable?: true }

/**
 * Un producto de `/charts/best-selling-products` (`products[]`). La familia (`productGroupId`/`productGroupName`) es la
 * ACTUAL del padre de una variante; viene `null` en un producto suelto.
 */
export interface BestSellingProduct {
  id?: string
  name: string
  type?: string | null
  quantity: number | string
  price?: number
  productGroupId?: string | null
  productGroupName?: string | null
}

export interface ExtendedMetricsData {
  [key: string]: any
}

export interface DateRange {
  from: Date
  to: Date
}

// API service for progressive dashboard data loading
export class DashboardProgressiveService {
  private venueId: string
  /** hz:117e7d39:D6: la marca del día de negocio en cada petición. Sólo el Inicio la pide; «Gráficas (Home)» y su exporte, no. */
  private marca: Partial<typeof DIA_DE_NEGOCIO>

  constructor(venueId: string, diaDeNegocio = false) {
    this.venueId = venueId
    this.marca = diaDeNegocio ? DIA_DE_NEGOCIO : {}
  }

  // Get basic metrics (priority load)
  /**
   * Dirección B (founder, 1-dic): el desglose de ventas del Inicio va en su propia petición, para que nada del Inicio lo espere.
   * `ventas: null` = al Resumen le faltaron cobros del QR anterior (no se enseña a medias).
   */
  async getVentasDelInicio(dateRange: DateRange): Promise<{ ventas: DesgloseDeVentas | null }> {
    const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/basic-metrics/ventas`, {
      params: { fromDate: dateRange.from.toISOString(), toDate: dateRange.to.toISOString(), ...this.marca },
    })
    return response.data
  }

  async getBasicMetrics(dateRange: DateRange): Promise<BasicMetricsData> {
    const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/basic-metrics`, {
      params: {
        fromDate: dateRange.from.toISOString(),
        toDate: dateRange.to.toISOString(),
        responseMode: 'aggregated-v1',
        ...this.marca,
      },
    })
    return response.data
  }

  /**
   * Recorre todas las páginas sólo para una acción explícita (CSV/JSON). La
   * carga normal usa agregados y nunca llama a este método.
   */
  async getAllBasicMetricDetails(kind: 'payments' | 'reviews', dateRange: DateRange): Promise<FilasDeDetalle> {
    const items: FilasDeDetalle = []
    const seenCursors = new Set<string>()
    let cursor: string | undefined

    do {
      const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/basic-metrics/details`, {
        params: {
          fromDate: dateRange.from.toISOString(),
          toDate: dateRange.to.toISOString(),
          kind,
          limit: 500,
          ...(cursor ? { cursor } : {}),
          ...this.marca,
        },
      })
      const page = response.data as { items?: any[]; nextCursor?: string | null; legacyUnavailable?: true }
      items.push(...(page.items || []))
      // Las tarjetas pudieron cargar sanas y el puente fallar después, a media descarga: cuenta la marca de CUALQUIER página.
      if (page.legacyUnavailable) items.legacyUnavailable = true

      const nextCursor = page.nextCursor || undefined
      if (nextCursor && seenCursors.has(nextCursor)) {
        throw new Error(`Repeated cursor while exporting ${kind}`)
      }
      if (nextCursor) seenCursors.add(nextCursor)
      cursor = nextCursor
    } while (cursor)

    return items
  }

  // Get specific chart data
  async getChartData(
    chartType:
      | 'best-selling-products'
      | 'tips-over-time'
      | 'sales-by-payment-method'
      | 'peak-hours'
      | 'weekly-trends'
      | 'revenue-trends'
      | 'aov-trends'
      | 'order-frequency'
      | 'customer-satisfaction'
      | 'kitchen-performance'
      | 'sales-by-weekday'
      | 'category-mix'
      | 'channel-mix'
      | 'sales-heatmap'
      | 'discount-analysis'
      | 'reservation-overview'
      | 'staff-ranking',
    dateRange: DateRange,
  ): Promise<ChartData> {
    const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/charts/${chartType}`, {
      params: {
        fromDate: dateRange.from.toISOString(),
        toDate: dateRange.to.toISOString(),
        ...this.marca,
      },
    })
    return response.data
  }

  async getIndicadores(dateRange: DateRange): Promise<IndicadoresDelTablero> {
    const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/metrics/indicadores`, {
      params: { fromDate: dateRange.from.toISOString(), toDate: dateRange.to.toISOString(), ...this.marca },
    })
    return response.data
  }

  /** «Ventas por hora laboral» (hz:117e7d39:D5): el periodo y el de comparación en días de negocio (4:00 a. m.), con su cifra. */
  async getVentasPorHoraLaboral(
    dias: { desde: string; hasta: string; anteriorDesde: string; anteriorHasta: string; mover: string },
    signal?: AbortSignal,
  ): Promise<VentasPorHoraLaboral> {
    const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/ventas-por-hora-laboral`, {
      params: { ...dias, ...this.marca },
      signal,
    })
    return response.data
  }

  // Get extended metrics
  async getExtendedMetrics(
    metricType:
      | 'table-performance'
      | 'product-profitability'
      | 'staff-performance'
      | 'prep-times'
      | 'staff-efficiency'
      | 'table-efficiency'
      | 'product-analytics',
    dateRange: DateRange,
  ): Promise<ExtendedMetricsData> {
    const response = await api.get(`/api/v1/dashboard/venues/${this.venueId}/metrics/${metricType}`, {
      params: {
        fromDate: dateRange.from.toISOString(),
        toDate: dateRange.to.toISOString(),
        ...this.marca,
      },
    })
    return response.data
  }
}

// Chart type mapping for progressive loading
export const CHART_TYPES = {
  BEST_SELLING_PRODUCTS: 'best-selling-products',
  TIPS_OVER_TIME: 'tips-over-time',
  SALES_BY_PAYMENT_METHOD: 'sales-by-payment-method',
  PEAK_HOURS: 'peak-hours',
  WEEKLY_TRENDS: 'weekly-trends',
} as const

// Metric type mapping for progressive loading
export const METRIC_TYPES = {
  TABLE_PERFORMANCE: 'table-performance',
  PRODUCT_PROFITABILITY: 'product-profitability',
  STAFF_PERFORMANCE: 'staff-performance',
  PREP_TIMES: 'prep-times',
} as const

// Progressive loading section configuration
export const PROGRESSIVE_SECTIONS = [
  {
    id: 'basic-metrics',
    name: 'Basic Metrics',
    priority: 1,
    type: 'basic',
  },
  {
    id: 'best-selling-products',
    name: 'Best Selling Products',
    priority: 2,
    type: 'chart',
    chartType: CHART_TYPES.BEST_SELLING_PRODUCTS,
  },
  {
    id: 'tips-over-time',
    name: 'Tips Over Time',
    priority: 3,
    type: 'chart',
    chartType: CHART_TYPES.TIPS_OVER_TIME,
  },
  {
    id: 'sales-by-payment-method',
    name: 'Sales by Payment Method',
    priority: 4,
    type: 'chart',
    chartType: CHART_TYPES.SALES_BY_PAYMENT_METHOD,
  },
  {
    id: 'peak-hours',
    name: 'Peak Hours',
    priority: 5,
    type: 'chart',
    chartType: CHART_TYPES.PEAK_HOURS,
  },
  {
    id: 'table-performance',
    name: 'Table Performance',
    priority: 6,
    type: 'metric',
    metricType: METRIC_TYPES.TABLE_PERFORMANCE,
  },
  {
    id: 'product-profitability',
    name: 'Product Profitability',
    priority: 7,
    type: 'metric',
    metricType: METRIC_TYPES.PRODUCT_PROFITABILITY,
  },
  {
    id: 'weekly-trends',
    name: 'Weekly Trends',
    priority: 8,
    type: 'chart',
    chartType: CHART_TYPES.WEEKLY_TRENDS,
  },
  {
    id: 'staff-performance',
    name: 'Staff Performance',
    priority: 9,
    type: 'metric',
    metricType: METRIC_TYPES.STAFF_PERFORMANCE,
  },
] as const
