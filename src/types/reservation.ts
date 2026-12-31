import type { LayoutConfig } from '@/pages/Menu/Services/ClassLayoutEditor'
// Reservation Types

export type ReservationStatus = 'PENDING' | 'CONFIRMED' | 'CHECKED_IN' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW'
export type ReservationChannel = 'DASHBOARD' | 'WEB' | 'PHONE' | 'WHATSAPP' | 'APP' | 'WALK_IN' | 'THIRD_PARTY'
export type DepositStatus = 'PENDING' | 'CARD_HOLD' | 'PAID' | 'REFUNDED' | 'FORFEITED' | 'EXPIRED' | 'DISPUTED'
export type WaitlistStatus = 'WAITING' | 'NOTIFIED' | 'PROMOTED' | 'CANCELLED' | 'EXPIRED'

/** hz:0e9fdf20:D1: qué pasó con el WhatsApp de la liga del anticipo. */
export type EnvioPorWhatsApp = 'SENT' | 'FAILED' | 'NO_PHONE' | 'NOT_SENT'

/** hz:0e9fdf20:D4: qué se hace con lo que el cliente ya pagó en línea: se le devuelve, se lo queda el negocio o ya se descontó en la caja. */
export type DepositAnswer = 'REFUND' | 'KEEP' | 'SETTLED'

/** Lo que hoy se puede contestar sobre ese dinero. Lo decide el SERVIDOR; aquí sólo se pinta. */
export interface DepositDecision {
  amount: string
  /** Vacío: hoy no se pregunta nada. */
  options: Array<DepositAnswer | 'NOT_CHARGED' | 'CHARGED_REMAINDER' | 'CHARGED_ALL' | 'NO_SHOW'>
  /** Qué pasa con el dinero si se cancela ahora; null = ya no se puede cancelar. */
  onCancel: 'REFUND' | 'ASK' | null
  /** Vacío, salvo con `onCancel: 'ASK'`. */
  cancelOptions: DepositAnswer[]
  /** Qué se contesta al marcar «No se presentó»; vacío = no se pregunta. */
  noShowOptions: Array<'REFUND' | 'KEEP'>
}

export interface Reservation {
  id: string
  venueId: string
  confirmationCode: string
  cancelSecret: string
  status: ReservationStatus
  channel: ReservationChannel
  startsAt: string
  endsAt: string
  duration: number
  customerId: string | null
  customer: {
    id: string
    firstName: string
    lastName: string
    phone: string | null
    email: string | null
  } | null
  guestName: string | null
  guestPhone: string | null
  guestEmail: string | null
  partySize: number
  tableId: string | null
  table: {
    id: string
    number: string
    capacity: number
  } | null
  productId: string | null
  product: {
    id: string
    name: string
    price: number | null
    /** Mapa de lugares de la clase (Ajustes del servicio); `null` = sin mapa. Opcional: un server viejo no lo manda. */
    layoutConfig?: LayoutConfig | null
  } | null
  /** Lugares apartados (ids del mapa). Opcional: un server viejo no lo manda. */
  spotIds?: string[]
  /** Ordered list of product ids for multi-service appointments (Square
   *  pattern): lead service in `productId`, full list here. */
  productIds?: string[]
  /** Resolved services for the reservation, in booking order. The backend
   *  resolves these from `productIds` (which is a scalar text[], not a
   *  relation) so the detail view can list EVERY booked service — not just
   *  the lead `product`. Empty/undefined for table-only reservations. */
  services?: Array<{
    id: string
    name: string
    price: number | null
    duration: number | null
  }>
  /** Picked modifiers per service (Vagaro-style add-ons). Surfaced so the
   *  cashier sees the full breakdown ("Manicura + Esmalte +$150") at the
   *  reservation detail. Each row is tagged with productId for multi-service
   *  bookings. Denormalized name/price preserved if the source Modifier is
   *  later deleted. */
  modifiers?: Array<{
    id: string
    productId: string
    name: string | null
    quantity: number
    price: number
    createdAt: string
  }>
  classSessionId: string | null
  assignedStaffId: string | null
  assignedStaff: {
    id: string
    firstName: string
    lastName: string
  } | null
  createdById: string | null
  createdBy: {
    id: string
    firstName: string
    lastName: string
  } | null
  /** hz:97e5caff:D1: su cuenta, si sigue sin cobrar. null = no debe nada; ausente = no se sabe (server anterior). */
  unpaidOrder?: { id: string; orderNumber: string; amountDueCents: number; paidCents?: number; isTableOrder: boolean } | null
  /** hz:db4e970e:D1: ya llegó y por qué no se cambia quién la atendió. null = sí se puede; ausente = no se puede (server anterior). */
  staffLocked?: { code: 'ORDER_CLOSED' | 'ORDER_SHARED'; orderNumber: string } | null
  depositAmount: number | null
  depositStatus: DepositStatus | null
  /** hz:ea4f509b:D2: la devolución del depósito al cancelar. Opcionales: un server previo no los manda. */
  refundStatus?: 'PENDING' | 'SUCCEEDED' | 'FAILED' | null
  refundFailedReason?: string | null
  /** hz:0e9fdf20:D1: el anticipo que pidió el personal (con fecha aquí; un depósito en línea va en null). Opcionales: un server previo no los manda. */
  depositRequestedAt?: string | null
  depositPaidAt?: string | null
  depositLinkSentAt?: string | null
  depositSettledAt?: string | null
  /** hz:0e9fdf20:D24: lo dejó en la caja del punto de venta, y así se le devuelve; null, en línea. Opcional: un server previo no lo manda. */
  depositPaidWith?: 'CASH' | 'TRANSFER' | null
  /** Sólo en la ficha: quién lo recibió, si todavía se puede devolver ahí y quién lo devolvió. */
  depositAtRegister?: {
    paidWith: 'CASH' | 'TRANSFER'
    receivedBy: string | null
    receivedAt: string | null
    canPayBack: boolean
    returnedBy: string | null
    returnedAt: string | null
  } | null
  /** La liga para pagarlo; null si ya no se puede pagar. */
  depositPayUrl?: string | null
  /** Si el pedido todavía se puede pagar y, si no, por qué (código del SERVIDOR). */
  depositPayable?: { ok: boolean; motivo: string | null }
  /** Si se puede pedir un anticipo, por qué no (texto y código del SERVIDOR) y de cuánto a cuánto. */
  depositRequestable?: {
    ok: boolean
    motivo: string | null
    code?: string | null
    min?: number | string | null
    max: number | string | null
  }
  /** «¿Qué pasó en la caja?»: pagado y nadie lo ha usado. */
  depositQuestion?: { amount: string; since: string; orderWithoutDeposit: { id: string; orderNumber: string } | null } | null
  /** hz:0e9fdf20:D4: null = no hay nada que decidir sobre lo que pagó; ausente = no se sabe (server anterior). */
  depositDecision?: DepositDecision | null
  /** Si «Devolver» se ofrece aparte; ausente = server anterior. */
  depositRefundable?: boolean
  confirmedAt: string | null
  checkedInAt: string | null
  completedAt: string | null
  cancelledAt: string | null
  noShowAt: string | null
  cancelledBy: string | null
  cancellationReason: string | null
  specialRequests: string | null
  internalNotes: string | null
  tags: string[]
  statusLog: StatusLogEntry[] | null
  /** Asistencia verificada: cómo llegó y quién la marcó si fue a mano. Opcionales: un server previo no los manda. */
  checkInMethod?: CheckInMethod | null
  checkedInBy?: { id: string; firstName: string; lastName: string } | null
  /** D4: la corrección «Sí llegó» de esta reserva (una sola por reserva). `null`/ausente = nunca se corrigió (o server anterior). */
  noShowCorrection?: NoShowCorrectionSummary | null
  /** hz:ea4f509b:D2: si se cambió a otra clase, esta quedó cancelada y apunta a la nueva. Ausente = server anterior. */
  changedToReservationId?: string | null
  createdAt: string
  updatedAt: string
}

export interface StatusLogEntry {
  status: ReservationStatus
  at: string
  by: string | null
  /** D6 (16-nov): el nombre corto de quien hizo el cambio (lo pone el SERVIDOR). Opcional: un servidor anterior no lo manda. */
  byName?: string | null
  reason?: string
  /** D4: la entrada que corrige un «No asistió» trae `'NO_SHOW'`. */
  correctionOf?: 'NO_SHOW'
  /** Asistencia verificada (16-nov-2026): cómo se demostró la llegada. Opcional: entradas viejas no lo traen. */
  method?: CheckInMethod
}

/** Cómo se demostró una llegada (espejo del enum del servidor `ReservationCheckInMethod`). */
export type CheckInMethod = 'QR' | 'PHONE' | 'STAFF' | 'KIOSK_LIST' | 'KIOSK_CODE' | 'PASS'

/** Lo que una persona tiene que resolver después de «Sí llegó» (los textos viven en `undoNoShow.pending.*`). */
export type NoShowPending = 'CREDIT_NOT_RECONSUMED' | 'CLASS_UNPAID' | 'FEE_CAPTURED'

export interface NoShowCorrectionSummary {
  pending: string[]
  resolvedAt: string | null
  source: string
  createdAt: string
  /** Nombre corto de quien la hizo; `null` si no hay persona (p. ej. el kiosco). Ausente = server anterior. */
  actorName?: string | null
}

/** Qué revierte «Sí llegó» (vista previa y resultado). */
export interface UndoNoShowPlan {
  creditToReconsume: number
  clearFee: boolean
  restoreDeposit: boolean
  pending: NoShowPending[]
  /** Montos y paquete para decirlo en la confirmación; `null` o ausentes (un plan guardado antes de existir) = texto genérico. */
  feeAmount?: number | null
  depositAmount?: number | null
  packName?: string | null
}

export interface UndoNoShowResult {
  outcome: 'UNDONE' | 'ALREADY_UNDONE'
  reservation: Reservation
  plan: UndoNoShowPlan
  correction: { id: string; pending: string[]; resolvedAt: string | null }
  /** Lugares que tenía y ya ocupa otra reserva: no se le regresan (hz:ea4f509b:D2). */
  lugaresQuitados?: string[]
  /** Con el anticipo pagado, la corrección abre su cuenta; aquí dice que no se pudo. Es una clave, no un texto. */
  orderError?: string
}

/** Respuesta de «Deshacer llegada». `cancelledOrder`: la cuenta sin cobrar que abrió la llegada y se canceló con ella. */
export interface UndoCheckInResult {
  outcome: 'UNDONE' | 'ALREADY_UNDONE'
  reservation: Reservation
  cancelledOrder: { id: string; orderNumber: string } | null
}

export interface WaitlistEntry {
  id: string
  venueId: string
  customerId: string | null
  customer: {
    id: string
    firstName: string
    lastName: string
    phone: string | null
  } | null
  guestName: string | null
  guestPhone: string | null
  partySize: number
  desiredStartAt: string
  desiredEndAt: string | null
  status: WaitlistStatus
  position: number
  notifiedAt: string | null
  responseDeadline: string | null
  promotedReservationId: string | null
  promotedReservation: {
    id: string
    confirmationCode: string
    status: ReservationStatus
  } | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface ReservationStats {
  total: number
  byStatus: Record<ReservationStatus, number>
  byChannel: Record<ReservationChannel, number>
  noShowRate: number
}

export interface AvailableSlot {
  startsAt: string
  endsAt: string
  availableTables: { id: string; number: string; capacity: number }[]
  availableStaff: { id: string; firstName: string; lastName: string }[]
  available?: false
  reason?: 'FULL'
}

export interface DaySchedule {
  enabled: boolean
  ranges: { open: string; close: string }[]
}

export interface OperatingHours {
  monday: DaySchedule
  tuesday: DaySchedule
  wednesday: DaySchedule
  thursday: DaySchedule
  friday: DaySchedule
  saturday: DaySchedule
  sunday: DaySchedule
}

/** Un día con su propio horario, que le gana al de su día de la semana (hz:nube0000:na2e9b25). `date`: «2027-01-01», del negocio. */
export interface SpecialDate extends DaySchedule {
  date: string
}

/** Las reservas activas que quedan fuera del horario de esos días. Nadie las cancela: hay que avisarles. */
export interface ReservationsOutside {
  /** El exacto; `reservations` trae a lo más 500. */
  total: number
  /** Se manda al guardar: si ya cambió quién queda fuera, el SERVIDOR contesta 409 y no guarda. */
  version: string
  reservations: Array<{
    id: string
    confirmationCode: string
    startsAt: string
    partySize: number
    name: string | null
    service: string | null
  }>
}

export interface SpecialDatesResult {
  specialDates: SpecialDate[]
  outside: ReservationsOutside
}

/** hz:15ec4b14:D14: una cita próxima que frenó prender «Personal disponible» porque nadie la atiende. */
export interface CitaSinNadie {
  id: string
  confirmationCode: string
  status: ReservationStatus
  startsAt: string
  productId: string | null
  serviceName: string | null
  customerName: string | null
}

/** Hasta 50 citas, las más próximas primero, y cuántas son en total. */
export interface CitasSinNadie {
  total: number
  reservations: CitaSinNadie[]
}

export interface ReservationSettings {
  /** Servicios de cita que nadie tiene asignados. Opcional: un SERVIDOR de antes no los manda. */
  servicesWithoutStaff?: Array<{ id: string; name: string }>
  /** «Calendario» sale en todas las cajas de la sucursal (hz:d3f49dab:D1). Un SERVIDOR de antes no lo manda. */
  calendarInPos?: boolean
  scheduling: {
    slotIntervalMin: number
    defaultDurationMin: number
    /** Cuánto dura una mesa reservada en línea; `null` = automática, según el grupo. Un SERVIDOR de antes no la manda. */
    tableDurationMin?: number | null
    autoConfirm: boolean
    maxAdvanceDays: number
    minNoticeMin: number
    noShowGraceMin: number
    nightlyOutreachEnabled?: boolean
    pacingMaxPerSlot: number | null
    onlineCapacityPercent: number
    /** Optional while older API versions are still in the rollout window. */
    capacityMode?: 'pacing' | 'per_staff'
  }
  deposits: {
    enabled: boolean
    mode: 'none' | 'card_hold' | 'deposit' | 'prepaid'
    percentageOfTotal: number | null
    fixedAmount: number | null
    requiredForPartySizeGte: number | null
    /** Minutos para pagar el depósito, a pesar del nombre. El panel no lo enseña ni lo manda: mandarlo vacío lo borraba. */
    paymentWindowHrs?: number | null
  }
  cancellation: {
    allowCustomerCancel: boolean
    minHoursBeforeStart: number | null
    forfeitDeposit: boolean
    noShowFeePercent: number | null
    allowCustomerReschedule?: boolean
    creditRefundMode?: 'NEVER' | 'ALWAYS' | 'TIME_BASED'
    creditFreeRefundHoursBefore?: number
    creditLateRefundPercent?: number
    creditNoShowRefund?: boolean
  }
  waitlist: {
    enabled: boolean
    maxSize: number
    priorityMode: 'fifo' | 'party_size' | 'broadcast'
    /** Guardada, sin uso: el SERVIDOR no avisa a la lista de espera (hz:0ce0cab8:D12). El panel ya no la enseña ni la manda. */
    notifyWindowMin?: number
  }
  reminders: {
    enabled: boolean
    channels: string[]
    minutesBefore: number[]
  }
  publicBooking: {
    enabled: boolean
    /** Optional while older API versions are still in the rollout window. */
    showStaffPicker?: boolean
    requirePhone: boolean
    requireEmail: boolean
    /**
     * El cliente debe iniciar sesión o registrarse antes de reservar. El server y el widget
     * ya lo respetaban desde antes; el dashboard NUNCA lo expuso, así que sólo se podía
     * prender por API. Es además el prerequisito de `requireCustomerApproval`.
     */
    requireAccount?: boolean
    /** Fase 1: el negocio aprueba a mano a cada cliente nuevo. Exige `requireAccount`. */
    requireCustomerApproval?: boolean
  }
  payments?: {
    appointmentUpfrontDefault: 'required' | 'at_venue' | 'optional'
    classUpfrontDefault: 'required' | 'at_venue' | 'optional'
  }
  /**
   * Google Calendar sync settings — controls how Avoqado pushes reservations
   * and class sessions out to the connected venue calendar. Optional because
   * pre-Phase-3 dashboards may not surface it.
   */
  googleCalendar?: {
    /**
     * How much customer-identifying detail Avoqado includes in the event
     * title and description pushed to Google Calendar:
     * - MINIMAL: generic title "Reserva Avoqado", no description
     * - SERVICE: includes the service name only
     * - FULL: service + customer name + notes (default — matches server)
     */
    eventDetailLevel?: 'MINIMAL' | 'SERVICE' | 'FULL'
  }
  operatingHours: OperatingHours
  /** Lo que topa las reservas de MESA en línea (hz:dfe25992:D22). Sólo en los giros que reciben mesas, y con un SERVIDOR que ya lo manda. */
  mesasEnLinea?: {
    mesas: number
    lugares: number
    /** Mesas activas que no dicen para cuántas personas son: no cuentan. */
    sinPersonas: number
    /** Tiene servicios, clases o eventos activos: su página ofrece eso y no mesas. */
    ofreceServicios: boolean
  }
  /**
   * Computed (read-only, backend-provided) capability flag: whether the venue can
   * actually collect money online (has a chargeable e-commerce merchant). Drives
   * disabling the deposit/upfront selects + the "connect an e-commerce provider"
   * banner. Optional because older backends don't send it (client falls back to a
   * Stripe Connect check).
   */
  canChargeOnline?: boolean
}

export interface PaginatedReservationsResponse {
  data: Reservation[]
  meta: {
    total: number
    page: number
    pageSize: number
    totalPages: number
  }
}

export interface CreateReservationRequest {
  startsAt: string
  endsAt: string
  duration: number
  channel?: ReservationChannel
  customerId?: string
  guestName?: string
  guestPhone?: string
  guestEmail?: string
  partySize?: number
  tableId?: string
  productId?: string
  productIds?: string[]
  assignedStaffId?: string
  windowSemantics?: 'base'
  allowOverCapacity?: boolean
  specialRequests?: string
  internalNotes?: string
  tags?: string[]
}

export interface StaffScheduleException {
  startDate: string
  endDate: string
  kind: 'OFF' | 'HOURS'
  startTime?: string
  endTime?: string
  note?: string
}

export interface StaffSchedulePayload {
  weekly: OperatingHours | null
  exceptions: StaffScheduleException[]
}

export interface StaffScheduleResult extends StaffSchedulePayload {
  staffVenueId: string
}

export interface ProductStaffResult {
  productId: string
  /** `false`: está apagado, archivado o no es de citas; una cita ya hecha con él la atiende cualquiera. */
  requiresStaff?: boolean
  staffVenueIds: string[]
  staff: Array<{ staffVenueId: string; staffId: string }>
  explicit: boolean
}

export interface UpdateReservationRequest {
  startsAt?: string
  endsAt?: string
  duration?: number
  guestName?: string
  guestPhone?: string
  guestEmail?: string | null
  partySize?: number
  tableId?: string | null
  productId?: string | null
  assignedStaffId?: string | null
  /** Hora, persona y servicios que se estaban viendo al cambiar a quien la atiende: si ya cambiaron, 409 `APPOINTMENT_CHANGED`. */
  expectedStartsAt?: string
  expectedStaffId?: string | null
  expectedProductIds?: string[]
  specialRequests?: string | null
  internalNotes?: string | null
  tags?: string[]
}

export type RescheduleNotificationChannel = 'push' | 'whatsapp' | 'email' | 'none'

export interface RescheduleRequest {
  startsAt: string
  endsAt: string
  notificationChannel?: RescheduleNotificationChannel
  customMessage?: string
  /** hz:4088e050:D3: los minutos que eligió la persona. Sin ella, donde se agenda por profesionista el SERVIDOR conserva los de la cita. */
  duration?: number
  /**
   * hz:4088e050:D6: el horario del que se partió, tal cual lo mandó el SERVIDOR. Si alguien ya se lo cambió, no guarda y contesta 409
   * `APPOINTMENT_TIME_CHANGED` con el de hoy en su texto. Un SERVIDOR anterior lo ignora.
   */
  expectedStartsAt?: string
  expectedEndsAt?: string
}
