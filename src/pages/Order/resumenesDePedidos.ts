/**
 * Las lecturas del resumen de Ventas › Pedidos (hz:e9a77248:A, Codex A r2 · R1): la clave y la petición, en un solo lugar.
 * Pedidos y el renglón «Cancelaciones» del Resumen de ventas las arman AQUÍ, así que leen la MISMA entrada de la caché: al tocar
 * una cifra del renglón, Pedidos abre con ese mismo número y los dos se refrescan juntos. Una sola autoridad por número.
 */
import { queryOptions } from '@tanstack/react-query'

import type { AmountFilter } from '@/components/filters'
import { getOrdersSummary } from '@/services/order.service'
import { statusesDelListado, type OrdersSummaryData } from './orderSummary'

/** Los filtros de Pedidos que entran a sus resúmenes. */
export interface FiltrosDelResumen {
  statusFilter: string[]
  typeFilter: string[]
  tableFilter: string[]
  waiterFilter: string[]
  dateRange: { from: Date; to: Date }
  /** La búsqueda ya con su espera (la que va al SERVIDOR). */
  search: string
  totalFilter: AmountFilter | null
  tipFilter: AmountFilter | null
}

/** Pedidos sin ningún filtro, sólo con el periodo: lo que abre un enlace del Resumen de ventas. */
export function sinFiltros(dateRange: { from: Date; to: Date }): FiltrosDelResumen {
  return { statusFilter: [], typeFilter: [], tableFilter: [], waiterFilter: [], dateRange, search: '', totalFilter: null, tipFilter: null }
}

/** Todas las lecturas de resumen de una sucursal: un cambio de cuenta las marca viejas juntas. */
export function prefijoDeResumenes(venueId: string) {
  return ['orders-summary', venueId] as const
}

const filtrosComunes = (f: FiltrosDelResumen) => ({
  types: f.typeFilter.length > 0 ? f.typeFilter : undefined,
  tableIds: f.tableFilter.length > 0 ? f.tableFilter : undefined,
  staffIds: f.waiterFilter.length > 0 ? f.waiterFilter : undefined,
  search: f.search || undefined,
  startDate: f.dateRange.from.toISOString(),
  endDate: f.dateRange.to.toISOString(),
})

/** La lista de Pedidos pide el suyo con `meta.repetible: false`: lo repite ella, junto con sus filas. */
const repetible = (meta: Record<string, unknown> | undefined) => meta?.repetible !== false

/** El resumen general (pestañas y tarjetas). Con `conAnulados` pide «Con productos anulados»; su `withVoids: true` es la marca del
 *  SERVIDOR que lo entiende (es también el número K del renglón: cuentas con productos anulados). */
export function resumenDePedidos(venueId: string, f: FiltrosDelResumen, conAnulados: boolean) {
  return queryOptions({
    queryKey: [
      ...prefijoDeResumenes(venueId),
      f.statusFilter,
      f.typeFilter,
      f.tableFilter,
      f.waiterFilter,
      f.dateRange,
      f.search,
      f.totalFilter,
      f.tipFilter,
      conAnulados,
    ],
    queryFn: ({ meta }) =>
      getOrdersSummary(
        venueId,
        {
          statuses: f.statusFilter.length > 0 ? f.statusFilter : undefined,
          ...filtrosComunes(f),
          withVoids: conAnulados || undefined,
        },
        { total: f.totalFilter, tip: f.tipFilter },
        repetible(meta),
      ),
  })
}

/** El de «Cancelados» (su número y sus tarjetas): los mismos filtros salvo el de estado (ahí manda la pestaña), y NUNCA
 *  `withVoids` (la pestaña suspende ese filtro). Es también el número N del renglón: cuentas canceladas. */
export function resumenDeCancelados(venueId: string, f: FiltrosDelResumen) {
  return queryOptions({
    queryKey: [
      ...prefijoDeResumenes(venueId),
      'cancelados',
      f.typeFilter,
      f.tableFilter,
      f.waiterFilter,
      f.dateRange,
      f.search,
      f.totalFilter,
      f.tipFilter,
    ],
    queryFn: ({ meta }) =>
      getOrdersSummary(
        venueId,
        { statuses: ['CANCELLED'], ...filtrosComunes(f) },
        { total: f.totalFilter, tip: f.tipFilter },
        repetible(meta),
      ),
  })
}

/** El de «Activos» (su número y sus tarjetas): pide lo mismo que su lista, con las cuentas en «Pendiente» que el resumen general no
 *  trae (hz:15ec4b14:D2). */
export function resumenDeActivos(venueId: string, f: FiltrosDelResumen, conAnulados: boolean) {
  const statuses = statusesDelListado('active', f.statusFilter)
  return queryOptions({
    queryKey: [
      ...prefijoDeResumenes(venueId),
      'activos',
      statuses,
      f.typeFilter,
      f.tableFilter,
      f.waiterFilter,
      f.dateRange,
      f.search,
      f.totalFilter,
      f.tipFilter,
      conAnulados,
    ],
    queryFn: async ({ meta }): Promise<OrdersSummaryData> => {
      // Un filtro «Estado» sin ninguno de «Activos» es «ninguna»: una lista vacía el SERVIDOR la leería como «todas».
      if (!statuses?.length)
        return { groups: [], filteredGroups: [], total: 0, filteredTotal: 0, ...(conAnulados ? { withVoids: true } : {}) }
      return getOrdersSummary(
        venueId,
        { statuses, ...filtrosComunes(f), withVoids: conAnulados || undefined },
        { total: f.totalFilter, tip: f.tipFilter },
        repetible(meta),
      )
    },
  })
}
