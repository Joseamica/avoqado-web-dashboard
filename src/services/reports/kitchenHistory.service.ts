/**
 * Historial de cocina (hz:nube0000:na45839e): a qué hora entró cada comanda, a qué hora quedó lista y cuánto tardó.
 * Habla con `GET /api/v1/dashboard/reports/venues/:venueId/kitchen-history`. Lo que no se sabe llega en `null`, nunca en 0.
 * El servidor impone el tope de página (100) y siempre manda el total.
 */
import api from '@/api'
import { DIA_DE_NEGOCIO } from '@/lib/diasDeNegocio'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'

export interface KitchenHistoryProduct {
  id: string
  nombre: string
  cantidad: number
  cancelados: number
  modificadores: string[]
  notas: string | null
  tiempo: string | null
  /** Sólo si la cocina no lo tuvo desde que entró la comanda. */
  empezo: string | null
  lista: string | null
  segundos: number | null
}

export interface KitchenHistoryTicket {
  id: string
  orderId: string | null
  folio: string
  cuenta: string | null
  /** La mesa en que se pidió esta comanda, sólo si hoy la cuenta está en otra. */
  sePidioEn: string | null
  tipo: string
  estacion: string | null
  entro: string
  /** `EN_PAPEL`: ninguna pantalla contestó y la caja la imprimió; sigue así mientras falte una pieza por marcar. */
  estado: 'LISTA' | 'EN_COCINA' | 'EN_PAPEL' | 'SIN_MARCAR' | 'CANCELADA'
  lista: string | null
  segundos: number | null
  deGolpe: boolean
  productos: KitchenHistoryProduct[]
}

export interface KitchenHistoryReport {
  from: string
  to: string
  conPantalla: boolean
  estaciones: Array<{ id: string; name: string }>
  resumen: {
    comandas: number
    listas: number
    canceladas: number
    enCocina: number
    enPapel: number
    sinMarcar: number
    deGolpe: number
    tiempoTipico: { segundos: number; de: number } | null
  }
  rows: KitchenHistoryTicket[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export interface KitchenHistoryFilters {
  from: string
  to: string
  page: number
  pageSize?: number
  stationId?: string
  q?: string
}

export async function fetchKitchenHistory(
  venueId: string,
  f: KitchenHistoryFilters,
  config?: ConfigDeLectura,
): Promise<KitchenHistoryReport> {
  const response = await api.get<{ success: boolean; data: KitchenHistoryReport }>(
    `/api/v1/dashboard/reports/venues/${venueId}/kitchen-history`,
    { params: { ...f, ...DIA_DE_NEGOCIO }, ...config },
  )
  return response.data.data
}

export const kitchenHistoryKeys = {
  all: ['kitchen-history'] as const,
  report: (venueId: string, f: KitchenHistoryFilters) => [...kitchenHistoryKeys.all, venueId, f] as const,
}
