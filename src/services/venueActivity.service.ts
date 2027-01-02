import api from '@/api'
import type { AxiosRequestConfig } from 'axios'

export interface VenueActivityLogEntry {
  id: string
  action: string
  entity: string | null
  entityId: string | null
  data: Record<string, unknown> | null
  ipAddress: string | null
  createdAt: string
  staff: { id: string; firstName: string; lastName: string } | null
  venueName: string
}

export interface VenueActivityLogFilters {
  page?: number
  pageSize?: number
  staffId?: string
  action?: string
  entity?: string
  search?: string
  /** Claves separadas por coma: las acciones cuyo nombre en pantalla contiene `search`. */
  searchActions?: string
  startDate?: string
  endDate?: string
  /** Día de negocio `AAAA-MM-DD`, de 4:00 a 3:59 del día siguiente. Le gana a `startDate` y `endDate`. */
  businessDay?: string
}

export interface VenueActivityLogResponse {
  logs: VenueActivityLogEntry[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
  /** Id de la membresía → nombre, para leer quién autorizó. Un SERVIDOR viejo no lo manda. */
  personas?: Record<string, string>
}

export async function getVenueActivityLog(
  venueId: string,
  filters?: VenueActivityLogFilters,
  config?: AxiosRequestConfig,
): Promise<VenueActivityLogResponse> {
  const params = new URLSearchParams()
  if (filters?.page) params.set('page', String(filters.page))
  if (filters?.pageSize) params.set('pageSize', String(filters.pageSize))
  if (filters?.staffId) params.set('staffId', filters.staffId)
  if (filters?.action) params.set('action', filters.action)
  if (filters?.entity) params.set('entity', filters.entity)
  if (filters?.search) params.set('search', filters.search)
  if (filters?.searchActions) params.set('searchActions', filters.searchActions)
  if (filters?.startDate) params.set('startDate', filters.startDate)
  if (filters?.endDate) params.set('endDate', filters.endDate)
  if (filters?.businessDay) params.set('businessDay', filters.businessDay)
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/activity-log?${params.toString()}`, config)
  return response.data.data
}

/** Lo que cabe en un archivo: 200 páginas. El mes más movido que se midió (4-nov) tuvo 10,400. */
export const TOPE_DE_LA_DESCARGA = 20_000

export class DemasiadosMovimientos extends Error {
  constructor(readonly total: number) {
    super('Son demasiados movimientos para un archivo')
  }
}

/**
 * Todo lo que enseña la pantalla con esos filtros, de 100 en 100 (el tope del SERVIDOR) y por la misma ruta: así el archivo trae los mismos
 * nombres y tapa los mismos costos y teléfonos (hz:a42a8345:D2).
 */
export async function getTodaLaBitacora(
  venueId: string,
  filters: VenueActivityLogFilters,
  alAvanzar?: (leidos: number, total: number) => void,
): Promise<Required<Pick<VenueActivityLogResponse, 'logs' | 'personas'>>> {
  // Por id: lo que alguien haga entre dos páginas entra arriba, recorre la lista y el último de la anterior llega otra vez.
  const logs = new Map<string, VenueActivityLogEntry>()
  const personas: Record<string, string> = {}
  let alEmpezar = 0
  let total = 0
  for (let page = 1; page === 1 || (page - 1) * 100 < total; page++) {
    const r = await getVenueActivityLog(venueId, { ...filters, page, pageSize: 100 }, { timeout: 30_000 })
    total = r.pagination.total
    if (page === 1) {
      alEmpezar = total
      if (total > TOPE_DE_LA_DESCARGA) throw new DemasiadosMovimientos(total)
    }
    for (const log of r.logs) logs.set(log.id, log)
    Object.assign(personas, r.personas)
    alAvanzar?.(Math.min(logs.size, alEmpezar), alEmpezar)
  }
  // Lo que entró después no hace falta; lo que ya estaba, sí: mejor repetir que entregar una bitácora con un hueco.
  if (logs.size < alEmpezar) throw new Error('La bitácora cambió mientras se exportaba')
  return { logs: [...logs.values()], personas }
}

export async function getVenueActivityLogActions(venueId: string): Promise<string[]> {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/activity-log/actions`)
  return response.data.data
}
