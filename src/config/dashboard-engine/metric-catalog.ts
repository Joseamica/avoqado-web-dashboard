/**
 * Dashboard Engine — Metric Catalog
 *
 * 14 KPI metrics available for dashboard hero cards.
 * Each valueKey/changeKey maps to useDashboardData() return values.
 */

import type { MetricDefinition } from './types'

export const METRIC_CATALOG: Record<string, MetricDefinition> = {
  // ==========================================
  // Original 6 KPIs (existing backend data)
  // ==========================================
  total_sales: {
    id: 'total_sales',
    nameKey: 'cards.totalSales',
    format: 'currency',
    iconName: 'DollarSign',
    requiredDataModules: ['payments'],
    trendGoodWhen: 'up',
    valueKey: 'totalAmount',
    changeKey: 'amountChangePercentage',
  },
  five_star_reviews: {
    id: 'five_star_reviews',
    nameKey: 'cards.fiveStars',
    format: 'number',
    iconName: 'Star',
    requiredDataModules: ['reviews'],
    trendGoodWhen: 'up',
    valueKey: 'fiveStarReviews',
    changeKey: 'reviewsChangePercentage',
  },
  total_tips: {
    id: 'total_tips',
    nameKey: 'cards.totalTips',
    format: 'currency',
    iconName: 'Gift',
    requiredDataModules: ['payments', 'tips'],
    trendGoodWhen: 'up',
    valueKey: 'tipStats.totalTips',
    changeKey: 'tipsChangePercentage',
  },
  avg_tip_pct: {
    id: 'avg_tip_pct',
    nameKey: 'cards.avgTipPercentage',
    format: 'percentage',
    iconName: 'Percent',
    requiredDataModules: ['payments', 'tips'],
    trendGoodWhen: 'up',
    valueKey: 'tipStats.avgTipPercentage',
    changeKey: 'tipAvgChangePercentage',
  },
  total_transactions: {
    id: 'total_transactions',
    nameKey: 'cards.totalTransactions',
    format: 'number',
    iconName: 'Hash',
    requiredDataModules: ['payments'],
    trendGoodWhen: 'up',
    valueKey: 'totalTransactions',
    changeKey: 'transactionsChangePercentage',
  },
  avg_ticket: {
    id: 'avg_ticket',
    nameKey: 'cards.avgTicket',
    format: 'currency',
    iconName: 'Receipt',
    requiredDataModules: ['payments'],
    trendGoodWhen: 'up',
    // Sin cobros, «—»; sin flecha contra $0 (hz:117e7d39:D1, Codex r3 #1).
    valueKey: 'ticketPromedio',
    changeKey: 'ticketPromedioChange',
    sinDatoKey: 'cards.sinDato.cobros',
  },

  // ==========================================
  // Los KPIs de órdenes, comensales y reservas los manda `metrics/indicadores` (y los descuentos, `basic-metrics/ventas`), hz:117e7d39:D1
  // ==========================================
  total_orders: {
    id: 'total_orders',
    nameKey: 'cards.totalOrders',
    // En entretenimiento una cuenta es una COMPRA (puede traer varias entradas o sólo dulcería): no «Entradas» (Codex r3 #4).
    nameKeyByCategory: {
      ENTERTAINMENT: 'cards.totalOrdersEntertainment',
    },
    format: 'number',
    iconName: 'ShoppingCart',
    requiredDataModules: ['orders'],
    trendGoodWhen: 'up',
    valueKey: 'orderStats.totalOrders',
    changeKey: 'orderStats.totalOrdersChange',
    fuente: 'indicadores',
  },
  avg_items_per_order: {
    id: 'avg_items_per_order',
    nameKey: 'cards.avgItemsPerOrder',
    nameKeyByCategory: {
      RETAIL: 'cards.avgItemsPerOrderRetail',
    },
    format: 'number',
    iconName: 'Package',
    requiredDataModules: ['orders'],
    trendGoodWhen: 'up',
    valueKey: 'orderStats.avgItemsPerOrder',
    changeKey: 'orderStats.avgItemsPerOrderChange',
    fuente: 'indicadores',
    sinDatoKey: 'cards.sinDato.ordenes',
  },
  unique_customers: {
    id: 'unique_customers',
    nameKey: 'cards.uniqueCustomers',
    format: 'number',
    iconName: 'Users',
    requiredDataModules: ['orders'],
    trendGoodWhen: 'up',
    valueKey: 'orderStats.uniqueCustomers',
    changeKey: 'orderStats.uniqueCustomersChange',
    fuente: 'indicadores',
  },
  total_discounts: {
    id: 'total_discounts',
    nameKey: 'cards.totalDiscounts',
    format: 'currency',
    iconName: 'TagIcon',
    requiredDataModules: ['orders'],
    trendGoodWhen: 'down',
    // Los mismos descuentos del Resumen de ventas y del Inicio (Asana 1221065540549451).
    valueKey: 'ventas.discounts',
    changeKey: 'descuentosChange',
    fuente: 'ventas',
  },
  avg_covers: {
    id: 'avg_covers',
    nameKey: 'cards.avgCovers',
    format: 'number',
    iconName: 'Armchair',
    requiredDataModules: ['orders'],
    trendGoodWhen: 'up',
    valueKey: 'orderStats.avgCovers',
    changeKey: 'orderStats.avgCoversChange',
    fuente: 'indicadores',
    sinDatoKey: 'cards.sinDato.comensales',
  },
  total_reservations: {
    id: 'total_reservations',
    nameKey: 'cards.totalReservations',
    format: 'number',
    iconName: 'CalendarCheck',
    requiredDataModules: ['reservations'],
    trendGoodWhen: 'up',
    valueKey: 'reservationStats.total',
    changeKey: 'reservationStats.totalChange',
    fuente: 'indicadores',
  },
  no_show_rate: {
    id: 'no_show_rate',
    nameKey: 'cards.noShowRate',
    format: 'percentage',
    iconName: 'UserX',
    requiredDataModules: ['reservations'],
    trendGoodWhen: 'down',
    valueKey: 'reservationStats.noShowRate',
    changeKey: 'reservationStats.noShowRateChange',
    fuente: 'indicadores',
    sinDatoKey: 'cards.sinDato.reservas',
  },
  cancellation_rate: {
    id: 'cancellation_rate',
    nameKey: 'cards.cancellationRate',
    format: 'percentage',
    iconName: 'XCircle',
    requiredDataModules: ['reservations'],
    trendGoodWhen: 'down',
    valueKey: 'reservationStats.cancellationRate',
    changeKey: 'reservationStats.cancellationRateChange',
    fuente: 'indicadores',
    sinDatoKey: 'cards.sinDato.reservas',
  },
}
