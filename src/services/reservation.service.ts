import api from '@/api'
import { conLlave } from '@/lib/llaveDeEnvio'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'
import { PLAZO_DE_UN_CAMBIO } from '@/lib/respuestaDudosa'
import type {
  DepositAnswer,
  EnvioPorWhatsApp,
  PaginatedReservationsResponse,
  Reservation,
  ReservationStats,
  AvailableSlot,
  WaitlistEntry,
  ReservationSettings,
  CreateReservationRequest,
  UpdateReservationRequest,
  RescheduleRequest,
  StaffSchedulePayload,
  StaffScheduleResult,
  ProductStaffResult,
  UndoCheckInResult,
  UndoNoShowPlan,
  UndoNoShowResult,
  DaySchedule,
  SpecialDate,
  SpecialDatesResult,
} from '@/types/reservation'

/** De una fecha a otra, el mismo horario. */
export interface DateRangeOfHours extends Partial<DaySchedule> {
  from: string
  to?: string
}

// Query parameters
export interface ReservationQueryParams {
  page?: number
  pageSize?: number
  status?: string // comma-separated for multiple
  dateFrom?: string
  dateTo?: string
  tableId?: string
  staffId?: string
  productId?: string
  channel?: string
  channels?: string[] // multi-select (preferred over single `channel`)
  search?: string
}

export interface AvailabilityQueryParams {
  date: string
  duration?: number
  partySize?: number
  tableId?: string
  staffId?: string
  productId?: string
  productIds?: string[]
  includeFull?: boolean
  /** También las horas que ya pasaron. */
  includePast?: boolean
  windowSemantics?: 'base'
  reservationId?: string
}

export const reservationService = {
  // ==================== RESERVATIONS ====================

  async getReservations(venueId: string, params: ReservationQueryParams = {}): Promise<PaginatedReservationsResponse> {
    const searchParams = new URLSearchParams()

    if (params.page) searchParams.append('page', params.page.toString())
    if (params.pageSize) searchParams.append('pageSize', params.pageSize.toString())
    if (params.status) searchParams.append('status', params.status)
    if (params.dateFrom) searchParams.append('dateFrom', params.dateFrom)
    if (params.dateTo) searchParams.append('dateTo', params.dateTo)
    if (params.tableId) searchParams.append('tableId', params.tableId)
    if (params.staffId) searchParams.append('staffId', params.staffId)
    if (params.productId) searchParams.append('productId', params.productId)
    // `channels` (multi-select array) takes precedence over single `channel`
    if (params.channels && params.channels.length > 0) {
      searchParams.append('channels', params.channels.join(','))
    } else if (params.channel) {
      searchParams.append('channel', params.channel)
    }
    if (params.search) searchParams.append('search', params.search)

    const queryString = searchParams.toString()
    const url = `/api/v1/dashboard/venues/${venueId}/reservations${queryString ? `?${queryString}` : ''}`

    const response = await api.get(url)
    return response.data
  },

  async getReservation(venueId: string, id: string): Promise<Reservation> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/${id}`)
    return response.data
  },

  /** Con `llave`, repetir el mismo envío devuelve la reserva ya creada en vez de crear otra. */
  async createReservation(venueId: string, data: CreateReservationRequest, llave: string): Promise<Reservation> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations`, data, {
      headers: { 'Idempotency-Key': llave },
      // Mientras guarda no se puede cerrar la ventana: sin plazo, una red colgada la dejaría así.
      timeout: PLAZO_DE_UN_CAMBIO.timeout,
    })
    return response.data
  },

  async updateReservation(venueId: string, id: string, data: UpdateReservationRequest): Promise<Reservation> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/reservations/${id}`, data, PLAZO_DE_UN_CAMBIO)
    return response.data
  },

  // hz:ea4f509b:D2 (r13): con plazo y sin el reenvío automático de `api.ts`. Una respuesta dudosa la enseña la ficha
  // (`esRespuestaDudosa`); si RECEPCIÓN la repite, el SERVIDOR contesta «ya estaba cancelada».
  // hz:0e9fdf20:D4: con `deposit` (qué se hace con lo que ya pagó) lleva además su llave y la hora que enseñaba la pantalla
  // (`expectedStartsAt`): si a la cita la reagendaron, 409 APPOINTMENT_TIME_CHANGED y no cambia nada.
  async cancelReservation(
    venueId: string,
    id: string,
    reason?: string,
    deposit?: DepositAnswer,
    expectedStartsAt?: string,
  ): Promise<Reservation> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/reservations/${id}`, {
      data: reason || deposit ? { reason, deposit, expectedStartsAt } : undefined,
      ...(deposit ? conLlave() : PLAZO_DE_UN_CAMBIO),
    })
    return response.data
  },

  // ==================== STATE TRANSITIONS ====================
  // hz:0e9fdf20:D1: todas con plazo: mientras una va en camino, los botones del anticipo esperan.

  async confirmReservation(venueId: string, id: string): Promise<Reservation> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/confirm`, undefined, PLAZO_DE_UN_CAMBIO)
    return response.data
  },

  /** `answersDepositQuestion`: contesta «¿Qué pasó en la caja?» («Todavía no le cobramos»). El botón suelto no lo manda.
   * `orderError`: la llegada quedó, pero no se abrió su cuenta. Es una clave, no un texto. */
  async checkIn(venueId: string, id: string, answersDepositQuestion?: true): Promise<Reservation & { orderError?: string }> {
    const url = `/api/v1/dashboard/venues/${venueId}/reservations/${id}/check-in`
    const response = await (answersDepositQuestion
      ? api.post(url, { answersDepositQuestion }, conLlave())
      : api.post(url, undefined, PLAZO_DE_UN_CAMBIO))
    return response.data
  },

  /** `expectedCheckedInAt`: la llegada que enseña la pantalla; si la reserva ya trae otra más nueva, el SERVIDOR no la toca. */
  async undoCheckIn(venueId: string, id: string, expectedCheckedInAt: string | null): Promise<UndoCheckInResult> {
    const response = await api.post(
      `/api/v1/dashboard/venues/${venueId}/reservations/${id}/check-in/undo`,
      { expectedCheckedInAt },
      PLAZO_DE_UN_CAMBIO,
    )
    return response.data
  },

  async complete(venueId: string, id: string): Promise<Reservation> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/complete`, undefined, PLAZO_DE_UN_CAMBIO)
    return response.data
  },

  /** `deposit`: qué se hace con lo que ya pagó (hz:0e9fdf20:D4). Sobre una que ya está en «No se presentó», contesta sólo eso; esa ya no
   * cambia de hora. Al marcarla lleva `expectedStartsAt`, como al cancelar. */
  async markNoShow(
    venueId: string,
    id: string,
    answersDepositQuestion?: true,
    deposit?: 'REFUND' | 'KEEP',
    expectedStartsAt?: string,
  ): Promise<Reservation> {
    const url = `/api/v1/dashboard/venues/${venueId}/reservations/${id}/no-show`
    const response = await (answersDepositQuestion || deposit
      ? api.post(url, { answersDepositQuestion, deposit, expectedStartsAt }, conLlave())
      : api.post(url, undefined, PLAZO_DE_UN_CAMBIO))
    return response.data
  },

  // ==================== ANTICIPO QUE PIDE EL PERSONAL (hz:0e9fdf20:D1) ====================

  async requestDeposit(
    venueId: string,
    id: string,
    body: { amount: number; sendWhatsApp: boolean },
  ): Promise<{ reservation: Reservation; payUrl: string | null; whatsapp: EnvioPorWhatsApp }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/deposit-request`, body, conLlave())
    return response.data
  },

  /** No devuelve la reserva: hay que volver a leerla para ver la hora de «Enviada». */
  async sendDepositLink(venueId: string, id: string): Promise<{ whatsapp: EnvioPorWhatsApp }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/deposit-request/send`, undefined, conLlave())
    return response.data
  },

  /** El SERVIDOR vence la liga antes de contestar (hasta 15 s): su plazo es más largo. */
  async removeDepositRequest(venueId: string, id: string): Promise<{ reservation: Reservation }> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/deposit-request`, {
      ...conLlave(),
      timeout: 25_000,
    })
    return response.data
  },

  /** Contesta 200 también si el banco la rechazó: manda `reservation.refundStatus`. */
  async refundDepositRequest(venueId: string, id: string, answersDepositQuestion?: true): Promise<{ reservation: Reservation }> {
    const response = await api.post(
      `/api/v1/dashboard/venues/${venueId}/reservations/${id}/deposit-request/refund`,
      answersDepositQuestion && { answersDepositQuestion },
      conLlave(),
    )
    return response.data
  },

  async settleDepositRequest(venueId: string, id: string): Promise<{ reservation: Reservation }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/deposit-request/settled`, undefined, conLlave())
    return response.data
  },

  /** hz:0e9fdf20:D4: el negocio se queda con lo que pagó quien no vino o canceló. */
  async keepDeposit(venueId: string, id: string): Promise<{ reservation: Reservation }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/deposit-request/keep`, undefined, conLlave())
    return response.data
  },

  // D4 «Sí llegó»: vista previa (no escribe), deshacer y «Marcar resuelto». Permiso `reservations:update`.
  async previewUndoNoShow(venueId: string, id: string): Promise<{ plan: UndoNoShowPlan }> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/no-show/undo`, {
      timeout: PLAZO_DE_UN_CAMBIO.timeout,
    })
    return response.data
  },

  async undoNoShow(venueId: string, id: string, reason?: string): Promise<UndoNoShowResult> {
    const response = await api.post(
      `/api/v1/dashboard/venues/${venueId}/reservations/${id}/no-show/undo`,
      reason ? { reason } : {},
      PLAZO_DE_UN_CAMBIO,
    )
    return response.data
  },

  async resolveNoShowCorrection(venueId: string, id: string, note?: string): Promise<{ resolvedAt: string }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/no-show/undo/resolve`, note ? { note } : {}, {
      repetible: true,
    })
    return response.data
  },

  /** hz:ea4f509b:D2: una reserva de CLASE se mueve a otra clase del mismo servicio (con mapa, con sus lugares). */
  async rescheduleClass(
    venueId: string,
    id: string,
    data: { classSessionId: string; spotIds?: string[]; expectedStartsAt?: string; changeKey?: string },
  ): Promise<Reservation> {
    // hz:ea4f509b:D2: cancela la vieja y reserva la nueva en un paso; responde la reserva NUEVA. Plazo y sin reenvío: como en
    // cancelReservation (si RECEPCIÓN lo repite y ya había quedado, el SERVIDOR contesta RESERVATION_CHANGED).
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/reschedule-class`, data, PLAZO_DE_UN_CAMBIO)
    return response.data
  },

  /** hz:02940462:D1: otro lugar en la MISMA clase. Pedir el que ya tiene contesta igual que la primera vez: repetirlo no hace daño. */
  async changeSpots(venueId: string, id: string, data: { spotIds: string[]; previousSpotIds: string[] }): Promise<{ spotIds: string[] }> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/spots`, data, PLAZO_DE_UN_CAMBIO)
    return response.data
  },

  async reschedule(venueId: string, id: string, data: RescheduleRequest): Promise<Reservation> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/${id}/reschedule`, data, PLAZO_DE_UN_CAMBIO)
    return response.data
  },

  // ==================== STATS / CALENDAR / AVAILABILITY ====================

  async getStats(venueId: string, dateFrom: string, dateTo: string): Promise<ReservationStats> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/stats?dateFrom=${dateFrom}&dateTo=${dateTo}`)
    return response.data
  },

  async getCalendar(
    venueId: string,
    dateFrom: string,
    dateTo: string,
    groupBy?: 'table' | 'staff',
  ): Promise<{ reservations: Reservation[]; grouped?: Record<string, Reservation[]> }> {
    const params = new URLSearchParams({ dateFrom, dateTo })
    if (groupBy) params.append('groupBy', groupBy)
    // D112: también terminadas, «no llegó» y canceladas; el calendario las filtra con «Atributos de la cita». Un SERVIDOR
    // anterior ignora el parámetro y manda sólo las activas, como siempre.
    params.append('allStatuses', '1')
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/calendar?${params}`)
    return response.data
  },

  async getAvailability(venueId: string, params: AvailabilityQueryParams): Promise<{ date: string; slots: AvailableSlot[] }> {
    const searchParams = new URLSearchParams({ date: params.date })
    if (params.duration) searchParams.append('duration', params.duration.toString())
    if (params.partySize) searchParams.append('partySize', params.partySize.toString())
    if (params.tableId) searchParams.append('tableId', params.tableId)
    if (params.staffId) searchParams.append('staffId', params.staffId)
    if (params.productId) searchParams.append('productId', params.productId)
    if (params.productIds?.length) searchParams.append('productIds', params.productIds.join(','))
    if (params.includeFull !== undefined) searchParams.append('includeFull', String(params.includeFull))
    if (params.includePast) searchParams.append('includePast', 'true')
    if (params.windowSemantics) searchParams.append('windowSemantics', params.windowSemantics)
    if (params.reservationId) searchParams.append('reservationId', params.reservationId)

    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/availability?${searchParams}`, {
      // Crear cita espera esta lista para guardar: una red colgada no la deja así.
      timeout: 15_000,
    })
    return response.data
  },

  // ==================== WAITLIST ====================

  async getWaitlist(venueId: string, status?: string): Promise<WaitlistEntry[]> {
    const url = status
      ? `/api/v1/dashboard/venues/${venueId}/reservations/waitlist?status=${status}`
      : `/api/v1/dashboard/venues/${venueId}/reservations/waitlist`
    const response = await api.get(url)
    return response.data
  },

  async addToWaitlist(
    venueId: string,
    data: {
      customerId?: string
      guestName?: string
      guestPhone?: string
      partySize?: number
      desiredStartAt: string
      desiredEndAt?: string
      notes?: string
    },
  ): Promise<WaitlistEntry> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/waitlist`, data)
    return response.data
  },

  async removeFromWaitlist(venueId: string, entryId: string): Promise<void> {
    await api.delete(`/api/v1/dashboard/venues/${venueId}/reservations/waitlist/${entryId}`)
  },

  async promoteWaitlist(venueId: string, entryId: string, reservationId: string): Promise<WaitlistEntry> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/waitlist/${entryId}/promote`, { reservationId })
    return response.data
  },

  // ==================== SETTINGS ====================

  async getSettings(venueId: string): Promise<ReservationSettings> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/settings`, { timeout: 15_000 })
    return response.data
  },

  async updateSettings(venueId: string, data: Partial<ReservationSettings>): Promise<ReservationSettings> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/reservations/settings`, data)
    return response.data
  },

  // El horario de un solo día (o de `from` a `to`). Repetir el mismo guardado deja lo mismo.
  async getSpecialDates(venueId: string): Promise<{ specialDates: SpecialDate[] }> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/special-dates`, { timeout: 15_000 })
    return response.data
  },

  /** Lo que contestaría al guardar (o al quitar, con `remove`), sin guardar nada. */
  async previewSpecialDates(
    venueId: string,
    data: DateRangeOfHours & { remove?: boolean },
    signal?: AbortSignal,
  ): Promise<SpecialDatesResult> {
    const response = await api.post(`/api/v1/dashboard/venues/${venueId}/reservations/special-dates/preview`, data, {
      timeout: 15_000,
      signal,
    })
    return response.data
  },

  async setSpecialDates(venueId: string, data: DateRangeOfHours & { version: string }): Promise<SpecialDatesResult> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/reservations/special-dates`, data)
    return response.data
  },

  async removeSpecialDates(venueId: string, params: { from: string; to?: string; version: string }): Promise<SpecialDatesResult> {
    const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/reservations/special-dates`, { params })
    return response.data
  },

  async getStaffSchedule(venueId: string, staffVenueId: string): Promise<StaffScheduleResult> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/staff/${staffVenueId}/schedule`)
    return response.data
  },

  async replaceStaffSchedule(venueId: string, staffVenueId: string, data: StaffSchedulePayload): Promise<StaffScheduleResult> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/reservations/staff/${staffVenueId}/schedule`, data)
    return response.data
  },

  async getProductStaff(venueId: string, productId: string, config?: Partial<ConfigDeLectura>): Promise<ProductStaffResult> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/reservations/products/${productId}/staff`, {
      timeout: 15_000,
      ...config,
    })
    return response.data
  },

  /** `vistos`: la lista que se veía al guardar; si ya cambió, el SERVIDOR no la pisa y contesta 409. */
  async replaceProductStaff(venueId: string, productId: string, staffVenueIds: string[], vistos: string[]): Promise<ProductStaffResult> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/reservations/products/${productId}/staff`, {
      staffVenueIds,
      expectedStaffVenueIds: vistos,
    })
    return response.data
  },
}

export default reservationService
