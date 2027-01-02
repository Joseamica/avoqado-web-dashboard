// Import VenueStatus from superadmin types (single source of truth)
import { VenueStatus } from './types/superadmin'
import type { ConContactoOculto } from './components/ContactoOculto'
import type { Asignacion } from './types/rh'

// Re-export for convenience
export { VenueStatus }

// ==========================================
// ENUMS (Deben coincidir con tu schema Prisma)
// ==========================================

export enum BusinessType {
  // === FOOD_SERVICE ===
  RESTAURANT = 'RESTAURANT',
  BAR = 'BAR',
  CAFE = 'CAFE',
  BAKERY = 'BAKERY',
  FOOD_TRUCK = 'FOOD_TRUCK',
  FAST_FOOD = 'FAST_FOOD',
  CATERING = 'CATERING',
  CLOUD_KITCHEN = 'CLOUD_KITCHEN',

  // === RETAIL ===
  RETAIL_STORE = 'RETAIL_STORE',
  JEWELRY = 'JEWELRY',
  CLOTHING = 'CLOTHING',
  ELECTRONICS = 'ELECTRONICS',
  PHARMACY = 'PHARMACY',
  CONVENIENCE_STORE = 'CONVENIENCE_STORE',
  SUPERMARKET = 'SUPERMARKET',
  LIQUOR_STORE = 'LIQUOR_STORE',
  FURNITURE = 'FURNITURE',
  HARDWARE = 'HARDWARE',
  BOOKSTORE = 'BOOKSTORE',
  PET_STORE = 'PET_STORE',
  TELECOMUNICACIONES = 'TELECOMUNICACIONES',

  // === SERVICES ===
  SALON = 'SALON',
  SPA = 'SPA',
  FITNESS = 'FITNESS',
  CLINIC = 'CLINIC',
  VETERINARY = 'VETERINARY',
  AUTO_SERVICE = 'AUTO_SERVICE',
  LAUNDRY = 'LAUNDRY',
  REPAIR_SHOP = 'REPAIR_SHOP',

  // === HOSPITALITY ===
  HOTEL = 'HOTEL',
  HOSTEL = 'HOSTEL',
  RESORT = 'RESORT',

  // === ENTERTAINMENT ===
  CINEMA = 'CINEMA',
  ARCADE = 'ARCADE',
  EVENT_VENUE = 'EVENT_VENUE',
  NIGHTCLUB = 'NIGHTCLUB',
  BOWLING = 'BOWLING',

  OTHER = 'OTHER',
}

// Business Category - derived from BusinessType for UI adaptation
export type BusinessCategory = 'FOOD_SERVICE' | 'RETAIL' | 'SERVICES' | 'HOSPITALITY' | 'ENTERTAINMENT' | 'OTHER'

const CATEGORY_MAPPING: Record<BusinessType, BusinessCategory> = {
  [BusinessType.RESTAURANT]: 'FOOD_SERVICE',
  [BusinessType.BAR]: 'FOOD_SERVICE',
  [BusinessType.CAFE]: 'FOOD_SERVICE',
  [BusinessType.BAKERY]: 'FOOD_SERVICE',
  [BusinessType.FOOD_TRUCK]: 'FOOD_SERVICE',
  [BusinessType.FAST_FOOD]: 'FOOD_SERVICE',
  [BusinessType.CATERING]: 'FOOD_SERVICE',
  [BusinessType.CLOUD_KITCHEN]: 'FOOD_SERVICE',
  [BusinessType.RETAIL_STORE]: 'RETAIL',
  [BusinessType.JEWELRY]: 'RETAIL',
  [BusinessType.CLOTHING]: 'RETAIL',
  [BusinessType.ELECTRONICS]: 'RETAIL',
  [BusinessType.PHARMACY]: 'RETAIL',
  [BusinessType.CONVENIENCE_STORE]: 'RETAIL',
  [BusinessType.SUPERMARKET]: 'RETAIL',
  [BusinessType.LIQUOR_STORE]: 'RETAIL',
  [BusinessType.FURNITURE]: 'RETAIL',
  [BusinessType.HARDWARE]: 'RETAIL',
  [BusinessType.BOOKSTORE]: 'RETAIL',
  [BusinessType.PET_STORE]: 'RETAIL',
  [BusinessType.TELECOMUNICACIONES]: 'RETAIL',
  [BusinessType.SALON]: 'SERVICES',
  [BusinessType.SPA]: 'SERVICES',
  [BusinessType.FITNESS]: 'SERVICES',
  [BusinessType.CLINIC]: 'SERVICES',
  [BusinessType.VETERINARY]: 'SERVICES',
  [BusinessType.AUTO_SERVICE]: 'SERVICES',
  [BusinessType.LAUNDRY]: 'SERVICES',
  [BusinessType.REPAIR_SHOP]: 'SERVICES',
  [BusinessType.HOTEL]: 'HOSPITALITY',
  [BusinessType.HOSTEL]: 'HOSPITALITY',
  [BusinessType.RESORT]: 'HOSPITALITY',
  [BusinessType.CINEMA]: 'ENTERTAINMENT',
  [BusinessType.ARCADE]: 'ENTERTAINMENT',
  [BusinessType.EVENT_VENUE]: 'ENTERTAINMENT',
  [BusinessType.NIGHTCLUB]: 'ENTERTAINMENT',
  [BusinessType.BOWLING]: 'ENTERTAINMENT',
  [BusinessType.OTHER]: 'OTHER',
}

export function getBusinessCategory(type: BusinessType): BusinessCategory {
  return CATEGORY_MAPPING[type] || 'OTHER'
}

export enum VenueType {
  // === FOOD_SERVICE ===
  RESTAURANT = 'RESTAURANT',
  BAR = 'BAR',
  CAFE = 'CAFE',
  BAKERY = 'BAKERY',
  FOOD_TRUCK = 'FOOD_TRUCK',
  FAST_FOOD = 'FAST_FOOD',
  CATERING = 'CATERING',
  CLOUD_KITCHEN = 'CLOUD_KITCHEN',

  // === RETAIL ===
  RETAIL_STORE = 'RETAIL_STORE',
  JEWELRY = 'JEWELRY',
  CLOTHING = 'CLOTHING',
  ELECTRONICS = 'ELECTRONICS',
  PHARMACY = 'PHARMACY',
  CONVENIENCE_STORE = 'CONVENIENCE_STORE',
  SUPERMARKET = 'SUPERMARKET',
  LIQUOR_STORE = 'LIQUOR_STORE',
  FURNITURE = 'FURNITURE',
  HARDWARE = 'HARDWARE',
  BOOKSTORE = 'BOOKSTORE',
  PET_STORE = 'PET_STORE',
  TELECOMUNICACIONES = 'TELECOMUNICACIONES',

  // === SERVICES ===
  SALON = 'SALON',
  SPA = 'SPA',
  FITNESS = 'FITNESS',
  CLINIC = 'CLINIC',
  VETERINARY = 'VETERINARY',
  AUTO_SERVICE = 'AUTO_SERVICE',
  LAUNDRY = 'LAUNDRY',
  REPAIR_SHOP = 'REPAIR_SHOP',

  // === HOSPITALITY ===
  HOTEL = 'HOTEL',
  HOSTEL = 'HOSTEL',
  RESORT = 'RESORT',

  // === ENTERTAINMENT ===
  CINEMA = 'CINEMA',
  ARCADE = 'ARCADE',
  EVENT_VENUE = 'EVENT_VENUE',
  NIGHTCLUB = 'NIGHTCLUB',
  BOWLING = 'BOWLING',

  // === LEGACY ===
  HOTEL_RESTAURANT = 'HOTEL_RESTAURANT',
  FITNESS_STUDIO = 'FITNESS_STUDIO',

  OTHER = 'OTHER',
}

export enum PosType {
  SOFTRESTAURANT = 'SOFTRESTAURANT',
  SQUARE = 'SQUARE',
  TOAST = 'TOAST',
  CLOVER = 'CLOVER',
  ALOHA = 'ALOHA',
  MICROS = 'MICROS',
  NCR = 'NCR',
  CUSTOM = 'CUSTOM',
  NONE = 'NONE',
}

export enum PosStatus {
  NOT_INTEGRATED = 'NOT_INTEGRATED',
  CONNECTING = 'CONNECTING',
  CONNECTED = 'CONNECTED',
  ERROR = 'ERROR',
  DISABLED = 'DISABLED',
}

export enum FeeType {
  PERCENTAGE = 'PERCENTAGE',
  FIXED = 'FIXED',
  TIERED = 'TIERED',
}

export enum StaffRole {
  SUPERADMIN = 'SUPERADMIN',
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  WAITER = 'WAITER',
  CASHIER = 'CASHIER',
  KITCHEN = 'KITCHEN',
  HOST = 'HOST',
  VIEWER = 'VIEWER',
}

export enum ProductType {
  FOOD = 'FOOD',
  BEVERAGE = 'BEVERAGE',
  ALCOHOL = 'ALCOHOL',
  RETAIL = 'RETAIL',
  SERVICE = 'SERVICE',
  OTHER = 'OTHER',
  // Square-aligned types
  REGULAR = 'REGULAR',
  FOOD_AND_BEV = 'FOOD_AND_BEV',
  APPOINTMENTS_SERVICE = 'APPOINTMENTS_SERVICE',
  CLASS = 'CLASS',
  EVENT = 'EVENT',
  DIGITAL = 'DIGITAL',
  DONATION = 'DONATION',
}

export enum MenuType {
  REGULAR = 'REGULAR',
  BREAKFAST = 'BREAKFAST',
  LUNCH = 'LUNCH',
  DINNER = 'DINNER',
  SEASONAL = 'SEASONAL',
  CATERING = 'CATERING',
  DRINKS = 'DRINKS',
  KIDS = 'KIDS',
}

export enum MovementType {
  PURCHASE = 'PURCHASE',
  SALE = 'SALE',
  ADJUSTMENT = 'ADJUSTMENT',
  LOSS = 'LOSS',
  TRANSFER = 'TRANSFER',
  COUNT = 'COUNT',
}

export enum OrderType {
  DINE_IN = 'DINE_IN',
  TAKEOUT = 'TAKEOUT',
  DELIVERY = 'DELIVERY',
  PICKUP = 'PICKUP',
}

// Mirrors backend `enum OrderSource` (avoqado-server prisma/schema.prisma).
export enum OrderSource {
  TPV = 'TPV',
  KIOSK = 'KIOSK',
  QR = 'QR',
  WEB = 'WEB',
  APP = 'APP',
  AVOQADO_IOS = 'AVOQADO_IOS',
  AVOQADO_ANDROID = 'AVOQADO_ANDROID',
  PHONE = 'PHONE',
  POS = 'POS',
  PAYMENT_LINK = 'PAYMENT_LINK',
  DASHBOARD_MANUAL = 'DASHBOARD_MANUAL',
  UBER_EATS = 'UBER_EATS',
  RAPPI = 'RAPPI',
  DIDI_FOOD = 'DIDI_FOOD',
  DELIVERY_PLATFORM = 'DELIVERY_PLATFORM',
}

export enum OrderStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  PREPARING = 'PREPARING',
  READY = 'READY',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum KitchenStatus {
  PENDING = 'PENDING',
  RECEIVED = 'RECEIVED',
  PREPARING = 'PREPARING',
  READY = 'READY',
  SERVED = 'SERVED',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  PARTIAL = 'PARTIAL',
  PAID = 'PAID',
  REFUNDED = 'REFUNDED',
}

export enum PaymentMethod {
  CASH = 'CASH',
  CREDIT_CARD = 'CREDIT_CARD',
  DEBIT_CARD = 'DEBIT_CARD',
  DIGITAL_WALLET = 'DIGITAL_WALLET',
  BANK_TRANSFER = 'BANK_TRANSFER',
  OTHER = 'OTHER',
}

// Type of payment record (distinguishes regular payments from refunds, adjustments, etc.)
export enum PaymentRecordType {
  REGULAR = 'REGULAR', // Normal order-based payment
  FAST = 'FAST', // Quick payment without order items
  TEST = 'TEST', // Test payments from superadmin dashboard
  REFUND = 'REFUND', // Refund payment (negative amount)
  ADJUSTMENT = 'ADJUSTMENT', // Manual adjustment
}

export enum TransactionStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

export enum TransactionType {
  PAYMENT = 'PAYMENT',
  REFUND = 'REFUND',
  ADJUSTMENT = 'ADJUSTMENT',
}

export enum SettlementStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  SETTLED = 'SETTLED',
  FAILED = 'FAILED',
}

export enum ShiftStatus {
  OPEN = 'OPEN',
  CLOSING = 'CLOSING',
  CLOSED = 'CLOSED',
}

export enum FeatureCategory {
  OPERATIONS = 'OPERATIONS',
  PAYMENTS = 'PAYMENTS',
  MARKETING = 'MARKETING',
  ANALYTICS = 'ANALYTICS',
  INTEGRATIONS = 'INTEGRATIONS',
}

export enum ChargeType {
  TRANSACTION_FEE = 'TRANSACTION_FEE',
  FEATURE_FEE = 'FEATURE_FEE',
  SETUP_FEE = 'SETUP_FEE',
  OVERAGE_FEE = 'OVERAGE_FEE',
  OTHER = 'OTHER',
}

export enum InvoiceStatus {
  DRAFT = 'DRAFT',
  PENDING = 'PENDING',
  PAID = 'PAID',
  OVERDUE = 'OVERDUE',
  CANCELLED = 'CANCELLED',
}

export enum ReviewSource {
  AVOQADO = 'AVOQADO',
  GOOGLE = 'GOOGLE',
  TRIPADVISOR = 'TRIPADVISOR',
  FACEBOOK = 'FACEBOOK',
  YELP = 'YELP',
  TPV = 'TPV',
}

export enum TerminalType {
  TPV_ANDROID = 'TPV_ANDROID',
  TPV_IOS = 'TPV_IOS',
  PRINTER_RECEIPT = 'PRINTER_RECEIPT',
  PRINTER_KITCHEN = 'PRINTER_KITCHEN',
  KDS = 'KDS',
  // La app POS en hardware genérico (no cobra con tarjeta); el SERVIDOR ya los manda (`schema.prisma`, enum TerminalType).
  POS_ANDROID = 'POS_ANDROID',
  POS_IOS = 'POS_IOS',
  POS_DESKTOP = 'POS_DESKTOP',
}

export enum TerminalStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  MAINTENANCE = 'MAINTENANCE',
  RETIRED = 'RETIRED',
}

export enum SyncStatus {
  PENDING = 'PENDING',
  SYNCING = 'SYNCING',
  SYNCED = 'SYNCED',
  FAILED = 'FAILED',
  NOT_REQUIRED = 'NOT_REQUIRED',
}

export enum ModifierInventoryMode {
  ADDITION = 'ADDITION',
  SUBSTITUTION = 'SUBSTITUTION',
}

export enum Unit {
  UNIT = 'UNIT',
  KILOGRAM = 'KILOGRAM',
  GRAM = 'GRAM',
  LITER = 'LITER',
  MILLILITER = 'MILLILITER',
  OUNCE = 'OUNCE',
  POUND = 'POUND',
  CUP = 'CUP',
  TABLESPOON = 'TABLESPOON',
  TEASPOON = 'TEASPOON',
}

export enum InvitationType {
  ORGANIZATION_ADMIN = 'ORGANIZATION_ADMIN',
  VENUE_STAFF = 'VENUE_STAFF',
  VENUE_ADMIN = 'VENUE_ADMIN',
}

export enum InvitationStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
  EXPIRED = 'EXPIRED',
  REVOKED = 'REVOKED',
}

export enum AuthProvider {
  EMAIL = 'EMAIL',
  GOOGLE = 'GOOGLE',
  FACEBOOK = 'FACEBOOK',
  APPLE = 'APPLE',
}

export enum ReceiptStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  VIEWED = 'VIEWED',
  ERROR = 'ERROR',
}

// OBSOLETO: Esta definición se mantiene temporalmente para compatibilidad
// Usar la definición completa de Order más abajo
export interface OrderLegacy {
  id: string
  orderNumber: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  source: OrderSource
  subtotal: number
  taxAmount: number
  tipAmount: number
  total: number
  customerName: string | null
  createdAt: string
  updatedAt: string
  createdBy?: Staff | null
  servedBy?: Staff | null
  table?: TableSimple | null
  payments?: Payment[]
  items?: OrderItem[]
}

export interface OrderItem {
  id: string
  orderId: string
  order?: Order
  productId: string | null // Nullable for serialized inventory items
  product?: Product | null // Nullable for serialized inventory items
  productName?: string | null // Snapshot field - used when productId is null (e.g., serialized items)
  productSku?: string | null // Snapshot field - used for serialized item serial numbers
  quantity: number
  unitPrice: number
  total: number
  notes: string | null
  modifiers?: OrderItemModifier[]
  kitchenStatus: KitchenStatus
  prepTime?: number | null
  externalId: string | null
  createdAt: string
  /**
   * Ata la línea a la promoción (combo / paquete / 2x1) que la creó. `null` o
   * ausente = línea suelta. El detalle de la orden agrupa por este id para
   * pintar el nombre del combo arriba y sus componentes debajo (patrón Fudo).
   */
  orderPromotionId?: string | null
  /** Descuento de la línea, en pesos. En una línea de combo es su parte del regalo. */
  discountAmount?: number
  /** Renglón de un paquete de clases vendido en la tienda (`productId` null); su dinero sólo sale con «Devolver paquete». */
  creditPackId?: string | null
  /** La app de reparto lo retiró de un pedido ya pagado: ya no cuenta en el subtotal ni en el total de la orden. */
  removedAt?: string | null
}

/**
 * Una promoción vendida en la orden, tal como la devuelve el server (2026-08-18).
 *
 * 🔑 `name` es el nombre que se COBRÓ (snapshot), no el nombre vivo de la
 * promoción: renombrarla no puede reescribir una venta pasada. Montos en PESOS.
 */
export interface OrderPromotionSummary {
  id: string
  instanceId: string
  name: string
  /** BUNDLE | COMBO */
  type: string | null
  /** FIXED_TOTAL | PER_UNIT (2x1) */
  pricingMode: string | null
  gross: number
  discount: number
  net: number
  /** La promo ya no estaba vigente, estaba archivada o había cambiado al venderse; el porqué va en `reviewReason`. */
  needsReview: boolean
  reviewReason?: string | null
  /** Ids de las líneas que forman la promoción. */
  itemIds: string[]
}

/** Estado del reembolso de una venta completa (server: `summarizeRefunds`). */
export type OrderRefundState = 'NONE' | 'PARTIAL' | 'FULL'

// OBSOLETO: Esta definición se mantiene temporalmente para compatibilidad
export interface PaymentLegacy {
  id: string
  amount: number
  tipAmount: number
  method: PaymentMethod
  status: PaymentStatus
  createdAt: string
  processedBy?: Staff | null
  order?: Order | null
}

// OBSOLETO: Esta definición se mantiene temporalmente para compatibilidad
export interface TableLegacy {
  id: string
  number: string
  section: string | null
  capacity: number
}

// ==========================================
// TIPOS DE MODELOS PRINCIPALES (NUEVOS Y ACTUALIZADOS)
// ==========================================

// Organización (tenant principal del sistema multi-tenant)
export interface Organization {
  id: string
  name: string
  email: string
  phone: string
  taxId: string | null
  type: BusinessType

  // Billing
  billingEmail: string | null
  billingAddress: any | null // Json type

  // Relations
  venues?: Venue[]
  staff?: Staff[]
  invitations?: Invitation[]
  invoices?: Invoice[]

  createdAt: string
  updatedAt: string
}

// Venue (establecimiento)
export interface Venue {
  exchangesEnabledEffective?: boolean
  storeCreditOnly?: boolean
  storeCreditAvailable?: boolean
  id: string
  organizationId: string
  organization?: Organization

  // Basic info
  name: string
  slug: string
  type: VenueType
  operationalRole?: 'STORE' | 'CEDIS' | 'HYBRID'
  salesEnabled?: boolean
  timezone: string
  currency: string

  // Location
  address: string
  city: string
  state: string
  country: string
  zipCode: string
  latitude: number | null
  longitude: number | null

  // Contact
  phone: string
  email: string
  website: string | null

  // Branding
  logo: string | null
  primaryColor: string | null
  secondaryColor: string | null

  // Status
  active: boolean
  status?: VenueStatus // Venue operational status (ONBOARDING, TRIAL, PENDING_ACTIVATION, ACTIVE, SUSPENDED, ADMIN_SUSPENDED, CLOSED)
  statusChangedAt?: string | null // When status was last changed
  statusChangedBy?: string | null // Who changed the status (staff ID)
  suspensionReason?: string | null // Reason for suspension (if status is SUSPENDED or ADMIN_SUSPENDED)
  operationalSince: string | null

  // Demo mode
  // NOTE: Use status === 'TRIAL' to check if venue is in demo mode
  demoExpiresAt?: string | null

  // Tax Information (for converting from demo to real)
  rfc?: string | null // RFC (Tax ID) for Mexico
  legalName?: string | null // Legal business name
  fiscalRegime?: string | null // Fiscal regime code
  taxDocumentUrl?: string | null // URL to tax document
  idDocumentUrl?: string | null // URL to ID document
  actaDocumentUrl?: string | null // URL to Acta Constitutiva document

  // KYC Verification (for payment processing access control)
  kycStatus?: 'NOT_SUBMITTED' | 'PENDING_REVIEW' | 'IN_REVIEW' | 'VERIFIED' | 'REJECTED' | null
  kycRejectionReason?: string | null

  // POS Integration
  posType: PosType | null
  posConfig: any | null // Json type
  posStatus: PosStatus

  // Avoqado Fees
  feeType: FeeType
  feeValue: number
  feeScheduleId: string | null
  feeSchedule?: FeeSchedule | null

  // Features & Settings
  features: VenueFeature[]
  modules?: VenueModule[] // Module-based access control (e.g., SERIALIZED_INVENTORY)
  settings?: VenueSettings | null

  // Otros campos que necesites...
  role?: StaffRole // Campo adicional para el frontend

  createdAt: string
  updatedAt: string
}

// Configuración de un Venue
export interface VenueSettings {
  id: string
  venueId: string
  venue?: Venue

  // Operations
  autoCloseShifts: boolean
  shiftDuration: number
  enableShifts: boolean
  /** Venue opt-in; effective only while the PRO entitlement is active. */
  cashReconciliationEnabled?: boolean
  requirePinLogin: boolean
  /** Propiedad de mesa (PRO): solo el mesero dueño modifica/cierra sus mesas. */
  enforceTableOwnership?: boolean
  /** Nullable override; the server provides the effective default for the venue type. */
  exchangesEnabled?: boolean | null
  /** PIN de autorización de gerente. Core (sin candado de plan), nace OFF; el POS sólo lo lee. */
  managerPinOverrideEnabled?: boolean
  /** hz:80ad6cb1:D1 corte de caja en tres partes. Core, nace OFF; el POS sólo lee el corte que le manda el servidor. */
  corteQueCuadraEnabled?: boolean
  /** Motivo obligatorio en los descuentos del POS (encargo f998c8). Core, nace OFF; no se prende con la lista vacía. */
  discountReasonRequired?: boolean
  /** La lista de motivos del negocio (≤ 30, ≤ 60 letras). */
  discountReasons?: string[]
  /** Redondeo de efectivo al $0.50 (27-nov). Core, nace OFF; el POS lo aplica y la venta queda exacta. Sin el campo = OFF. */
  cashRoundingMode?: 'OFF' | 'DOWN' | 'NEAREST' | 'UP'

  // Auto Clock-Out (HR automation)
  autoClockOutEnabled: boolean
  autoClockOutTime: string | null
  /** Interruptor del control de asistencia (fase 2). Apagado = el servidor rechaza checadas. */
  attendanceEnabled?: boolean
  rotatingShiftsEnabled?: boolean
  /** Minutos de gracia antes de contar un retardo. */
  attendanceGraceMinutes?: number
  attendanceLateAlertEnabled?: boolean
  /** «Foto de entrada»: el POS y la terminal piden selfie al marcar entrada (Equipo → Asistencia). Viaja en auth/status. */
  requireClockInPhoto?: boolean
  maxShiftDurationEnabled: boolean
  maxShiftDurationHours: number

  // Reviews
  autoReplyReviews: boolean
  notifyBadReviews: boolean
  badReviewThreshold: number
  badReviewAlertRoles: StaffRole[]
  googleReviewLink?: string | null
  /** Lo que se le pregunta al cliente ya pagado, en la segunda pantalla y en su ticket (Pro). null = la de fábrica. */
  reviewQuestion?: string | null
  /** Las que agregó el dueño, hasta 2: salen debajo, en la misma pantalla (Pro). */
  reviewExtraQuestions?: string[]

  // Inventory
  trackInventory: boolean
  lowStockAlert: boolean
  lowStockThreshold: number

  /** Dónde salen las promociones en el POS. HIDDEN = preferencia de layout del local, no el candado de tier. */
  promotionsPanelCashier?: 'HIDDEN' | 'TAB' | 'SIDE_PANEL'
  promotionsPanelCustomer?: 'HIDDEN' | 'TAB' | 'SIDE_PANEL'

  // Customer features
  allowReservations: boolean
  allowTakeout: boolean
  allowDelivery: boolean

  // Payment
  acceptCash: boolean
  acceptCard: boolean
  acceptDigitalWallet: boolean
  tipSuggestions: any | null // Json type

  // Sidebar visibility (superadmin toggle per venue)
  hiddenSidebarItems: string[]

  updatedAt: string
}

// Modelo de Feature (característica/funcionalidad)
export interface Feature {
  id: string
  code: string
  name: string
  description: string | null

  category: FeatureCategory
  monthlyPrice: number

  active: boolean

  venues?: VenueFeature[]
}

// Relación entre Venue y Feature
export interface VenueFeature {
  id: string
  venueId: string
  venue?: Venue
  featureId: string
  feature: Feature

  active: boolean
  monthlyPrice: number

  startDate: string
  endDate: string | null

  // Stripe subscription fields
  stripeSubscriptionId?: string | null
  stripeSubscriptionItemId?: string | null
  stripePriceId?: string | null
  trialEndDate?: string | null
}

// Modelo de Module (módulos configurables por venue)
export interface Module {
  id: string
  code: string
  name: string
  description: string | null

  configSchema?: Record<string, unknown> // JSON Schema for config validation
  defaultConfig: Record<string, unknown>
  presets?: Record<string, unknown> // Industry-specific presets (telecom, jewelry, etc.)

  active: boolean

  venues?: VenueModule[]
}

// Relación entre Venue y Module
export interface VenueModule {
  id: string
  venueId: string
  venue?: Venue
  moduleId: string
  module: Module

  enabled: boolean
  config?: Record<string, unknown> // Module-specific configuration

  enabledBy: string // Staff ID who enabled
  enabledAt: string

  createdAt: string
  updatedAt: string
}

// ANTERIOR: No existía o era parcial
// NUEVO: Representa el modelo Staff
export interface Staff {
  id: string
  organizationId: string
  organization?: Organization

  // Authentication
  email: string
  password?: string // No se incluye en respuestas API
  pin?: string // No se incluye en respuestas API

  // Profile
  firstName: string
  lastName: string
  phone: string | null
  employeeCode: string | null
  photoUrl: string | null

  // Status
  active: boolean
  emailVerified: boolean

  // Relations
  venues?: StaffVenue[]

  createdAt: string
  updatedAt: string
  lastLoginAt: string | null
}

// Relación entre Staff y Venue
export interface StaffVenue {
  id: string
  staffId: string
  staff?: Staff
  posStaffId?: string | null
  venueId: string
  venue?: Venue

  role: StaffRole
  permissions: any | null // Json type

  // Performance tracking
  totalSales: number
  totalTips: number
  averageRating: number
  totalOrders: number

  active: boolean
  startDate: string
  endDate: string | null
}

// Invitación para unirse al sistema
export interface Invitation {
  id: string
  email: string
  role: StaffRole

  type: InvitationType

  // Organization (siempre requerida)
  organizationId: string
  organization?: Organization

  // Venue (opcional)
  venueId: string | null
  venue?: Venue | null

  // Token y seguridad
  token: string
  expiresAt: string

  // Estado
  status: InvitationStatus
  acceptedAt: string | null
  declinedAt: string | null

  // Metadata
  message: string | null
  permissions: any | null // Json type

  invitedById: string
  invitedBy?: Staff
  acceptedById: string | null

  attemptCount: number
  lastAttemptAt: string | null

  createdAt: string
  updatedAt: string
}

// ANTERIOR: AvoqadoProduct
// NUEVO: Modelo Product, con campos adicionales
export interface Product {
  id: string
  venueId: string
  venue?: Venue

  // Basic info
  sku: string
  gtin?: string | null
  name: string
  description: string | null
  /** Marca (hz:5fad4f26:D18), sólo para reportes. `null` o sin valor = sin marca. */
  brand?: string | null

  // Category
  categoryId: string
  category?: MenuCategory

  // Type para reportes/analytics
  type: ProductType

  // Pricing
  price: number
  cost: number | null
  taxRate: number
  /** Venta por peso (charcutería/granel): cuando es true, `price` es el precio POR
   *  KILOGRAMO y el POS captura el peso al cobrar (unit se fija en KILOGRAM). */
  soldByWeight?: boolean
  /**
   * Upsell "¿Algo más?": permiso del dueño para que este producto pueda sugerirse
   * al cobrar. Es un VETO — en false no lo sugiere ninguna capa, ni la IA.
   */
  upsellEnabled?: boolean
  /** IVA por producto (plan 6b): 'IVA_16' | 'IVA_0' | 'EXENTO' | 'IVA_8' | 'BLOQUEADO_…' (por revisar). El servidor ya lo manda. */
  ivaTratamiento?: string
  /** Variantes (bloque 1): la familia ACTUAL de este producto. `null`/ausente = producto suelto. Nunca hay un campo `variants`. */
  productGroupId?: string | null
  productGroupName?: string | null
  productGroupImageUrl?: string | null
  /** Valores de la variante («Talla: M», «Color: Azul»), ordenados por `namePosition`. `null` en un producto suelto. */
  variantOptions?: import('@/types/productGroup').VariantOption[] | null
  /** El producto tuvo un ajuste de Uber (regla C): su IVA ya no se puede cambiar. */
  ajusteDeliveryAlgunaVez?: boolean

  // Display
  imageUrl: string | null
  displayOrder: number
  featured: boolean

  // Dietary info
  tags: string[]
  allergens: string[]
  calories: number | null

  // Preparation
  prepTime: number | null
  cookingNotes: string | null

  // Service-specific fields
  duration?: number | null // For APPOINTMENTS_SERVICE (minutes)
  durationMinutes?: number | null // Espejo de `duration`; el SERVIDOR lo usa si `duration` viene vacía
  maxParticipants?: number | null // For CLASS

  // Credit pack settings
  allowCreditRedemption?: boolean
  requireCreditForBooking?: boolean

  // Inventory tracking
  trackInventory: boolean
  inventoryMethod: 'QUANTITY' | 'RECIPE' | null
  unit: string | null
  availableQuantity?: number | null // Toast POS style unified field for both QUANTITY and RECIPE
  lowStockThreshold?: number | null // Alert threshold for low stock warnings (configurable per product)

  // Status
  active: boolean
  availableFrom: string | null
  availableUntil: string | null

  // POS Integration
  externalId: string | null
  externalData: any | null // Json type
  fromPOS: boolean
  syncStatus: SyncStatus
  lastSyncAt: string | null

  // Relations
  inventory?: Inventory | null
  modifierGroups?: ProductModifierGroup[]

  createdAt: string
  updatedAt: string
}

// ANTERIOR: Category
// NUEVO: Modelo MenuCategory, con jerarquía
export interface MenuCategory {
  id: string
  venueId: string
  venue?: Venue

  // Basic info
  name: string
  description: string | null
  slug: string

  // Display
  displayOrder: number
  imageUrl: string | null
  color: string | null
  icon: string | null

  // Hierarchy
  parentId: string | null
  parent?: MenuCategory | null
  children?: MenuCategory[]

  /** Área para reportes (hz:5fad4f26:D1): etiqueta opcional que junta varias categorías en un total. `null` = sin área. */
  reportArea?: string | null
  /** Sólo en la ficha de UNA categoría: las áreas de reportes que ya tiene el negocio (también las de categorías eliminadas). */
  reportAreas?: string[]

  // Scheduling
  active: boolean
  availableFrom: string | null
  availableUntil: string | null
  availableDays: string[]

  // Relations
  products?: Product[]
  menus?: MenuCategoryAssignment[]

  createdAt: string
  updatedAt: string
}

// ANTERIOR: AvoqadoMenu
// NUEVO: Modelo Menu con más campos
export interface Menu {
  id: string
  venueId: string
  venue?: Venue

  // Basic info
  name: string
  description: string | null
  type: MenuType

  // Display
  displayOrder: number
  isDefault: boolean

  // ¿Dónde se usa? (al menos uno en true)
  appliesToDevices: boolean
  appliesToOnline: boolean

  // Scheduling
  active: boolean
  startDate: string | null
  endDate: string | null
  availableFrom: string | null
  availableUntil: string | null
  availableDays: string[]

  // Relations
  categories?: MenuCategoryAssignment[]

  createdAt: string
  updatedAt: string
}

export interface MenuCategoryAssignment {
  id: string
  menuId: string
  menu?: Menu
  categoryId: string
  category?: MenuCategory

  displayOrder: number
}

// Modelo Order completo según el schema Prisma
export interface ExchangeLinks {
  asOriginalTotal: number
  asOriginal: Array<{
    exchangeId: string
    newOrderId: string
    newOrderNumber: string
    status: string
    reviewedAt: string | null
  }>
  asNew: {
    exchangeId: string
    originalOrderId: string
    originalOrderNumber: string
    status: string
    reviewedAt: string | null
  } | null
}

export interface Order extends ConContactoOculto {
  exchange?: ExchangeLinks
  id: string
  venueId: string
  venue?: Venue
  customerId?: string | null
  /** La ficha de `customerId`: sólo el nombre. Un servidor anterior no la manda. De quién es la venta lo dice `clienteDeLaVenta`. */
  customer?:
    | (ConContactoOculto & { id: string; firstName: string | null; lastName: string | null; phone?: string | null; email?: string | null })
    | null
  tableId: string | null
  table?: TableSimple | null
  staffId: string | null
  staff?: Staff | null
  servedById: string | null
  servedBy?: Staff | null
  shiftId: string | null
  shift?: Shift | null
  orderNumber: string
  status: OrderStatus
  paymentStatus: PaymentStatus
  source: OrderSource
  type: OrderType
  subtotal: number
  taxAmount: number
  tipAmount: number
  paidAmount?: number
  remainingBalance?: number
  /** true = «Pagar después»; false = se cobraba en el momento; null = no se sabe. Un servidor anterior no la manda. */
  payLater?: boolean | null
  total: number
  customerName: string | null
  customerEmail: string | null
  customerPhone: string | null
  customerCount: number | null
  notes: string | null
  estimatedReadyTime: string | null
  externalId: string | null
  externalData: any | null
  fromPOS: boolean
  syncStatus: SyncStatus
  lastSyncAt: string | null
  items?: OrderItem[]
  payments?: Payment[]
  orderCustomers?: OrderCustomer[]
  _count?: {
    items?: number
  }
  createdBy?: Staff | null
  createdAt: string
  updatedAt: string
  // ▼ Square-style drawer additions (2026-04-19)
  terminalId: string | null
  terminal?: { id: string; name: string } | null
  actions?: OrderAction[]
  completedAt?: string | null
  /**
   * Promociones vendidas en la orden (2026-08-18). Opcional: los endpoints que
   * aún no la mandan dejan el detalle exactamente como estaba.
   */
  promotions?: OrderPromotionSummary[]
  /**
   * Carril del reembolso, independiente del saldo (2026-08-18). Opcional a
   * propósito: si el campo no viene, la pantalla se comporta como siempre.
   */
  refundState?: OrderRefundState
  /** Lo devuelto, en PESOS y positivo. 0 cuando no hay reembolsos. */
  refundedAmount?: number
  /**
   * «Nueva factura» (28-oct-2026), sólo con `conFactura`: la venta ya tiene su factura vigente (la regla del candado de emisión del
   * servidor). Opcional a propósito: un servidor anterior no lo manda y la venta sale sin marca; el servidor sigue impidiendo la doble
   * factura.
   */
  facturada?: boolean
  /** La cancelación de su factura está pedida: sólo el servidor (preguntándole al PAC) sabe si ya se puede volver a facturar. */
  facturaEnCancelacion?: boolean
  /** Es la cuenta de un encargo: su folio («E-0142-2») se lee completo. */
  workOrderId?: string | null
  /** La cuenta de un encargo que facturó su contador por fuera. */
  invoicedOutsideAt?: string | null
  /** Cargos del comercio de un pedido de app (bolsa, envío propio), en pesos; la factura los timbra aparte. Llega como texto. */
  deliveryFeeAmount?: number | string
  /** Cargo por servicio de la cuenta, en pesos; suma al total. */
  serviceChargeAmount?: number | string
}

// Junction table for many-to-many Order <-> Customer relationship
export interface OrderCustomer {
  id: string
  orderId: string
  customerId: string
  isPrimary: boolean
  addedAt: string
  customer: ConContactoOculto & {
    id: string
    firstName: string
    lastName: string
    email: string | null
    phone: string | null
    loyaltyPoints: number
    visitCount: number
    totalSpent: number
    customerGroup?: {
      id: string
      name: string
      color: string | null
    } | null
  }
}

// Modelo Payment completo según el schema Prisma
export interface Payment {
  exchange?: ExchangeLinks
  /** Medio de sistema (`STORE_CREDIT`, `GIFT_CARD`…), opcional: un servidor viejo no lo manda. */
  tenderSystemKind?: string | null
  /** Aparato que hizo el cobro (terminal o POS); null = sin aparato; `name` null = terminal trasladada. Opcional: servidor viejo. */
  device?: { id: string; name: string | null } | null
  /** Folio de la máquina de efectivo que recibió los billetes; null = no se cobró ahí. Opcional: servidor viejo. */
  cashMachineRef?: string | null
  /** De qué encargo es el abono; sin el campo no es de ninguno. */
  workOrder?: { id: string; folio: string } | null
  id: string
  venueId: string
  venue?: Venue
  orderId: string | null
  order?: Order | null
  shiftId: string | null
  shift?: Shift | null
  staffId: string | null
  staff?: Staff | null

  // Merchant account tracking
  merchantAccountId: string | null
  merchantAccount?: {
    id: string
    displayName: string | null
    externalMerchantId: string
    bankName: string | null
    clabeNumber: string | null
    accountHolder: string | null
    blumonSerialNumber: string | null
    blumonPosId: string | null
    provider: {
      id: string
      code: string
      name: string
    }
  } | null

  // Amounts
  amount: number
  tipAmount: number
  total: number
  /** Redondeo de efectivo (pesos con signo, Decimal en texto o número); fuera de `amount`. Sin el campo = 0. */
  cashRoundingAmount?: number | string

  // Payment details
  method: PaymentMethod
  status: PaymentStatus
  type: PaymentRecordType | null // REGULAR, FAST, TEST, REFUND, ADJUSTMENT
  source: string // De dónde se procesó el pago: AVOQADO_TPV, DASHBOARD_TEST, QR, WEB, APP, POS
  externalSource?: string | null // Free-text label when source === 'OTHER' (e.g. "Uber Eats")
  processorName: string | null
  processorPaymentId: string | null
  posRawData: {
    staffId?: string
    splitType?: string
    paidProductsId?: string[]
    [key: string]: any
  } | null
  processorData: {
    currency?: string
    cardBrand?: string
    typeOfCard?: string
    isInternational?: boolean
    bank?: string
    [key: string]: any // Otros campos del procesador
  } | null

  // Receipt
  receiptEmailSent: boolean
  receiptPhoneSent: boolean
  receiptEmailStatus: ReceiptStatus | null
  receiptPhoneStatus: ReceiptStatus | null

  transactions?: VenueTransaction[]

  // Transaction cost/profit (for SUPERADMIN)
  transactionCost?: {
    id: string
    transactionType: string // DEBIT, CREDIT, AMEX, INTERNATIONAL
    amount: number
    providerRate: number // Rate charged by provider
    providerCostAmount: number // What Avoqado pays to provider
    providerFixedFee: number
    venueRate: number // Rate Avoqado charges to venue
    venueChargeAmount: number // What Avoqado charges to venue
    venueFixedFee: number
    grossProfit: number // venueCharge - providerCost (Avoqado's profit)
    profitMargin: number // grossProfit / venueCharge
  } | null

  createdAt: string
  updatedAt: string

  // Campos adicionales para compatibilidad
  processedBy?: Staff | null
  cardBrand?: string
  last4?: string

  // 📸 PRE-payment verification (retail/telecommunications)
  saleVerification?: SaleVerification | null

  // ▼ Square-style drawer additions (2026-04-19)
  receipts?: Array<
    ConContactoOculto & {
      id: string
      accessKey: string
      status: string
      recipientEmail: string | null
      recipientPhone: string | null
      sentAt: string | null
      viewedAt: string | null
      createdAt: string
    }
  >
  // Hoisted by backend mapOrderPaymentsWithRefunds():
  originalPaymentId?: string | null
  refundReason?: string | null
  refunds?: Array<{
    id: string
    amount: number
    createdAt: string
    refundReason: string | null
  }>
  authorizationNumber?: string | null
  referenceNumber?: string | null
  maskedPan?: string | null
  entryMode?: string | null
}

// 📸 Sale verification evidence (photos + barcodes)
// Used by retail/telecommunications venues to capture evidence before payment
export interface SaleVerification {
  id: string
  venueId: string
  paymentId: string
  staffId: string
  photos: string[] // Array of Firebase Storage URLs
  scannedProducts: Array<{
    barcode: string
    format: string
    productId?: string
    productName?: string
    inventoryDeducted?: boolean
  }>
  status: 'PENDING' | 'VERIFIED' | 'REJECTED'
  inventoryDeducted: boolean
  deviceId?: string
  notes?: string
  createdAt: string
  updatedAt: string
}

// Versión simplificada de Terminal para compatibilidad
export interface TerminalSimple {
  id: string
  name: string
  serialNumber: string
  type: TerminalType
  status: TerminalStatus
  venueId: string
}

// Versión simplificada de Table para compatibilidad
export interface TableSimple {
  id: string
  number: string
  section: string | null
  capacity: number
}

// Note: This simplified OrderItem interface is kept for backward compatibility
// but the main OrderItem interface (above) should be used for new code
export interface OrderItemSimple {
  id: string
  quantity: number
  unitPrice: number
  total: number
  notes: string | null
  product?: Product | null // Optional for serialized inventory items
  productName?: string | null // Snapshot field for when productId is null
}

// ==========================================
// INTERFACES ADICIONALES PARA MODELOS DEL SCHEMA
// ==========================================

// Sistema de inventario
export interface Inventory {
  id: string
  productId: string
  product?: Product
  venueId: string
  venue?: Venue
  currentStock: number
  reservedStock: number
  minimumStock: number
  maximumStock: number | null

  lastRestockedAt: string | null
  lastCountedAt: string | null

  movements?: InventoryMovement[]

  updatedAt: string
}

export interface InventoryMovement {
  id: string
  inventoryId: string
  inventory?: Inventory

  type: MovementType
  quantity: number
  previousStock: number
  newStock: number

  reason: string | null
  reference: string | null

  createdBy: string | null
  createdAt: string
}

// Sistema de modificadores
export interface ModifierGroup {
  id: string
  venueId: string
  venue?: Venue

  name: string
  description: string | null

  required: boolean
  allowMultiple: boolean
  /** La misma opción se puede elegir varias veces (encargo a508f4). Servidores viejos no lo mandan. */
  allowRepeat?: boolean
  minSelections: number
  maxSelections: number | null

  displayOrder: number
  active: boolean

  modifiers?: Modifier[]
  products?: ProductModifierGroup[]

  createdAt: string
  updatedAt: string
}

export interface Modifier {
  id: string
  groupId: string
  group?: ModifierGroup

  name: string
  price: number

  active: boolean

  /** Código del extra en el OTRO sistema de caja (caja externa); sale impreso en el vale. */
  sku?: string | null
  /** Veces que se puede elegir en un grupo que deja repetir; null = hasta el máximo del grupo (encargo a508f4). */
  maxQuantity?: number | null

  // Inventory tracking fields (Toast/Square pattern)
  rawMaterialId?: string | null
  rawMaterial?: {
    id: string
    name: string
    sku?: string | null
    unit: string
    currentStock: number
    costPerUnit?: number | string | null
  } | null
  quantityPerUnit?: number | string | null // Amount of raw material per modifier unit (Decimal: the API sends it as text)
  unit?: Unit | string | null // Unit of measurement
  inventoryMode?: ModifierInventoryMode | null // ADDITION or SUBSTITUTION
  /** Platillo del menú que este extra «es» (encargo 27771e): al venderse descuenta su inventario. */
  linkedProductId?: string | null
  linkedProduct?: ModifierLinkedProduct | null

  orderItems?: OrderItemModifier[]
}

/** Lo que el servidor devuelve del platillo ligado a un extra. */
export interface ModifierLinkedProduct {
  id: string
  name: string
  trackInventory?: boolean
  inventoryMethod?: 'QUANTITY' | 'RECIPE' | null
  soldByWeight?: boolean
  active?: boolean
  deletedAt?: string | null
  categoryName?: string | null
}

export interface ProductModifierGroup {
  id: string
  productId: string
  product?: Product
  groupId: string
  group?: ModifierGroup

  displayOrder: number
}

export interface OrderItemModifier {
  id: string
  orderItemId: string
  orderItem?: OrderItem
  modifierId: string
  modifier?: Modifier

  quantity: number
  price: number
}

// Operaciones
export interface Table {
  id: string
  venueId: string
  venue?: Venue

  number: string
  section: string | null
  capacity: number
  qrCode: string

  active: boolean

  orders?: Order[]
}

// Shift breakdown types (for detailed shift reports)

/** Cómo pintar el método. Evita el viejo "todo lo que no es efectivo es tarjeta". */
export type PaymentMethodKind = 'CASH' | 'CARD' | 'OTHER'

export interface PaymentMethodBreakdown {
  /**
   * El método REAL del backend: `CASH`, `CREDIT_CARD`, `DEBIT_CARD`, `BANK_TRANSFER`…
   *
   * 🔴 Antes esto era el literal `'CASH' | 'CARD'` y el backend colapsaba todo a esas dos
   * cubetas, así que el dueño no veía débito contra crédito aunque la base sí lo guarda.
   * El tipo mentía sin romper la compilación, porque la respuesta llega sin tipar.
   * Ahora el backend manda el método real + `kind` + `label`.
   */
  method: string
  kind: PaymentMethodKind
  /** Etiqueta en español que ya manda el backend ("Tarjeta de débito"). */
  label: string
  total: number
  tips: number
  count: number
  percentage: number
  /**
   * Desglose por etiqueta del cobro dentro de este método (`tenderLabel`, o `externalSource` en lo viejo),
   * tal como lo arma `buildPaymentBreakdown` del servidor: p. ej. bajo CASH, «Gaveta» y «Efectivo · máquina».
   * Opcional: el servidor sólo lo manda cuando algún cobro del método trae etiqueta.
   */
  children?: Array<{ label: string; total: number; tips: number; count: number }>
  /** Sólo tarjeta: las marcas de ESTE método, con su % de este total. Un servidor anterior no lo manda (hz:801a9cf9:D10). */
  cardBrands?: CardBrandBreakdown[]
}

export interface CardBrandBreakdown {
  brand: string // VISA, MASTERCARD, AMEX, etc.
  total: number
  count: number
  percentage: number
}

export interface StaffBreakdown {
  staffId: string
  name: string
  sales: number
  tips: number
  tipPercentage: number
  ordersCount: number
  paymentsCount: number
}

export interface TopProduct {
  name: string
  quantity: number
  revenue: number
}

export interface ShiftPayment {
  id: string
  amount: number
  tipAmount: number
  total: number
  method: string
  cardBrand: string | null
  cardLast4: string | null
  staffName: string | null
  staffId: string | null
  orderId: string | null
  createdAt: string
}

export interface ShiftOrder {
  id: string
  orderNumber: number | null
  total: number
  subtotal: number
  tableName: string | null
  staffName: string | null
  staffId: string | null
  paymentMethod: string | null
  cardBrand: string | null
  cardLast4: string | null
  createdAt: string
  itemsCount: number
  items: Array<{
    name: string
    quantity: number
    price: number
  }>
}

export interface ShiftStats {
  totalPayments: number
  totalOrders: number
  totalProducts: number
  avgOrderValue: number
  avgTipPercentage: number
}

export interface Shift {
  id: string
  venueId: string
  venue?: Venue & { timezone?: string }
  staffId: string
  staff?: Staff
  turnId?: number

  startTime: string
  endTime: string | null

  // Cash management
  startingCash: number
  endingCash: number | null
  cashDeclared?: number | null
  cashDifference: number | null

  // Summary
  totalSales: number
  totalTips: number
  totalOrders: number

  status: ShiftStatus
  notes: string | null

  // Detailed data (from getShiftById)
  orders?: ShiftOrder[]
  payments?: ShiftPayment[]

  // Breakdowns (from getShiftById)
  paymentMethodBreakdown?: PaymentMethodBreakdown[]
  cardBrandBreakdown?: CardBrandBreakdown[]
  staffBreakdown?: StaffBreakdown[]
  topProducts?: TopProduct[]
  stats?: ShiftStats

  createdAt: string
  updatedAt: string
}

// Billing y fees
export interface FeeSchedule {
  id: string
  name: string
  description: string | null

  tiers?: FeeTier[]
  venues?: Venue[]

  active: boolean
}

export interface FeeTier {
  id: string
  scheduleId: string
  schedule?: FeeSchedule

  minVolume: number
  maxVolume: number | null
  percentage: number
}

export interface Invoice {
  id: string
  organizationId: string
  organization?: Organization

  invoiceNumber: string
  periodStart: string
  periodEnd: string
  dueDate: string

  // Amounts
  subtotal: number
  taxAmount: number
  total: number

  status: InvoiceStatus
  paidAt: string | null

  items?: InvoiceItem[]

  createdAt: string
}

export interface InvoiceItem {
  id: string
  invoiceId: string
  invoice?: Invoice

  type: ChargeType
  description: string
  venueId: string | null

  quantity: number
  unitPrice: number
  amount: number
}

// Payments & Transactions
export interface VenueTransaction {
  id: string
  venueId: string
  venue?: Venue
  paymentId: string
  payment?: Payment

  type: TransactionType

  // Amounts
  grossAmount: number
  feeAmount: number
  netAmount: number

  // Settlement
  status: SettlementStatus
  settledAt: string | null
  settlementId: string | null

  createdAt: string
}

export interface Review extends ConContactoOculto {
  id: string
  venueId: string
  venue?: Venue

  // Rating
  overallRating: number
  foodRating: number | null
  serviceRating: number | null
  ambienceRating: number | null

  /** La pregunta del dueño que leyó el cliente; null = la de fábrica, o no se sabe. */
  question?: string | null
  /** Las otras preguntas del dueño, con el texto que leyó el cliente. */
  answers?: { question: string; rating: number }[]

  comment: string | null

  // Customer info
  customerName: string | null
  customerEmail: string | null

  // Source
  source: ReviewSource
  externalId: string | null

  terminalId: string | null
  terminal?: Terminal | null

  paymentId: string | null
  payment?: Payment | null

  servedById: string | null
  servedBy?: Staff | null

  // Response
  responseText: string | null
  respondedAt: string | null
  responseAutomated: boolean

  createdAt: string
  updatedAt: string
}

export enum DiscountType {
  PERCENTAGE = 'PERCENTAGE',
  FIXED_AMOUNT = 'FIXED_AMOUNT',
  COMP = 'COMP',
}

export enum DiscountScope {
  ORDER = 'ORDER',
  ITEM = 'ITEM',
  CATEGORY = 'CATEGORY',
  MODIFIER = 'MODIFIER',
  MODIFIER_GROUP = 'MODIFIER_GROUP',
  CUSTOMER_GROUP = 'CUSTOMER_GROUP',
  QUANTITY = 'QUANTITY',
}

// Terminal completo según schema Prisma
export interface Terminal {
  id: string
  venueId: string
  venue?: Venue

  serialNumber: string
  name: string
  type: TerminalType

  // Status
  status: TerminalStatus
  lastHeartbeat: string | null
  isLocked: boolean
  lockedAt?: string | null
  lockedBy?: string | null

  // Configuration
  config: any | null

  reviews?: Review[]

  createdAt: string
  updatedAt: string
}

export interface ActivityLog {
  id: string
  staffId: string | null
  staff?: Staff | null
  venueId: string

  action: string
  entity: string | null
  entityId: string | null

  data: any | null
  ipAddress: string | null
  userAgent: string | null

  createdAt: string
}

export interface Customer {
  id: string
  email: string | null
  phone: string | null

  firstName: string | null
  lastName: string | null
  birthDate: string | null
  gender: string | null

  // Auth
  password: string | null
  provider: AuthProvider
  providerId: string | null

  // Preferences
  language: string
  marketingConsent: boolean

  active: boolean

  createdAt: string
  updatedAt: string
}

// ==========================================
// TIPOS DE SESIÓN / CONTEXTO (Datos "aplanados" por el backend)
// ==========================================

// Representa la información del usuario logueado (transformación del Staff para el frontend)
export interface OrganizationMembership {
  organizationId: string
  organizationName: string
  role: 'OWNER' | 'ADMIN' | 'VIEWER' | 'MEMBER'
  /** Navigation hint only. The organization-scoped access endpoint remains authoritative. */
  masterCatalogVisible: boolean
}

export interface User {
  id: string
  firstName: string
  lastName: string
  email: string
  emailVerified: boolean
  photoUrl: string | null
  phone: string | null
  organizationId: string
  // El backend debe transformar StaffVenue en esto para mantener la consistencia
  venues: SessionVenue[]
  // Donde cobra pero no entra al panel; `venues` ya no las trae (`lib/sinPanel.ts`)
  sinPanel?: SessionVenue[]
  // El rol más alto que tiene el usuario en todas sus asignaciones
  role: StaffRole
  // Optional during the staged rollout so older auth servers fail closed.
  organizationMemberships?: OrganizationMembership[]
  // Tres casos distintos (sin el campo, `null` y leído): ver `BusinessPanel`.
  businessPanel?: import('@/services/auth.service').BusinessPanel | null
  // Igual, para quien ve juntas sucursales que no son suyas: ver `ZonePanel`.
  zonePanel?: import('@/services/auth.service').ZonePanel | null
  wizardVersion?: number | null
  onboardingCompleted?: boolean
  createdAt: string
  lastLogin: string | null
}

// Representa un Venue simplificado para el contexto de sesión
export interface SessionVenue {
  id: string
  name: string
  slug: string
  logo: string | null
  type?: string // Business type for sector-aware UI terminology (VenueType)
  address: string
  city: string
  timezone: string
  currency: string
  // `false` = no entra al panel de esta sucursal; sin el campo, sí
  panel?: boolean
  // El rol que el usuario logueado tiene EN ESTE venue específico
  role: StaffRole
  // Cómo se llama ese puesto en este negocio. A quien es dueño de la organización sin ficha aquí le llega el nombre genérico
  roleDisplayName?: string | null
  // Venue operational status (single source of truth)
  // Use status === 'TRIAL' to check if venue is in demo mode
  status?: VenueStatus
  // PIN for TPV quick login (from StaffVenue.pin)
  pin?: string | null
  // Custom permissions for this user in this venue (from StaffVenue.permissions)
  permissions?: string[] | null
  // KYC Verification (for payment processing access control)
  kycStatus?: 'NOT_SUBMITTED' | 'PENDING_REVIEW' | 'IN_REVIEW' | 'VERIFIED' | 'REJECTED' | null
  kycRejectionReason?: string | null
  // Organization info (needed for VenuesSwitcher grouping)
  organizationId?: string
  organization?: { id: string; name: string } | null
  // Las features disponibles en este venue (estructura compatible con frontend actual)
  features: Array<{
    feature: {
      id: string
      code: string
      name: string
    }
    active: boolean
  }>
  // Modules enabled for this venue (for module-based access control like WHITE_LABEL_DASHBOARD)
  modules?: Array<{
    module: {
      id: string
      code: string
      name: string
    }
    enabled: boolean
    config?: Record<string, unknown>
  }>
  // Sidebar visibility settings (from VenueSettings)
  settings?: {
    enableShifts: boolean
    hiddenSidebarItems: string[]
    attendanceEnabled?: boolean // viaja en auth/status y login: el sidebar y la pantalla de asistencia lo necesitan
    rotatingShiftsEnabled?: boolean // turnos rotativos (fase 1 "como Sesame"), viaja igual
    attendanceGraceMinutes?: number
    attendanceLateAlertEnabled?: boolean
    requireClockInPhoto?: boolean // «Foto de entrada»: viaja en auth/status y login
    /** Propiedad de mesa (PRO): solo el mesero dueño modifica/cierra sus mesas. */
    enforceTableOwnership?: boolean
  } | null
}

// ==========================================
// TEAM MANAGEMENT TYPES
// ==========================================

export interface TeamMember {
  id: string
  staffId: string
  firstName: string
  lastName: string
  email: string
  role: StaffRole
  active: boolean
  startDate: string
  endDate: string | null
  pin: string | null
  totalSales: number
  totalTips: number
  totalOrders: number
  averageRating: number
  permissionSetId: string | null
  permissionSetName: string | null
  /** Puestos vigentes (RH 1a). Opcional: servidores anteriores a RH no lo mandan. */
  currentAssignments?: Asignacion[]
  /** El rango con que cuenta: OWNER si es la dueña de la organización aunque su puesto aquí sea menor (hz:4f44541a:D3). Opcional. */
  effectiveRole?: StaffRole
}

export interface TeamMemberDetails extends TeamMember {
  staffId: string
  venue: {
    id: string
    name: string
    organization: {
      name: string
    }
  }
}

export interface TeamInvitation {
  id: string
  email: string
  role: StaffRole
  status: InvitationStatus
  expiresAt: string
  createdAt: string
  message?: string
  invitedBy: {
    name: string
  }
}

export interface InviteTeamMemberRequest {
  email: string
  firstName: string
  lastName: string
  role: StaffRole
  message?: string
}

export interface UpdateTeamMemberRequest {
  role?: StaffRole
  active?: boolean
  pin?: string | null
}

// ==========================================
// TIPOS COMPATIBLES CON CÓDIGO FRONTEND ACTUAL
// Estos tipos están siendo reemplazados gradualmente por las versiones
// completas del schema Prisma arriba. Mantener hasta completar migración.
// ==========================================

// Los siguientes tipos OBSOLETOS han sido reemplazados por versiones Legacy arriba:
// - OrderLegacy (reemplaza Order antiguo)
// - PaymentLegacy (reemplaza Payment antiguo)
// - TableLegacy (reemplaza Table antiguo)
// - TerminalSimple (reemplaza Terminal/TPV antiguo)

// Las siguientes interfaces se han eliminado totalmente y sus reemplazos son:
// - Bill -> Order
// - Tip -> Payment.tipAmount
// - AvoqadoMenu -> Menu
// - AvoqadoProduct -> Product
// - Category -> MenuCategory
// - Tpv -> Terminal

// OBSOLETO: Reemplazado por `User` o `Staff[]`.
// export interface Users { ... }

// TODO: Migrar componentes que usen estos tipos legados.

// ==========================================
// MENU SYSTEM DTOs (Data Transfer Objects)
// ==========================================

// DTOs para operaciones de menús
export interface CreateMenuDto {
  name: string
  description?: string | null
  type: MenuType
  displayOrder?: number
  active?: boolean
  appliesToDevices?: boolean
  appliesToOnline?: boolean
  startDate?: string | null
  endDate?: string | null
  availableFrom?: string | null
  availableUntil?: string | null
  availableDays?: string[]
}

export interface UpdateMenuDto {
  name?: string
  description?: string | null
  type?: MenuType
  displayOrder?: number
  active?: boolean
  appliesToDevices?: boolean
  appliesToOnline?: boolean
  startDate?: string | null
  endDate?: string | null
  availableFrom?: string | null
  availableUntil?: string | null
  availableDays?: string[]
}

export interface CloneMenuDto {
  name: string
  copyCategories?: boolean
  copyProducts?: boolean
  copyModifiers?: boolean
}

// DTOs para operaciones de categorías de menú
export interface CreateMenuCategoryDto {
  name: string
  description?: string | null
  slug?: string
  displayOrder?: number
  imageUrl?: string | null
  color?: string | null
  icon?: string | null
  parentId?: string | null
  active?: boolean
  availableFrom?: string | null
  availableUntil?: string | null
  availableDays?: string[]
}

export interface UpdateMenuCategoryDto {
  name?: string
  description?: string | null
  slug?: string
  displayOrder?: number
  imageUrl?: string | null
  color?: string | null
  icon?: string | null
  parentId?: string | null
  active?: boolean
  availableFrom?: string | null
  availableUntil?: string | null
  availableDays?: string[]
}

// OBSOLETO: Reemplazado por `ModifierGroup` y el nuevo `Modifier`
// export interface ModifierGroup { ... }

// ==========================================
// ROLE CONFIG TYPES (Custom Role Display Names)
// ==========================================

/**
 * Role configuration for custom display names per venue.
 * Allows venues to customize how roles are displayed in the UI
 * without changing the underlying StaffRole enum.
 */
export interface RoleConfig {
  role: StaffRole
  displayName: string
  description: string | null
  icon: string | null
  color: string | null
  isActive: boolean
  sortOrder: number
  /**
   * ¿Este rol aparece en el selector de "Vendedor" del POS? Default true
   * (todos salen). Opcional por rollout: un server sin el campo ⇒ true.
   */
  showAsSeller?: boolean
}

/**
 * Input type for updating role configurations.
 * Only role and displayName are required.
 */
export interface RoleConfigInput {
  role: StaffRole
  displayName: string
  description?: string | null
  icon?: string | null
  color?: string | null
  isActive?: boolean
  sortOrder?: number
  /** ¿Aparece en el selector de "Vendedor" del POS? Ausente = no se toca. */
  showAsSeller?: boolean
}

/**
 * Response from the role-config API endpoints
 */
export interface RoleConfigResponse {
  configs: RoleConfig[]
}

/**
 * Default display names for roles (Spanish)
 * Used as fallback when no custom config exists
 */
export const DEFAULT_ROLE_DISPLAY_NAMES: Record<StaffRole, string> = {
  [StaffRole.SUPERADMIN]: 'Super Administrador',
  [StaffRole.OWNER]: 'Propietario',
  [StaffRole.ADMIN]: 'Administrador',
  [StaffRole.MANAGER]: 'Gerente',
  [StaffRole.CASHIER]: 'Cajero',
  [StaffRole.WAITER]: 'Mesero',
  [StaffRole.KITCHEN]: 'Cocina',
  [StaffRole.HOST]: 'Host',
  [StaffRole.VIEWER]: 'Observador',
}

// Audit trail entry on an Order (COMP, VOID, DISCOUNT, SPLIT, MERGE, TRANSFER)
export interface OrderAction {
  id: string
  orderId: string
  actionType: 'COMP' | 'VOID' | 'DISCOUNT' | 'SPLIT' | 'MERGE' | 'TRANSFER'
  performedById: string
  performedBy?: { id: string; firstName: string; lastName: string; photoUrl?: string | null } | null
  reason: string | null
  metadata: any | null
  createdAt: string
}
