import api from '@/api'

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
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/activity-log?${params.toString()}`)
  return response.data.data
}

export async function getVenueActivityLogActions(venueId: string): Promise<string[]> {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/activity-log/actions`)
  return response.data.data
}
