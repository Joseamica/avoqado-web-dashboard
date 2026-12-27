import api from '@/api'
import { DateTime } from 'luxon'
import { getIntlLocale } from '@/utils/i18n-locale'

// ===== TYPES =====

export interface Notification {
  id: string
  type: NotificationType
  title: string
  message: string
  actionUrl?: string
  actionLabel?: string
  entityType?: string
  entityId?: string
  metadata?: any
  isRead: boolean
  readAt?: string
  priority: NotificationPriority
  channels: NotificationChannel[]
  sentAt?: string
  createdAt: string
  updatedAt: string
  recipient: {
    id: string
    firstName: string
    lastName: string
    email: string
  }
  venue?: {
    id: string
    name: string
    slug: string
  }
  /** Sólo en el aviso que llega por socket (la lista trae `venue`). */
  venueId?: string
}

export interface NotificationPreference {
  id: string
  staffId: string
  venueId?: string
  type: NotificationType
  enabled: boolean
  channels: NotificationChannel[]
  priority: NotificationPriority
  quietStart?: string
  quietEnd?: string
  createdAt: string
  updatedAt: string
}

export interface NotificationFilters {
  isRead?: boolean
  type?: NotificationType
  priority?: NotificationPriority
  entityType?: string
  startDate?: string
  endDate?: string
}

export interface PaginationOptions {
  page?: number
  limit?: number
  sortBy?: 'createdAt' | 'updatedAt' | 'priority'
  sortOrder?: 'asc' | 'desc'
}

export interface NotificationsResponse {
  notifications: Notification[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
  unreadCount: number
}

export interface CreateNotificationDto {
  recipientId: string
  venueId?: string
  type: NotificationType
  title: string
  message: string
  actionUrl?: string
  actionLabel?: string
  entityType?: string
  entityId?: string
  metadata?: any
  priority?: NotificationPriority
  channels?: NotificationChannel[]
}

export interface BulkNotificationDto {
  recipientIds: string[]
  venueId?: string
  type: NotificationType
  title: string
  message: string
  actionUrl?: string
  actionLabel?: string
  priority?: NotificationPriority
}

export interface VenueNotificationDto {
  type: NotificationType
  title: string
  message: string
  actionUrl?: string
  actionLabel?: string
  priority?: NotificationPriority
  roles?: string[]
}

// Enums
export enum NotificationType {
  // Order notifications
  NEW_ORDER = 'NEW_ORDER',
  ORDER_UPDATED = 'ORDER_UPDATED',
  ORDER_READY = 'ORDER_READY',
  ORDER_CANCELLED = 'ORDER_CANCELLED',

  // Payment notifications
  PAYMENT_RECEIVED = 'PAYMENT_RECEIVED',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
  REFUND_PROCESSED = 'REFUND_PROCESSED',

  // Review notifications
  NEW_REVIEW = 'NEW_REVIEW',
  BAD_REVIEW = 'BAD_REVIEW',
  REVIEW_RESPONSE_NEEDED = 'REVIEW_RESPONSE_NEEDED',

  // Staff notifications
  SHIFT_REMINDER = 'SHIFT_REMINDER',
  ATTENDANCE_LATE = 'ATTENDANCE_LATE',
  SHIFT_ENDED = 'SHIFT_ENDED',
  NEW_STAFF_JOINED = 'NEW_STAFF_JOINED',

  // System notifications
  POS_DISCONNECTED = 'POS_DISCONNECTED',
  POS_RECONNECTED = 'POS_RECONNECTED',
  LOW_INVENTORY = 'LOW_INVENTORY',
  SYSTEM_MAINTENANCE = 'SYSTEM_MAINTENANCE',
  FEATURE_UPDATED = 'FEATURE_UPDATED',

  // Report notifications
  DAILY_SALES_SUMMARY = 'DAILY_SALES_SUMMARY',
  EXPORT_READY = 'EXPORT_READY',

  // Reservation notifications (D4: «Sí llegó»)
  RESERVATION_NO_SHOW_SUMMARY = 'RESERVATION_NO_SHOW_SUMMARY',
  RESERVATION_NEEDS_REVIEW = 'RESERVATION_NEEDS_REVIEW',
  // hz:dfe25992:D34: reservaron, cambiaron o cancelaron una mesa en línea.
  RESERVATION_ONLINE_TABLE = 'RESERVATION_ONLINE_TABLE',

  // Admin notifications
  VENUE_APPROVAL_NEEDED = 'VENUE_APPROVAL_NEEDED',
  VENUE_SUSPENDED = 'VENUE_SUSPENDED',
  HIGH_COMMISSION_ALERT = 'HIGH_COMMISSION_ALERT',
  REVENUE_MILESTONE = 'REVENUE_MILESTONE',
  // Plan Básico: la preferencia de los avisos SIN cobro («Tu prueba termina/terminó», «Tu Pro terminó»). Reservado: nadie manda
  // avisos con este tipo; sólo se guarda su preferencia, siempre con sus canales explícitos.
  SUBSCRIPTION_CANCELLED = 'SUBSCRIPTION_CANCELLED',

  // General
  ANNOUNCEMENT = 'ANNOUNCEMENT',
  REMINDER = 'REMINDER',
  ALERT = 'ALERT',
}

export enum NotificationPriority {
  LOW = 'LOW',
  NORMAL = 'NORMAL',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum NotificationChannel {
  IN_APP = 'IN_APP',
  EMAIL = 'EMAIL',
  SMS = 'SMS',
  PUSH = 'PUSH',
  WEBHOOK = 'WEBHOOK',
}

// ===== API FUNCTIONS =====

/**
 * La campana es por negocio: con `x-venue-id` el servidor devuelve sólo los avisos de ese negocio más los anuncios de
 * plataforma de la persona; sin él, todo lo de la persona (pantallas de organización).
 */
function headerDeNegocio(venueId?: string): Record<string, string> {
  return venueId ? { 'x-venue-id': venueId } : {}
}

/**
 * Get user notifications
 */
export async function getNotifications(
  filters: NotificationFilters = {},
  pagination: PaginationOptions = {},
  venueId?: string,
): Promise<NotificationsResponse> {
  const params = {
    ...filters,
    ...pagination,
  }

  const response = await api.get('/api/v1/dashboard/notifications', { params, headers: headerDeNegocio(venueId) })
  return response.data.data
}

/**
 * Get unread notifications count
 */
export async function getUnreadCount(venueId?: string): Promise<{ count: number }> {
  const response = await api.get('/api/v1/dashboard/notifications/unread-count', { headers: headerDeNegocio(venueId) })
  return response.data.data
}

/**
 * Mark notification as read
 */
export async function markAsRead(notificationId: string): Promise<Notification> {
  const response = await api.patch(`/api/v1/dashboard/notifications/${notificationId}/read`)
  return response.data.data
}

/**
 * Mark all notifications as read
 */
export async function markAllAsRead(venueId?: string): Promise<{ count: number }> {
  const response = await api.patch('/api/v1/dashboard/notifications/mark-all-read', undefined, { headers: headerDeNegocio(venueId) })
  return response.data.data
}

/**
 * Delete notification
 */
/**
 * Vacía el buzón completo.
 *
 * 🔴 "Seleccionar todo" sólo marcaba las 20 cargadas en pantalla: se borraban 20, la
 * lista se rellenaba y parecía que nada pasaba. Esto borra de verdad todas.
 */
export async function deleteAllNotifications(venueId?: string): Promise<{ deleted: number }> {
  const response = await api.delete('/api/v1/dashboard/notifications', { headers: headerDeNegocio(venueId) })
  return response.data?.data ?? { deleted: 0 }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  await api.delete(`/api/v1/dashboard/notifications/${notificationId}`)
}

/**
 * Get notification preferences
 */
export async function getPreferences(venueId?: string | null): Promise<NotificationPreference[]> {
  const headers: Record<string, string> = {}
  if (venueId) headers['x-venue-id'] = venueId
  const response = await api.get('/api/v1/dashboard/notifications/preferences', { headers })
  return response.data.data
}

/**
 * Preferencia de la PERSONA (global, no por negocio) de recibir por correo los anuncios de Avoqado.
 * Sin `x-venue-id` a propósito.
 */
const ANNOUNCEMENT_EMAIL_URL = '/api/v1/dashboard/notifications/preferences/announcement-email'

export async function getAnnouncementEmailPreference(): Promise<{ enabled: boolean }> {
  const response = await api.get(ANNOUNCEMENT_EMAIL_URL)
  return response.data.data
}

export async function setAnnouncementEmailPreference(enabled: boolean): Promise<{ enabled: boolean }> {
  const response = await api.put(ANNOUNCEMENT_EMAIL_URL, { enabled })
  return response.data.data
}

/**
 * Update notification preferences
 */
export async function updatePreferences(
  preference: {
    type: NotificationType
    enabled?: boolean
    channels?: NotificationChannel[]
    priority?: NotificationPriority
    quietStart?: string
    quietEnd?: string
  },
  venueId?: string | null,
): Promise<NotificationPreference> {
  const headers: Record<string, string> = {}
  if (venueId) headers['x-venue-id'] = venueId
  const response = await api.put('/api/v1/dashboard/notifications/preferences', preference, { headers })
  return response.data.data
}

/**
 * Atomically update many notification preferences at once.
 *
 * Used by the master channel toggle (turn Email/Web on or off for every type).
 * The whole batch is applied server-side in one transaction, so a partial
 * failure can't leave the toggle "stuck" on with a lower count after refresh.
 */
export async function updateManyPreferences(
  preferences: Array<{
    type: NotificationType
    enabled?: boolean
    channels?: NotificationChannel[]
    priority?: NotificationPriority
    quietStart?: string
    quietEnd?: string
  }>,
  venueId?: string | null,
): Promise<NotificationPreference[]> {
  const headers: Record<string, string> = {}
  if (venueId) headers['x-venue-id'] = venueId
  const response = await api.put('/api/v1/dashboard/notifications/preferences/bulk', { preferences }, { headers })
  return response.data.data
}

/**
 * Get available notification types
 */
export async function getNotificationTypes(): Promise<{ types: Array<{ value: string; label: string }> }> {
  const response = await api.get('/api/v1/dashboard/notifications/types')
  return response.data.data
}

// ===== ADMIN FUNCTIONS =====

/**
 * Create a notification (admin only)
 */
export async function createNotification(data: CreateNotificationDto): Promise<Notification> {
  const response = await api.post('/api/v1/dashboard/notifications', data)
  return response.data.data
}

/**
 * Send bulk notifications (admin only)
 */
export async function sendBulkNotification(data: BulkNotificationDto): Promise<{
  sent: number
  notifications: Notification[]
}> {
  const response = await api.post('/api/v1/dashboard/notifications/bulk', data)
  return response.data.data
}

/**
 * Send notification to venue staff (admin only)
 */
export async function sendVenueNotification(
  venueId: string,
  data: VenueNotificationDto,
): Promise<{
  sent: number
  notifications: Notification[]
}> {
  const response = await api.post(`/api/v1/dashboard/notifications/venue/${venueId}`, data)
  return response.data.data
}

// ===== UTILITY FUNCTIONS =====

/**
 * Format notification type for display
 */
export function formatNotificationType(type: NotificationType): string {
  // Convert enum to readable format (e.g., NEW_ORDER -> New Order)
  return type
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, l => l.toUpperCase())
}

/**
 * Format notification priority for display
 */
export function formatNotificationPriority(priority: NotificationPriority): string {
  // Convert enum to readable format (e.g., HIGH -> High)
  return priority.charAt(0).toUpperCase() + priority.slice(1).toLowerCase()
}

/**
 * Get notification priority color
 */
export function getNotificationPriorityColor(priority: NotificationPriority): string {
  switch (priority) {
    case NotificationPriority.LOW:
      return 'text-muted-foreground'
    case NotificationPriority.NORMAL:
      return 'text-blue-500 dark:text-blue-400'
    case NotificationPriority.HIGH:
      return 'text-orange-500 dark:text-orange-400'
    case NotificationPriority.URGENT:
      return 'text-destructive'
    default:
      return 'text-muted-foreground'
  }
}

/**
 * Get notification priority icon
 */
export function getNotificationPriorityIcon(priority: NotificationPriority): string {
  switch (priority) {
    case NotificationPriority.LOW:
      return 'info'
    case NotificationPriority.NORMAL:
      return 'info'
    case NotificationPriority.HIGH:
      return 'warning'
    case NotificationPriority.URGENT:
      return 'alert-triangle'
    default:
      return 'info'
  }
}

/**
 * Translations interface for notification time formatting
 * Pass these from the component using t() from useTranslation
 */
export interface NotificationTimeTranslations {
  justNow: string
  minutesAgo: (minutes: number) => string
  hoursAgo: (hours: number) => string
  daysAgo: (days: number) => string
}

/**
 * Default translations (fallback)
 */
const getDefaultTimeTranslations = (locale: string): NotificationTimeTranslations => ({
  justNow: locale === 'es' ? 'Justo ahora' : locale === 'fr' ? "À l'instant" : 'Just now',
  minutesAgo: (minutes: number) =>
    locale === 'es' ? `hace ${minutes} min` : locale === 'fr' ? `il y a ${minutes} min` : `${minutes} min ago`,
  hoursAgo: (hours: number) => (locale === 'es' ? `hace ${hours} h` : locale === 'fr' ? `il y a ${hours} h` : `${hours} h ago`),
  daysAgo: (days: number) =>
    locale === 'es'
      ? `hace ${days} ${days === 1 ? 'día' : 'días'}`
      : locale === 'fr'
        ? `il y a ${days} ${days === 1 ? 'jour' : 'jours'}`
        : `${days} ${days === 1 ? 'day' : 'days'} ago`,
})

/**
 * A dónde lleva tocar un aviso. Una liga relativa («reservations/<id>») es de la sucursal DEL AVISO,
 * no de la que está abierta: un dueño con varias sucursales recibe avisos de todas. La lista trae
 * `venue.slug`; el aviso que llega por socket sólo trae `venueId`, y se traduce con las sucursales
 * del usuario. Sin saber la sucursal del aviso se queda como antes (la abierta).
 */
export function destinoDelAviso(
  actionUrl: string,
  aviso: { venue?: { slug?: string } | null; venueId?: string | null },
  actual: { venueBasePath: string; fullBasePath: string; venueSlug: string | null },
  slugDeId: (venueId: string) => string | null,
): string {
  // hz:dffff673:D2: estas dos llegan con «/» (avisos ya guardados, y el de insumo lo sigue mandando así por las apps
  // del POS) pero sólo existen dentro de una sucursal.
  const ruta = /^\/(reviews|inventory\/raw-materials)(\?|$)/.test(actionUrl) ? actionUrl.slice(1) : actionUrl
  if (ruta.startsWith('http') || ruta.startsWith('/')) return ruta
  const slug = aviso.venue?.slug || (aviso.venueId ? slugDeId(aviso.venueId) : null)
  if (slug) return `${actual.venueBasePath}/${slug}/${ruta}`
  return actual.venueSlug ? `${actual.fullBasePath}/${ruta}` : `/${ruta}`
}

/**
 * Format notification time
 * @param dateString - ISO date string
 * @param locale - Language code (e.g., 'es', 'en')
 * @param timezone - IANA timezone (e.g., 'America/Mexico_City')
 * @param translations - Optional translations object from i18n (use t() from useTranslation)
 */
export function formatNotificationTime(
  dateString: string,
  locale: string = 'es',
  timezone: string = 'America/Mexico_City',
  translations?: NotificationTimeTranslations,
): string {
  const date = DateTime.fromISO(dateString, { zone: 'utc' }).setZone(timezone)
  const now = DateTime.now().setZone(timezone)
  const diff = now.diff(date, 'milliseconds').milliseconds

  const localeCode = getIntlLocale(locale)
  const t = translations || getDefaultTimeTranslations(locale)

  // Less than 1 minute
  if (diff < 60000) {
    return t.justNow
  }

  // Less than 1 hour
  if (diff < 3600000) {
    const minutes = Math.floor(diff / 60000)
    return t.minutesAgo(minutes)
  }

  // Less than 24 hours
  if (diff < 86400000) {
    const hours = Math.floor(diff / 3600000)
    return t.hoursAgo(hours)
  }

  // Less than 7 days
  if (diff < 604800000) {
    const days = Math.floor(diff / 86400000)
    return t.daysAgo(days)
  }

  // More than 7 days - show date
  return date.setLocale(localeCode).toLocaleString(DateTime.DATE_MED)
}

/**
 * Translations interface for notification date grouping
 * Pass these from the component using t() from useTranslation
 */
export interface NotificationDateTranslations {
  today: string
  yesterday: string
}

/**
 * Default date translations (fallback)
 */
const getDefaultDateTranslations = (locale: string): NotificationDateTranslations => ({
  today: locale === 'es' ? 'Hoy' : locale === 'fr' ? "Aujourd'hui" : 'Today',
  yesterday: locale === 'es' ? 'Ayer' : locale === 'fr' ? 'Hier' : 'Yesterday',
})

/**
 * Group notifications by date
 * @param notifications - Array of notifications
 * @param locale - Language code (e.g., 'es', 'en')
 * @param timezone - IANA timezone (e.g., 'America/Mexico_City')
 * @param translations - Optional translations object from i18n (use t() from useTranslation)
 */
export function groupNotificationsByDate(
  notifications: Notification[],
  locale: string = 'es',
  timezone: string = 'America/Mexico_City',
  translations?: NotificationDateTranslations,
): Record<string, Notification[]> {
  const groups: Record<string, Notification[]> = {}
  const localeCode = getIntlLocale(locale)
  const t = translations || getDefaultDateTranslations(locale)

  const today = DateTime.now().setZone(timezone).startOf('day')
  const yesterday = today.minus({ days: 1 })

  notifications.forEach(notification => {
    const date = DateTime.fromISO(notification.createdAt, { zone: 'utc' }).setZone(timezone).startOf('day')

    let groupKey: string

    if (date.hasSame(today, 'day')) {
      groupKey = t.today
    } else if (date.hasSame(yesterday, 'day')) {
      groupKey = t.yesterday
    } else {
      groupKey = date.setLocale(localeCode).toLocaleString(DateTime.DATE_MED)
    }

    if (!groups[groupKey]) {
      groups[groupKey] = []
    }

    groups[groupKey].push(notification)
  })

  return groups
}
