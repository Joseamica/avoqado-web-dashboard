import api from '@/api'
import { PLAZO_DE_UN_CAMBIO } from '@/lib/respuestaDudosa'

/**
 * Terminal Types & Interfaces
 */
export enum TerminalType {
  TPV_ANDROID = 'TPV_ANDROID',
  TPV_IOS = 'TPV_IOS',
  PRINTER_RECEIPT = 'PRINTER_RECEIPT',
  PRINTER_KITCHEN = 'PRINTER_KITCHEN',
  KDS = 'KDS',
}

export enum TerminalStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  MAINTENANCE = 'MAINTENANCE',
  RETIRED = 'RETIRED',
}

/**
 * Live-migration status carried by each terminal in the list response
 * (Task 6 — resume/cancel support). Non-null while a FACTORY RESET command
 * is in flight and the device hasn't reappeared under the new venue yet.
 */
export interface TerminalMigrationInfo {
  inProgress: boolean
  commandId: string
  fromVenueId: string
  toVenueId: string
}

export interface BlockingTerminalPaymentRequest {
  requestId: string
  venueId: string
  amount: number
  status: string
  createdAt: string
  ageMinutes: number
}

export interface TerminalPaymentReleaseResult {
  success: boolean
  released: boolean
  status: string | null
  paymentId?: string | null
  message?: string
}

export interface Terminal {
  id: string
  venueId: string
  venue: {
    id: string
    name: string
    slug: string
  }
  /** In-flight venue migration, or null when none is pending. */
  migration?: TerminalMigrationInfo | null
  blockingPaymentRequest?: BlockingTerminalPaymentRequest | null
  serialNumber: string
  name: string
  type: TerminalType
  brand?: string
  model?: string
  status: TerminalStatus
  lastHeartbeat?: string
  version?: string
  systemInfo?: any
  ipAddress?: string
  config?: any
  assignedMerchantIds: string[]
  preferredProcessor?: string
  mentaTerminalId?: string
  mentaLastSync?: string
  activationCode?: string
  activationCodeExpiry?: string
  activatedAt?: string
  activatedBy?: string
  activationAttempts?: number
  lastActivationAttempt?: string
  createdAt: string
  updatedAt: string
}

export interface CreateTerminalRequest {
  venueId: string
  serialNumber: string
  name: string
  type: TerminalType
  brand?: string
  model?: string
  assignedMerchantIds?: string[]
  generateActivationCode?: boolean
  /** Optional pre-configured TPV settings (toggles, tip percentages, etc). */
  configOverrides?: Partial<import('./tpv-settings.service').TpvSettings>
}

export interface UpdateTerminalRequest {
  name?: string
  status?: TerminalStatus
  assignedMerchantIds?: string[]
  brand?: string
  model?: string
  /**
   * Task 54: re-parent the terminal to another venue. Backend clears
   * `assignedMerchantIds` atomically on venue move (cross-tenant safety).
   * Used by the "Anexar terminal existente" flow in the AngelPay wizard.
   */
  venueId?: string
}

export interface ActivationCodeResponse {
  activationCode: string
  expiresAt: string
  expiresIn: number
  terminalId: string
  serialNumber: string
  venueName: string
}

/**
 * Terminal Migration Types (Task 6 — venue migration)
 */
export interface MigrationBlocker {
  code: string
  message: string
}
export interface MigrationWarning {
  code: string
  message: string
}
export interface PreflightResult {
  canProceed: boolean
  fromVenueId: string
  toVenueId: string
  blockers: MigrationBlocker[]
  warnings: MigrationWarning[]
  /**
   * Merchant-carry eligibility for this origin/destination pair (Task 3).
   * Computed unconditionally on every preflight call, regardless of whether
   * `migrateMerchant` was set — only the presence of the two hard blockers
   * that gate `canProceed` depends on the flag.
   */
  merchantMigration: {
    available: boolean
    reason?: 'CROSS_ORG' | 'ORIGIN_HAS_NO_MERCHANT' | 'DESTINATION_ALREADY_CONFIGURED'
    merchants: { id: string; displayName: string | null }[]
  }
}
export interface MigrateExecuteResult {
  commandId: string
  fromVenueId: string
  toVenueId: string
  startedAt: string
}
export interface MigrateStatusResult {
  commandStatus: string
  commandDelivered: boolean
  reboundAfterWipe: boolean
  currentlyOnline: boolean
  onlineUnderNewVenue: boolean
  confirmed: boolean
  elapsedMs: number
}

/**
 * Get all terminals (cross-venue)
 *
 * @param filters Optional filters: venueId, status, type
 * @returns List of terminals
 */
export async function getAllTerminals(filters?: { venueId?: string; status?: string; type?: string }): Promise<Terminal[]> {
  const response = await api.get('/api/v1/dashboard/superadmin/terminals', {
    params: filters,
  })
  return response.data.data
}

/**
 * Get terminal by ID
 *
 * @param terminalId Terminal ID
 * @returns Terminal data
 */
export async function getTerminalById(terminalId: string): Promise<Terminal> {
  const response = await api.get(`/api/v1/dashboard/superadmin/terminals/${terminalId}`)
  return response.data.data
}

export async function releaseTerminalPaymentRequest(
  requestId: string,
  data: { venueId: string; reason: string },
): Promise<TerminalPaymentReleaseResult> {
  // D6: `repetible` — el servidor aguanta la liberación repetida (la segunda contesta `released: false` sin tocar nada), así
  // que tras un corte de red se reenvía sola, como siempre (lo prueba `TpvId.management-surfaces.test.tsx`).
  const response = await api.post(
    `/api/v1/dashboard/superadmin/terminals/payment-requests/${encodeURIComponent(requestId)}/release`,
    data,
    { repetible: true },
  )
  return response.data
}

/**
 * Create new terminal
 *
 * @param data Terminal creation data
 * @returns Created terminal, optional activation code, and auto-attached merchants
 */
export async function createTerminal(data: CreateTerminalRequest): Promise<{
  terminal: Terminal
  activationCode?: ActivationCodeResponse
  autoAttachedMerchants?: Array<{ id: string; displayName: string | null }>
}> {
  const response = await api.post('/api/v1/dashboard/superadmin/terminals', data)
  return {
    terminal: response.data.data,
    activationCode: response.data.activationCode,
    autoAttachedMerchants: response.data.autoAttachedMerchants,
  }
}

/**
 * Update terminal
 *
 * @param terminalId Terminal ID
 * @param data Update data
 * @returns Updated terminal
 */
export async function updateTerminal(terminalId: string, data: UpdateTerminalRequest): Promise<Terminal> {
  const response = await api.patch(`/api/v1/dashboard/superadmin/terminals/${terminalId}`, data)
  return response.data.data
}

/**
 * Generate activation code for terminal
 *
 * @param terminalId Terminal ID
 * @returns Activation code data
 */
export async function generateActivationCode(terminalId: string): Promise<ActivationCodeResponse> {
  const response = await api.post(`/api/v1/dashboard/superadmin/terminals/${terminalId}/generate-activation-code`)
  return response.data.data
}

/**
 * Delete terminal
 *
 * @param terminalId Terminal ID
 */
export async function deleteTerminal(terminalId: string): Promise<void> {
  await api.delete(`/api/v1/dashboard/superadmin/terminals/${terminalId}`)
}

/**
 * Activate a pre-registered terminal without a code, whether it is on or not. The server activates it right away.
 *
 * The terminal must:
 * - Have never been activated (no activatedAt) and not be retired
 * - Have a serialNumber
 *
 * @param terminalId Terminal ID
 * @returns `message`: what the server says whoever holds the terminal will see
 */
export async function sendRemoteActivation(terminalId: string): Promise<{
  commandId: string
  correlationId: string
  status: string
  message?: string
  terminal: {
    id: string
    name: string
    serialNumber: string
    venue: { id: string; name: string; slug: string }
  }
}> {
  const response = await api.post(`/api/v1/dashboard/superadmin/terminals/${terminalId}/remote-activate`, undefined, PLAZO_DE_UN_CAMBIO)
  return response.data.data
}

/**
 * Check if terminal is online based on last heartbeat
 *
 * @param lastHeartbeat Last heartbeat timestamp
 * @param thresholdMinutes Threshold in minutes (default: 5)
 * @returns Boolean indicating if terminal is online
 */
export function isTerminalOnline(lastHeartbeat?: string, thresholdMinutes = 5): boolean {
  if (!lastHeartbeat) return false

  const lastHeartbeatDate = new Date(lastHeartbeat)
  const now = new Date()
  const diffMs = now.getTime() - lastHeartbeatDate.getTime()
  const diffMinutes = diffMs / (1000 * 60)

  return diffMinutes < thresholdMinutes
}

/**
 * App Update Types (for INSTALL_VERSION command)
 */
export interface AppUpdate {
  id: string
  versionName: string
  versionCode: number
  environment: 'SANDBOX' | 'PRODUCTION'
  downloadUrl: string
  fileSize: string
  checksum: string
  releaseNotes?: string
  isRequired: boolean
  isActive: boolean
  minAndroidSdk: number
  createdAt: string
}

/**
 * Get all app updates (for INSTALL_VERSION version selector)
 *
 * @param environment Optional filter by environment
 * @returns List of app updates
 */
export async function getAppUpdates(environment?: 'SANDBOX' | 'PRODUCTION'): Promise<AppUpdate[]> {
  const response = await api.get('/api/v1/superadmin/app-updates', {
    params: environment ? { environment } : undefined,
  })
  return response.data.data
}

/**
 * Run pre-migration checks before moving a terminal to another venue (Task 6)
 *
 * @param terminalId Terminal ID
 * @param toVenueId Target venue ID
 * @param migrateMerchant Optional — when true, the backend also evaluates
 *   carrying the origin's merchant to the destination venue (Task 3), which
 *   can introduce/lift hard blockers depending on eligibility.
 * @returns Preflight result with blockers and warnings
 */
export async function migratePreflight(terminalId: string, toVenueId: string, migrateMerchant?: boolean): Promise<PreflightResult> {
  const response = await api.post(`/api/v1/dashboard/superadmin/terminals/${terminalId}/migrate-preflight`, {
    toVenueId,
    migrateMerchant,
  })
  return response.data.data
}

/**
 * Execute the terminal venue migration (Task 6)
 *
 * @param terminalId Terminal ID
 * @param toVenueId Target venue ID
 * @param assignedMerchantIds Optional merchant account ids to assign on the
 *   destination venue. Omit (or pass empty) to let the backend use the
 *   destination venue's default merchant.
 * @param migrateMerchant Optional — when true, carries the origin's merchant
 *   over to the destination venue (Task 4). `'default'` merchant mode relies
 *   on this to auto-carry; `'specific'` mode's `assignedMerchantIds` wins
 *   regardless.
 * @returns Migration execution result with command tracking info
 */
export async function migrateExecute(
  terminalId: string,
  toVenueId: string,
  assignedMerchantIds?: string[],
  migrateMerchant?: boolean,
): Promise<MigrateExecuteResult> {
  const response = await api.post(`/api/v1/dashboard/superadmin/terminals/${terminalId}/migrate-execute`, {
    toVenueId,
    ...(assignedMerchantIds?.length ? { assignedMerchantIds } : {}),
    migrateMerchant,
  })
  return response.data.data
}

/**
 * Cancel an in-progress terminal migration (Task 6)
 *
 * Only succeeds while the device hasn't received the wipe yet (command still
 * PENDING/QUEUED). Once the TPV has pulled the FACTORY RESET, the backend
 * returns HTTP 400 with a Spanish message — surface it as a toast.
 *
 * @param terminalId Terminal ID
 * @returns Whether the cancel succeeded and the venue the TPV was restored to
 */
export async function migrateCancel(terminalId: string): Promise<{ cancelled: boolean; restoredVenueId: string }> {
  const response = await api.post(`/api/v1/dashboard/superadmin/terminals/${terminalId}/migrate-cancel`)
  return response.data.data
}

/**
 * Poll the status of an in-progress terminal migration (Task 6)
 *
 * @param terminalId Terminal ID
 * @param commandId Command ID returned by migrateExecute
 * @returns Current migration status
 */
export async function migrateStatus(terminalId: string, commandId: string): Promise<MigrateStatusResult> {
  const response = await api.get(`/api/v1/dashboard/superadmin/terminals/${terminalId}/migrate-status`, { params: { commandId } })
  return response.data.data
}

/**
 * Convenience export
 */
export const terminalAPI = {
  getAllTerminals,
  getTerminalById,
  releaseTerminalPaymentRequest,
  createTerminal,
  updateTerminal,
  generateActivationCode,
  deleteTerminal,
  sendRemoteActivation,
  isTerminalOnline,
  getAppUpdates,
  migratePreflight,
  migrateExecute,
  migrateStatus,
  migrateCancel,
}
