import api from '@/api'

/**
 * TPV Settings - Configuration for terminal payment flow screens
 */
export interface TpvSettings {
  showReviewScreen: boolean // Show reviews screen after payment
  showTipScreen: boolean // Show tip selection screen before payment
  showReceiptScreen: boolean // Show receipt options (email/print/skip)
  defaultTipPercentage: number | null // Pre-selected tip percentage (0-100)
  tipSuggestions: number[] // Available tip percentages (default: [10, 15, 20])
  requirePinLogin: boolean // Require PIN for staff login on terminal
  // Card payment server-decoupling kill-switch (per-terminal).
  // true (default) = require Avoqado backend reachable before a card charge (legacy/safe).
  // false = allow the charge to proceed offline (goes to Blumon, records via offline queue).
  requireAvoqadoServerForCardPayment: boolean
  // Step 4: Sale Verification (for retail/telecomunicaciones venues)
  showVerificationScreen: boolean // Show verification screen after payment success
  requireVerificationPhoto: boolean // Require at least one photo in verification
  requireVerificationBarcode: boolean // Require at least one barcode scan in verification
  // Attendance verification (clock-in/out with photo + GPS)
  requireClockInPhoto: boolean // Require selfie + GPS at clock-in
  requireClockOutPhoto: boolean // Require selfie + GPS at clock-out
  requireClockInToLogin: boolean // Require active clock-in to log into TPV
  // Kiosk Mode
  kioskModeEnabled: boolean // Allow terminal to enter self-service kiosk mode
  kioskDefaultMerchantId: string | null // Pre-selected merchant for kiosk payments (skip merchant selection)
  // Home screen button visibility
  showQuickPayment: boolean // Show "Pago rápido" button on home screen
  showOrderManagement: boolean // Show "Órdenes" button on home screen
  showReports: boolean // Show "Reportes" button on home screen
  showPayments: boolean // Show "Pagos" button on home screen
  showSupport: boolean // Show "Soporte" button on home screen
  showGoals: boolean // Show sales goals pager on home screen
  showMessages: boolean // Show "Mensajes" button on home screen
  showTrainings: boolean // Show "Entrenamientos" button on home screen
  showCheckout: boolean // Show "Cobro" button on home screen
  // Crypto payment option (B4Bit integration)
  showCryptoOption: boolean // Show crypto payment button in merchant selection
  // Evidence rules (PlayTelecom — boolean toggles)
  requireDepositPhoto?: boolean
  requireFacadePhoto?: boolean
  // Module toggles for TPV
  enableCashPayments?: boolean
  enableCardPayments?: boolean
  enableBarcodeScanner?: boolean
  enableSerializedInventory?: boolean
  // Venue-level attendance toggle
  attendanceTracking?: boolean
  // Cellular Failover (experimental — shown only in per-terminal mode for canary rollout)
  cellularFailoverMode: 'OFF' | 'MANUAL_TOGGLE' | 'AUTO_SHADOW' | 'AUTO_ENFORCED'
  cellularFailoverBadReadingsThreshold: number // >=1
  cellularFailoverCooldownSeconds: number // >=0
  cellularFailoverMinCellHoldSeconds: number // >=0
  // Per-terminal override of VenueSettings.trackPromoterLocation ("Cambaceo").
  // null = inherit venue setting (default). true = always track on this terminal.
  // false = never track on this terminal, even if the venue has it on.
  trackPromoterLocationOverride?: boolean | null
  // Bloqueo de pantalla con PIN del POS de ANDROID y de WINDOWS (hz:5e806e4b). Sólo OWNER/ADMIN/SUPERADMIN los cambian.
  // Sin default a propósito: un SERVIDOR que todavía no los manda deja `undefined` y la pestaña no ofrece cambiarlos.
  screenLockEnabled?: boolean
  screenLockMinutes?: number // 1, 2, 5 o 10
}

/** Cellular failover mode literal used in forms + selects */
export type CellularFailoverMode = TpvSettings['cellularFailoverMode']

/**
 * Default TPV settings - used as fallback when backend doesn't return all fields
 */
export const DEFAULT_TPV_SETTINGS: TpvSettings = {
  showReviewScreen: true,
  showTipScreen: true,
  showReceiptScreen: true,
  defaultTipPercentage: null,
  tipSuggestions: [10, 15, 20],
  // Igual que el servidor (tpv.dashboard.service.ts). Lo fija tpv-settings.defaults.test.ts.
  requirePinLogin: false,
  // Card payment kill-switch: default true (require backend before charge — legacy/safe)
  requireAvoqadoServerForCardPayment: true,
  showVerificationScreen: false,
  requireVerificationPhoto: false,
  requireVerificationBarcode: false,
  // Attendance verification disabled by default
  requireClockInPhoto: false,
  requireClockOutPhoto: false,
  requireClockInToLogin: false,
  // Kiosk Mode disabled by default
  kioskModeEnabled: false,
  kioskDefaultMerchantId: null,
  // Home screen buttons enabled by default
  showQuickPayment: true,
  // «Órdenes» es legacy (founder, 8-oct-2026) y el servidor la guarda apagada: antes el switch
  // salía prendido al crear una terminal aunque el servidor guardara `false`.
  showOrderManagement: false,
  showReports: true,
  showPayments: true,
  showSupport: true,
  showGoals: true,
  showMessages: true,
  showTrainings: true,
  showCheckout: true,
  // Crypto payment disabled by default
  showCryptoOption: false,
  // Cellular Failover — OFF by default (canary rollout per terminal)
  cellularFailoverMode: 'OFF',
  cellularFailoverBadReadingsThreshold: 3,
  cellularFailoverCooldownSeconds: 60,
  cellularFailoverMinCellHoldSeconds: 120,
  // Inherit venue setting by default (no per-terminal override)
  trackPromoterLocationOverride: null,
}

/**
 * Partial update for TPV settings - all fields optional
 *
 * `trackPromoterLocation` is write-only and asymmetric with the GET response field
 * (`trackPromoterLocationOverride`): pass `true`/`false` to set an explicit per-terminal
 * override, `null` to clear it (revert to inheriting the venue setting), or omit the key
 * entirely to leave the existing override untouched.
 */
export type TpvSettingsUpdate = Partial<TpvSettings> & {
  trackPromoterLocation?: boolean | null
}

/**
 * Venue-level TPV settings subset (applied to ALL terminals in a venue)
 */
export interface VenueTpvSettings {
  attendanceTracking: boolean
  // "Cambaceo": la TPV registra la ubicación del promotor cada hora (11:00–18:00)
  trackPromoterLocation: boolean
  enableCashPayments: boolean
  enableCardPayments: boolean
  enableBarcodeScanner: boolean
  requireDepositPhoto: boolean
  requireFacadePhoto: boolean
  // Attendance — lateness detection (stored in VenueSettings)
  // NULL = inherit from OrganizationAttendanceConfig (or system default).
  // Non-null = venue-level override.
  expectedCheckInTime: string | null
  latenessThresholdMinutes: number | null
  geofenceRadiusMeters: number | null
  enableSerializedInventory: boolean
}

/** Lo que responde el guardado por sucursal: los ajustes y a cuántas terminales llegó (opcionales: un server viejo no los manda). */
export type VenueTpvSettingsSaved = VenueTpvSettings & { terminalsUpdated?: number; terminalsOmitted?: number }

const DEFAULT_VENUE_TPV_SETTINGS: VenueTpvSettings = {
  attendanceTracking: false,
  trackPromoterLocation: false,
  enableCashPayments: true,
  enableCardPayments: true,
  enableBarcodeScanner: true,
  requireDepositPhoto: false,
  requireFacadePhoto: false,
  // null = inherit from org (no venue-level override)
  expectedCheckInTime: null,
  latenessThresholdMinutes: null,
  geofenceRadiusMeters: null,
  enableSerializedInventory: false,
}

/**
 * Merchant account assigned to a terminal
 */
export interface TerminalMerchant {
  id: string
  displayName: string
  active: boolean
}

/**
 * Service for managing TPV (Terminal Point of Sale) settings
 * These settings control the payment flow screens on individual Android terminals
 * Each terminal can have its own configuration
 */
export const tpvSettingsService = {
  /**
   * Get TPV settings for a specific terminal
   * Applies defaults for any missing fields to prevent undefined values
   * @permission tpv-settings:read (MANAGER+)
   */
  async getSettings(tpvId: string): Promise<TpvSettings> {
    const response = await api.get(`/api/v1/dashboard/tpv/${tpvId}/settings`)
    // Merge with defaults to ensure all fields have values (prevents undefined in Switch components)
    return { ...DEFAULT_TPV_SETTINGS, ...response.data }
  },

  /**
   * Update TPV settings for a specific terminal (partial update)
   * @permission tpv-settings:update (ADMIN+)
   */
  async updateSettings(tpvId: string, settings: TpvSettingsUpdate): Promise<TpvSettings> {
    const response = await api.put(`/api/v1/dashboard/tpv/${tpvId}/settings`, settings)
    return response.data
  },

  /**
   * Get merchants assigned to a specific terminal
   * Used for kiosk default merchant dropdown
   * @permission tpv-settings:read (MANAGER+)
   */
  async getTerminalMerchants(tpvId: string): Promise<TerminalMerchant[]> {
    const response = await api.get(`/api/v1/dashboard/tpv/${tpvId}/merchants`)
    return response.data.data || []
  },

  // ============================================
  // Venue-Level TPV Settings (bulk — all terminals)
  // ============================================

  /**
   * Get venue-level TPV settings (applied to ALL terminals)
   * @permission venues:read (MANAGER+)
   */
  async getVenueSettings(venueId: string): Promise<VenueTpvSettings> {
    const response = await api.get(`/api/v1/dashboard/venues/${venueId}/settings/tpv`)
    return { ...DEFAULT_VENUE_TPV_SETTINGS, ...response.data }
  },

  /**
   * Update venue-level TPV settings (bulk updates ALL terminals)
   * @permission venues:update (ADMIN+)
   */
  async updateVenueSettings(venueId: string, settings: Partial<VenueTpvSettings>): Promise<VenueTpvSettingsSaved> {
    const response = await api.put(`/api/v1/dashboard/venues/${venueId}/settings/tpv`, settings)
    return response.data
  },
}

export default tpvSettingsService
