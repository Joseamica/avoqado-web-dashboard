import api from '@/api'
import { PLAZO_DE_CANCELAR_CLASE, PLAZO_DE_UN_CAMBIO } from '@/lib/respuestaDudosa'
import type { SessionPasses } from '@/types/passes'

export type ClassSessionStatus = 'SCHEDULED' | 'CANCELLED' | 'COMPLETED'

export interface ClassSession {
  id: string
  venueId: string
  productId: string
  product: {
    id: string
    name: string
    price: number | null
    maxParticipants: number | null
  }
  startsAt: string
  endsAt: string
  capacity: number
  enrolled: number
  available: number
  status: ClassSessionStatus
  assignedStaffId: string | null
  assignedStaff: {
    id: string
    firstName: string
    lastName: string
  } | null
  internalNotes: string | null
  createdAt: string
  updatedAt: string
  /**
   * Lugares para pases de esta sesión (Plan 2a T6). `null` = no se ofrece a pases (sin conexión activa, clase no ligada a
   * un plan del proveedor o cancelada); ausente = server anterior. Las clases ya terminadas sí lo traen (historial).
   */
  passes?: SessionPasses | null
  /**
   * D4: quienes quedaron como «No Show» en esta clase, APARTE de los asistentes (`reservations`/`enrolled` no cambian).
   * Ausente = server anterior. Una falta con `aggregatorBooking` viene de un pase (TotalPass/Wellhub) y no se corrige aquí.
   */
  noShows?: ClassSessionNoShow[]
  /** Cuántas faltas tiene la clase en total; si es mayor que `noShows.length`, la lista viene recortada por el servidor. */
  noShowsTotal?: number
  /** Reservas activas de la sesión; `spotIds` = lugares ocupados (hz:ea4f509b:D2). Opcional: un server viejo no lo manda. */
  reservations?: Array<{ id: string; partySize: number; spotIds?: string[] }>
}

export interface ClassSessionNoShow {
  id: string
  confirmationCode: string
  partySize: number
  guestName: string | null
  guestPhone: string | null
  customer: { id: string; firstName: string; lastName: string; phone: string | null } | null
  noShowAt: string | null
  status: string
  aggregatorBooking: { id: string; provider: string } | null
}

export interface ClassSessionAttendee {
  id: string
  confirmationCode: string
  status: string
  guestName: string | null
  guestPhone: string | null
  guestEmail: string | null
  partySize: number
  specialRequests: string | null
  createdAt: string
}

export interface CreateClassSessionDto {
  productId: string
  startsAt: string // ISO UTC
  endsAt: string // ISO UTC
  capacity: number
  assignedStaffId?: string | null
  internalNotes?: string | null
}

export interface CreateClassSessionBulkDto {
  productId: string
  /** YYYY-MM-DD in venue timezone */
  startDate: string
  /** HH:mm local */
  startTime: string
  /** HH:mm local */
  endTime: string
  /** 0 = Sunday … 6 = Saturday */
  weekdays: number[]
  /** YYYY-MM-DD; mutually exclusive with `occurrences` */
  endDate?: string
  /** total instances; mutually exclusive with `endDate` */
  occurrences?: number
  capacity: number
  assignedStaffId?: string | null
  internalNotes?: string | null
}

export interface BulkCreateResult {
  count: number
  skipped: number
  created: { id: string; startsAt: string; endsAt: string }[]
}

export interface UpdateClassSessionDto {
  startsAt?: string
  endsAt?: string
  capacity?: number
  assignedStaffId?: string | null
  internalNotes?: string | null
}

export interface ListClassSessionsParams {
  dateFrom: string // YYYY-MM-DD
  dateTo: string
  productId?: string
  status?: ClassSessionStatus
}

const classSessionService = {
  async getClassSessions(venueId: string, params: ListClassSessionsParams): Promise<ClassSession[]> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/class-sessions`, { params })
    return response.data
  },

  async getClassSession(venueId: string, sessionId: string): Promise<ClassSession> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/class-sessions/${sessionId}`)
    return response.data
  },

  async createClassSession(venueId: string, data: CreateClassSessionDto): Promise<ClassSession> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/class-sessions`, data)
    return response.data
  },

  async createClassSessionsBulk(venueId: string, data: CreateClassSessionBulkDto): Promise<BulkCreateResult> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/class-sessions/bulk`, data)
    return response.data
  },

  async updateClassSession(venueId: string, sessionId: string, data: UpdateClassSessionDto): Promise<ClassSession> {
    const response = await api.patch(`/api/v1/dashboard/venues/${venueId}/class-sessions/${sessionId}`, data)
    return response.data
  },

  // hz:ea4f509b:D2 (Codex r12 #6): con plazo y sin reenvío automático; repetirla sobre una clase ya cancelada contesta la clase.
  async cancelClassSession(venueId: string, sessionId: string): Promise<ClassSession> {
    const response = await api.post(
      `/api/v1/dashboard/venues/${venueId}/class-sessions/${sessionId}/cancel`,
      undefined,
      PLAZO_DE_CANCELAR_CLASE,
    )
    return response.data
  },

  async addAttendee(
    venueId: string,
    sessionId: string,
    data: { guestName: string; guestPhone?: string; guestEmail?: string; partySize?: number; specialRequests?: string },
  ): Promise<ClassSessionAttendee> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/class-sessions/${sessionId}/attendees`, data)
    return response.data
  },

  async removeAttendee(venueId: string, sessionId: string, reservationId: string): Promise<void> {
    await api.delete(`/api/v1/dashboard/venues/${venueId}/class-sessions/${sessionId}/attendees/${reservationId}`, PLAZO_DE_UN_CAMBIO)
  },
}

export default classSessionService
