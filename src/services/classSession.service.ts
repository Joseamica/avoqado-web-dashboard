import api from '@/api'
import { PLAZO_DE_CANCELAR_CLASE, PLAZO_DE_UN_CAMBIO } from '@/lib/respuestaDudosa'
import type { LayoutConfig } from '@/pages/Menu/Services/ClassLayoutEditor'
import type { SessionPasses } from '@/types/passes'
import type { DepositAnswer, ReservationStatus } from '@/types/reservation'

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
    /** Mapa de lugares; `null` = sin mapa. Sólo en el detalle; ausente = server anterior. */
    layoutConfig?: LayoutConfig | null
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
  /** Las «Completada», APARTE como las faltas (hz:99e19f75:D14): no cuentan en `enrolled`. Ausente = server anterior. */
  completed?: ClassSessionPerson[]
  completedTotal?: number
  /** Sólo en la lista del Calendario: lugares «Completada» de la clase (hz:2d212ea6:D4). Ausente = server anterior. */
  completedSeats?: number
  /**
   * hz:0e9fdf20:D4: qué se devuelve si se cancela la clase: cuántas reservaciones pagadas en línea (no personas), cuánto en total y cuántas
   * son de quien no se presentó. Sólo en el detalle; ausente = server anterior.
   */
  cancelRefunds?: { count: number; total: string; noShowCount: number }
}

/**
 * Con qué entró una persona a su clase (hz:99e19f75:D14). `NONE` = no hay pago ligado a su reserva; NO quiere decir que deba (un
 * descuento hecho a mano en su paquete no se liga a la clase). Ausente = server anterior.
 */
export type ClassAccess =
  | { kind: 'PASS'; provider: string }
  | { kind: 'CREDIT_PACK'; packName: string; coveredSeats: number }
  | { kind: 'ONLINE_PAYMENT'; amount: number }
  | { kind: 'PAID_ORDER' | 'PARTIAL_ORDER' | 'REFUNDED' | 'NO_CHARGE' | 'FREE' | 'NONE' }

/** Una persona de la lista de la clase: activa, completada o falta. */
export interface ClassSessionPerson {
  id: string
  confirmationCode: string
  partySize: number
  spotIds?: string[]
  guestName: string | null
  guestPhone: string | null
  customer: { id: string; firstName: string; lastName: string; phone: string | null } | null
  status: ReservationStatus
  /** `null` también si llegó pero no se sabe a qué hora (se marcó después). */
  arrivedAt?: string | null
  access?: ClassAccess
  aggregatorBooking?: { id: string; provider: string } | null
}

export interface ClassSessionNoShow extends ClassSessionPerson {
  noShowAt: string | null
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
  // hz:0e9fdf20:D4: `depositRefunds` dice qué devoluciones quedaron pedidas.
  async cancelClassSession(
    venueId: string,
    sessionId: string,
  ): Promise<ClassSession & { depositRefunds?: { count: number; total: string } }> {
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

  // hz:0e9fdf20:D4: `deposit` es qué se hace con lo que ya pagó. Contesta 204: no dice cómo quedó su dinero.
  async removeAttendee(venueId: string, sessionId: string, reservationId: string, deposit?: DepositAnswer): Promise<void> {
    await api.delete(
      `/api/v1/dashboard/venues/${venueId}/class-sessions/${sessionId}/attendees/${reservationId}`,
      deposit ? { data: { deposit }, ...PLAZO_DE_UN_CAMBIO } : PLAZO_DE_UN_CAMBIO,
    )
  },
}

export default classSessionService
