import { NotificationChannel, NotificationPriority, NotificationType } from '@/services/notification.service'
import { StaffRole } from '@/types'

/**
 * Notification Category Configuration
 * Inspired by Stripe's notification preferences system
 */

export interface NotificationTypeMetadata {
  type: NotificationType
  defaultEnabled: boolean
  defaultChannels: NotificationChannel[]
  defaultPriority: NotificationPriority
  canDisable: boolean // Some critical notifications can't be disabled
  /**
   * Si viene, sólo estos canales se pueden prender o apagar para el tipo (los demás ni se muestran ni los tocan los
   * interruptores generales). Ausente = todos, como siempre.
   */
  availableChannels?: NotificationChannel[]
  /** Si viene, el aviso sólo se ofrece a estos puestos (el de la sucursal que se está viendo). Ausente = a todos. */
  roles?: StaffRole[]
  description: string
}

export interface NotificationCategory {
  id: string
  icon: string
  description: string
  types: NotificationTypeMetadata[]
}

/**
 * Notification Categories
 * Organized by business domain for better UX
 */
export const notificationCategories: NotificationCategory[] = [
  {
    id: 'orders',
    icon: 'ShoppingBag',
    description: 'Receive updates about order status, new orders, and cancellations',
    types: [
      {
        type: NotificationType.NEW_ORDER,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true, // Critical for operations
        description: 'Notified immediately when a new order is received',
      },
      {
        type: NotificationType.ORDER_UPDATED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Get updates when order details are modified',
      },
      {
        type: NotificationType.ORDER_READY,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Know when orders are ready for pickup or delivery',
      },
      {
        type: NotificationType.ORDER_CANCELLED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Receive alerts when orders are cancelled',
      },
    ],
  },
  {
    id: 'payments',
    icon: 'CreditCard',
    description: 'Stay informed about payment transactions, refunds, and failures',
    types: [
      {
        type: NotificationType.PAYMENT_RECEIVED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Receive confirmation when payments are successfully processed',
      },
      {
        type: NotificationType.PAYMENT_FAILED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Get immediately notified of failed payment attempts',
      },
      {
        type: NotificationType.REFUND_PROCESSED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Know when refunds have been successfully processed',
      },
    ],
  },
  {
    id: 'reviews',
    icon: 'Star',
    description: 'Monitor customer feedback, reviews, and ratings',
    types: [
      {
        type: NotificationType.NEW_REVIEW,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Be notified when customers leave new reviews',
      },
      {
        type: NotificationType.BAD_REVIEW,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Get urgent alerts for low-rated reviews (1-2 stars)',
      },
      {
        type: NotificationType.REVIEW_RESPONSE_NEEDED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Reminders for reviews that need your response',
      },
    ],
  },
  {
    id: 'staff',
    icon: 'Users',
    description: 'Manage staff schedules, shifts, and team updates',
    types: [
      {
        type: NotificationType.ATTENDANCE_LATE,
        // Nace apagado a nivel NEGOCIO (`attendanceLateAlertEnabled`); esta preferencia es la
        // segunda puerta, la de cada persona: "el negocio lo prendió, ¿yo lo quiero, y por dónde?".
        // Correo por default porque el valor del aviso es enterarte cuando NO estás en el local.
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Avisar cuando alguien no ha checado y ya pasó su hora de entrada',
      },
      {
        type: NotificationType.SHIFT_REMINDER,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Receive reminders before your scheduled shifts',
      },
      {
        type: NotificationType.SHIFT_ENDED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.LOW,
        canDisable: true,
        description: 'Know when your shift has officially ended',
      },
      {
        type: NotificationType.NEW_STAFF_JOINED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.LOW,
        canDisable: true,
        description: 'Be informed when new team members join',
      },
    ],
  },
  {
    id: 'system',
    icon: 'Settings',
    description: 'System health, POS connection, and inventory alerts',
    types: [
      {
        type: NotificationType.POS_DISCONNECTED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.URGENT,
        canDisable: true,
        description: 'Critical alerts when POS terminal disconnects',
      },
      {
        type: NotificationType.POS_RECONNECTED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Confirmation when POS terminal reconnects',
      },
      {
        type: NotificationType.LOW_INVENTORY,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Alerts when inventory levels fall below threshold',
      },
      {
        type: NotificationType.SYSTEM_MAINTENANCE,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Important system maintenance notifications',
      },
      {
        type: NotificationType.FEATURE_UPDATED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.LOW,
        canDisable: true,
        description: 'Updates about new features and improvements',
      },
    ],
  },
  {
    id: 'admin',
    icon: 'Shield',
    description: 'Administrative alerts for managers and owners only',
    types: [
      {
        type: NotificationType.VENUE_APPROVAL_NEEDED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Approval requests for venue operations',
      },
      {
        type: NotificationType.VENUE_SUSPENDED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL, NotificationChannel.SMS],
        defaultPriority: NotificationPriority.URGENT,
        canDisable: true,
        description: 'Critical alerts when venue is suspended',
      },
      {
        type: NotificationType.HIGH_COMMISSION_ALERT,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'Alerts for unusually high commission charges',
      },
      {
        type: NotificationType.REVENUE_MILESTONE,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Celebrate when revenue milestones are reached',
      },
      {
        // Plan Básico: «Tu prueba termina», «Tu prueba terminó» y «Tu Pro terminó» (avisos SIN cobro). La campanita siempre
        // queda (el servidor la usa como marca de «ya se avisó»): sólo se elige el correo, y cada cambio manda sus canales
        // explícitos ([IN_APP] apagado, [IN_APP, EMAIL] prendido), nunca `enabled` a secas.
        type: NotificationType.SUBSCRIPTION_CANCELLED,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: false,
        availableChannels: [NotificationChannel.EMAIL],
        description: 'Notices about the end of your trial and your plan (no charge involved)',
      },
    ],
  },
  {
    id: 'reservations',
    icon: 'CalendarDays',
    description: 'Online table bookings, no-show summaries and arrivals that need review',
    types: [
      {
        type: NotificationType.RESERVATION_NO_SHOW_SUMMARY,
        // Campanita + correo (el default del servidor cuando no hay fila). La campanita es la marca de «ya se avisó» del servidor:
        // no se puede apagar, ni el tipo entero. Sólo se elige el correo.
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: false,
        availableChannels: [NotificationChannel.EMAIL],
        description: 'One email per class once it ends, listing who was marked as no-show',
      },
      {
        type: NotificationType.RESERVATION_NEEDS_REVIEW,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: false,
        availableChannels: [NotificationChannel.EMAIL],
        description: 'An arrival was corrected and something is left for a person to check',
      },
      {
        // Se puede apagar entero. Prendido, la campanita siempre llega: sólo se elige el correo.
        type: NotificationType.RESERVATION_ONLINE_TABLE,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        availableChannels: [NotificationChannel.EMAIL],
        description: 'A guest booked, changed or cancelled a table online',
      },
    ],
  },
  {
    id: 'reports',
    icon: 'BarChart3',
    description: 'Daily and periodic sales reports delivered by email',
    types: [
      {
        type: NotificationType.DAILY_SALES_SUMMARY,
        // Apagado sólo cuando el SERVIDOR no manda fila (uno anterior, donde el correo de verdad está apagado):
        // si la manda, ya viene resuelta para la sucursal y manda ella.
        defaultEnabled: false,
        defaultChannels: [NotificationChannel.EMAIL],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        availableChannels: [NotificationChannel.EMAIL],
        // A otro puesto no le llega aunque lo prenda.
        roles: [StaffRole.OWNER, StaffRole.ADMIN],
        description: "Morning email with yesterday's sales",
      },
      {
        type: NotificationType.EXPORT_READY,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        // Sólo la campanita se prende o apaga aquí: el correo llega siempre porque la persona lo pidió.
        availableChannels: [NotificationChannel.IN_APP],
        description: 'Bell notice when a file you exported is ready',
      },
    ],
  },
  {
    id: 'general',
    icon: 'Bell',
    description: 'General announcements, reminders, and alerts',
    types: [
      {
        type: NotificationType.ANNOUNCEMENT,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Platform-wide announcements and news',
      },
      {
        type: NotificationType.REMINDER,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
        defaultPriority: NotificationPriority.NORMAL,
        canDisable: true,
        description: 'Custom reminders and scheduled notifications',
      },
      {
        type: NotificationType.ALERT,
        defaultEnabled: true,
        defaultChannels: [NotificationChannel.IN_APP],
        defaultPriority: NotificationPriority.HIGH,
        canDisable: true,
        description: 'General alerts requiring your attention',
      },
    ],
  },
]

/**
 * Get category by ID
 */
export function getCategoryById(categoryId: string): NotificationCategory | undefined {
  return notificationCategories.find(cat => cat.id === categoryId)
}

/**
 * Get all notification types across all categories
 */
export function getAllNotificationTypes(): NotificationTypeMetadata[] {
  return notificationCategories.flatMap(category => category.types)
}

/**
 * Get metadata for a specific notification type
 */
export function getNotificationMetadata(type: NotificationType): NotificationTypeMetadata | undefined {
  return getAllNotificationTypes().find(meta => meta.type === type)
}

/**
 * Get category that contains a specific notification type
 */
export function getCategoryForType(type: NotificationType): NotificationCategory | undefined {
  return notificationCategories.find(category => category.types.some(t => t.type === type))
}
