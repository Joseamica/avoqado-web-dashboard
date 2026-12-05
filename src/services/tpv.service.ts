import api from '@/api'
import type { Terminal } from '@/types'
import type { AreaDeLaFicha } from '@/pages/Tpv/papelDelAparato'
import { SendCommandRequest, TpvCommand, TpvCommandPayload, TpvCommandPriority, TpvCommandType } from '@/types/tpv-commands'

export type CapabilityState = 'SUPPORTED' | 'UNSUPPORTED' | 'UNKNOWN'

export interface EffectiveDeviceCapabilities {
  requiresActivation: boolean
  canManagePaymentConfiguration: boolean
  canAcceptTerminalPaymentRequests: boolean
  customerDisplay: {
    presence: CapabilityState
    invertibility: CapabilityState
    canRequestInversion: boolean
    observedAt: string | null
    stale: boolean
  }
  supportedRemoteCommands: TpvCommandType[]
}

export type DisplayModeRequestStatus = 'PENDING' | 'APPLIED' | 'REJECTED' | 'SUPERSEDED' | 'CANCELLED' | 'EXPIRED'

export type DisplayModeResultCode =
  | 'DISPLAY_NOT_PRESENT'
  | 'DISPLAY_NOT_INVERTIBLE'
  | 'APPLY_FAILED'
  | 'LOCAL_OVERRIDE'
  | 'CANCEL_TOO_LATE'
  | 'ACK_AFTER_EXPIRY'
  | 'DEVICE_RETIRED'

export interface DisplayModeRequest {
  requestId: string
  desiredInverted: boolean
  status: DisplayModeRequestStatus
  requestedAt: string
  requestedBy: string
  expiresAt: string
  resolvedAt?: string
  resultCode?: DisplayModeResultCode
}

export type DisplayModeMutationDisposition = 'IDEMPOTENT' | 'TOO_LATE' | 'NOT_DUE' | 'NOT_PENDING'

export interface DisplayModeMutationData {
  mutated: boolean
  version: number
  request: DisplayModeRequest | null
  customerDisplayInverted: boolean
  previousCustomerDisplayInverted?: boolean
  disposition?: DisplayModeMutationDisposition
  resultCode?: DisplayModeResultCode
}

export interface DisplayModeMutationResponse {
  data: DisplayModeMutationData
}

// ============================================
// TPV List & Details
// ============================================

export interface TpvFilters {
  statuses?: string[]
  types?: string[]
  versions?: string[]
  /** Clase de aparato — espeja `DeviceFormFactor` del backend por nombre exacto. */
  formFactors?: string[]
  connections?: Array<'online' | 'offline'>
  activations?: Array<'activated' | 'notActivated'>
  /** Hardware dado de alta por un admin vs dispositivo que se registró solo al entrar. */
  origins?: Array<'provisioned' | 'selfRegistered'>
  search?: string
}

export interface TpvListDevice extends Terminal {
  activatedAt: string | null
  capabilities?: EffectiveDeviceCapabilities
  formFactor?: string | null
  model?: string | null
  brand?: string | null
  osVersion?: string | null
  version?: string | null
  selfRegistered?: boolean
  fulfillmentArea?: AreaDeLaFicha | null
  canIssueAreaTickets?: boolean
  canCheckoutAreaTickets?: boolean
  canDeliverAreaTickets?: boolean
  defaultWorkspace?: string
  areaRoleChosenAt?: string | null
  todayPaymentCount?: number
  todayPaymentTotal?: number
}

export interface TpvListResponse {
  data: TpvListDevice[]
  /** Compatibility with the legacy message-target response shape. */
  terminals?: TpvListDevice[]
  areaTickets?: { enabled: boolean; activeAreaCount: number }
  meta?: { total?: number; page?: number; pageSize?: number; totalPages?: number }
}

export const getTpvs = async (
  venueId: string,
  pagination: { pageIndex: number; pageSize: number },
  filters?: TpvFilters,
): Promise<TpvListResponse> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/tpvs`, {
    params: {
      page: pagination.pageIndex + 1,
      pageSize: pagination.pageSize,
      ...(filters?.statuses && filters.statuses.length > 0 && { statuses: filters.statuses.join(',') }),
      ...(filters?.types && filters.types.length > 0 && { types: filters.types.join(',') }),
      ...(filters?.versions && filters.versions.length > 0 && { versions: filters.versions.join(',') }),
      ...(filters?.formFactors && filters.formFactors.length > 0 && { formFactors: filters.formFactors.join(',') }),
      ...(filters?.connections && filters.connections.length > 0 && { connections: filters.connections.join(',') }),
      ...(filters?.activations && filters.activations.length > 0 && { activations: filters.activations.join(',') }),
      ...(filters?.origins && filters.origins.length > 0 && { origins: filters.origins.join(',') }),
      ...(filters?.search && { search: filters.search }),
    },
  })
  return response.data
}

export const getTpvById = async (venueId: string, tpvId: string) => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}`)
  return response.data
}

export const updateTpv = async (venueId: string, tpvId: string, data: { name?: string; status?: string }) => {
  const response = await api.put(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}`, data)
  return response.data
}

/**
 * Varias cajas (hz:de3ca3e4:D1): lo que contesta `PUT …/tpv/:tpvId/caja`. Ojo: aquí `caja` es la ELEGIDA; con `efectiva: false`
 * la app vieja sigue en la principal. En `CajaDeLaFicha` (el GET) es al revés: `caja` es la EFECTIVA y la elegida va en `fichaNombre`.
 */
export interface CajaDelAparatoGuardada {
  caja: { id: string | null; nombre: string; ninguna: boolean; efectiva: boolean }
  cambio: boolean
  efectivoHoyEnLaAnterior: { cents: number; cajaNombre: string } | null
}

/**
 * Varias cajas: `caja` de la ficha (`GET …/tpv/:tpvId`). `id`, `nombre` y `ninguna` son la caja que el aparato usa HOY; con
 * `efectiva: false` (app vieja) `fichaNombre` es la que pide la ficha. Sólo TPV y POS; si su lectura falla, no viene.
 */
export interface CajaDeLaFicha {
  id: string | null
  nombre: string
  ninguna: boolean
  efectiva: boolean
  fichaNombre?: string
}

/** Elegir la caja de un aparato (parte 1: sólo la principal o «Ninguna»). Pide `cash-registers:manage`. */
export const setCajaDelAparato = async (venueId: string, tpvId: string, destino: 'PRINCIPAL' | 'NINGUNA') => {
  const response = await api.put<CajaDelAparatoGuardada>(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}/caja`, {
    id: null,
    ninguna: destino === 'NINGUNA',
  })
  return response.data
}

/**
 * Delete a terminal (only non-activated terminals can be deleted)
 * Activated terminals should be RETIRED instead
 */
/** Renombrar: el body es EXACTAMENTE `{ name }` (el SERVIDOR acepta el PUT parcial). */
export const renameTpv = async (venueId: string, tpvId: string, name: string) => {
  const response = await api.put(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}`, { name })
  return response.data
}

export const deleteTpv = async (venueId: string, tpvId: string) => {
  const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/tpv/${tpvId}`)
  return response.data
}

// ============================================
// TPV Activation
// ============================================

/**
 * Generate activation code for a terminal
 * @param venueId Venue ID
 * @param terminalId Terminal ID
 * @returns Activation code data with expiration
 */
export const generateActivationCode = async (venueId: string, terminalId: string) => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/tpv/${terminalId}/activation-code`)
  return response.data
}

// ============================================
// Display Mode Requests
// ============================================

export const createDisplayModeRequest = async (
  venueId: string,
  terminalId: string,
  desiredInverted: boolean,
): Promise<DisplayModeMutationResponse> => {
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/terminals/${terminalId}/display-mode-request`, {
    desiredInverted,
  })
  return response.data
}

export const cancelDisplayModeRequest = async (
  venueId: string,
  terminalId: string,
  requestId: string,
): Promise<DisplayModeMutationResponse> => {
  const response = await api.delete(`/api/v1/dashboard/venues/${venueId}/terminals/${terminalId}/display-mode-request/${requestId}`)
  return response.data
}

// ============================================
// Remote Commands
// ============================================

/**
 * Send a command to a TPV terminal
 * @param terminalId Terminal ID (CUID)
 * @param command Command type
 * @param payload Optional command payload
 * @param priority Optional priority (defaults to NORMAL)
 * @returns Command response with status
 */
export const sendTpvCommand = async (
  terminalId: string,
  command: TpvCommandType | string,
  payload?: TpvCommandPayload,
  priority?: TpvCommandPriority,
) => {
  const response = await api.post(`/api/v1/dashboard/tpv/${terminalId}/command`, {
    command,
    payload,
    priority,
  })
  return response.data
}

/**
 * Send a command with full request options
 * @param terminalId Terminal ID
 * @param request Full command request
 * @returns Command response
 */
export const sendTpvCommandFull = async (terminalId: string, request: SendCommandRequest) => {
  const response = await api.post(`/api/v1/dashboard/tpv/${terminalId}/command`, request)
  return response.data
}

/**
 * Get command history for a terminal
 * @param venueId Venue ID
 * @param terminalId Terminal ID
 * @param options Query options
 * @returns Paginated command history
 */
export const getCommandHistory = async (
  venueId: string,
  terminalId: string,
  options?: {
    page?: number
    pageSize?: number
    status?: string
    commandType?: TpvCommandType
  },
): Promise<{ commands: TpvCommand[]; total: number; page: number; pageSize: number }> => {
  const response = await api.get(`/api/v1/dashboard/venues/${venueId}/tpv-commands`, {
    params: {
      terminalId,
      page: options?.page || 1,
      pageSize: options?.pageSize || 10,
      status: options?.status,
      commandType: options?.commandType,
    },
  })
  // Map server response to expected format
  return {
    commands: response.data.data || [],
    total: response.data.meta?.total || 0,
    page: response.data.meta?.page || 1,
    pageSize: response.data.meta?.pageSize || 10,
  }
}

// ============================================
// Convenience Functions for Common Commands
// ============================================

/**
 * Lock a terminal with optional message
 */
export const lockTerminal = async (terminalId: string, reason?: string, message?: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.LOCK, { reason, message }, TpvCommandPriority.HIGH)
}

/**
 * Unlock a terminal
 */
export const unlockTerminal = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.UNLOCK, undefined, TpvCommandPriority.HIGH)
}

/**
 * Enter maintenance mode
 */
export const enterMaintenanceMode = async (terminalId: string, reason?: string, duration?: number) => {
  return sendTpvCommand(terminalId, TpvCommandType.MAINTENANCE_MODE, { reason, duration })
}

/**
 * Exit maintenance mode
 */
export const exitMaintenanceMode = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.EXIT_MAINTENANCE)
}

/**
 * Restart terminal app
 */
export const restartTerminal = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.RESTART, undefined, TpvCommandPriority.HIGH)
}

/**
 * Refresh menu on terminal
 */
export const refreshMenu = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.REFRESH_MENU)
}

/**
 * Sync data on terminal
 */
export const syncData = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.SYNC_DATA)
}

/**
 * Clear cache on terminal
 */
export const clearCache = async (terminalId: string, targets?: ('menu' | 'orders' | 'config' | 'all')[]) => {
  return sendTpvCommand(terminalId, TpvCommandType.CLEAR_CACHE, { targets })
}

/**
 * Export logs from terminal
 */
export const exportLogs = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.EXPORT_LOGS, undefined, TpvCommandPriority.LOW)
}

/**
 * Factory reset terminal (clear all storage and cache)
 */
export const factoryReset = async (terminalId: string) => {
  return sendTpvCommand(terminalId, TpvCommandType.FACTORY_RESET, undefined, TpvCommandPriority.CRITICAL)
}
