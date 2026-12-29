import type { CapabilityState, EffectiveDeviceCapabilities } from '@/services/tpv.service'
import { TpvCommandType, UI_AVAILABLE_COMMANDS } from '@/types/tpv-commands'

export type DeviceCapabilitiesInput = EffectiveDeviceCapabilities | null | undefined
export type ActivationLifecycleState = 'capabilities-unavailable' | 'not-required' | 'pending' | 'activated'

export interface DeviceActionPolicy {
  activationState: ActivationLifecycleState
  activationPending: boolean
  canDeactivate: boolean
  canConfigurePayments: boolean
  canRequestDisplayInversion: boolean
  supportedRemoteCommands: TpvCommandType[]
  showRemoteCommands: boolean
  showTpvMessages: boolean
  showTpvSettings: boolean
}

/** Lo que hay que saber de un aparato para ofrecerle un comando: qué soporta y en qué estado está. */
export type CommandTarget = { capabilities?: DeviceCapabilitiesInput; status?: string | null } | null | undefined

export type CapabilityStateTranslationKey =
  'capabilities.states.supported' | 'capabilities.states.unsupported' | 'capabilities.states.unknown'

const CAPABILITY_STATE_TRANSLATION_KEYS: Record<CapabilityState, CapabilityStateTranslationKey> = {
  SUPPORTED: 'capabilities.states.supported',
  UNSUPPORTED: 'capabilities.states.unsupported',
  UNKNOWN: 'capabilities.states.unknown',
}

export function canActivate(capabilities: DeviceCapabilitiesInput): boolean {
  return capabilities?.requiresActivation === true
}

export function canConfigurePayments(capabilities: DeviceCapabilitiesInput): boolean {
  return capabilities?.canManagePaymentConfiguration === true
}

export function canAcceptTerminalPaymentRequests(capabilities: DeviceCapabilitiesInput): boolean {
  return capabilities?.canAcceptTerminalPaymentRequests === true
}

/**
 * A retired terminal (stolen devices) obeys no remote command: the server rejects its heartbeat and it wipes itself
 * (hz:7d798c6d:D8). Server-side actions (revoke sessions, edit, delete…) are not commands and don't ask here.
 */
export function acceptsRemoteCommands(device: { status?: string | null } | null | undefined): boolean {
  return device?.status !== 'RETIRED'
}

export function canSendCommand(device: CommandTarget, command: TpvCommandType): boolean {
  return acceptsRemoteCommands(device) && device?.capabilities?.supportedRemoteCommands.includes(command) === true
}

export function canRequestDisplayInversion(capabilities: DeviceCapabilitiesInput): boolean {
  return capabilities?.customerDisplay.canRequestInversion === true
}

export function isActivationPending(capabilities: DeviceCapabilitiesInput, activatedAt?: string | null): boolean {
  return canActivate(capabilities) && !activatedAt
}

/** Offer a code or a remote activation. A retired terminal rejects both (stolen devices), so neither is offered (hz:7d798c6d:D2). */
export function canOfferActivation(
  device: { capabilities?: DeviceCapabilitiesInput; activatedAt?: string | null; status?: string | null } | null | undefined,
): boolean {
  return isActivationPending(device?.capabilities, device?.activatedAt) && device?.status !== 'RETIRED'
}

/**
 * Why the server would reject activating it remotely: no serial number, or a move to another venue it hasn't carried out yet (it is still in
 * the origin venue). Once in the destination venue it can be activated, even if its wipe is pending (hz:4c6cc82a:D13).
 */
export function remoteActivationBlock(
  serialNumber: string | null | undefined,
  venueId: string | null | undefined,
  migration: { inProgress: boolean; fromVenueId: string } | null | undefined,
): 'NoSerial' | 'Moving' | null {
  if (!serialNumber) return 'NoSerial'
  return migration?.inProgress && migration.fromVenueId === venueId ? 'Moving' : null
}

export function canDeactivate(capabilities: DeviceCapabilitiesInput, activatedAt?: string | null): boolean {
  return canActivate(capabilities) && Boolean(activatedAt)
}

const POS_DEVICE_TYPES = new Set(['POS_ANDROID', 'POS_IOS', 'POS_DESKTOP'])

/** Technical lifecycle gate only; actor permission remains the caller's responsibility. */
export function canHardDeleteDevice(
  capabilities: DeviceCapabilitiesInput,
  selfRegistered: boolean | null | undefined,
  type: string | null | undefined,
): boolean {
  return capabilities?.requiresActivation === true && selfRegistered !== true && !POS_DEVICE_TYPES.has(type ?? '')
}

export function getActivationLifecycleState(
  capabilities: DeviceCapabilitiesInput,
  activatedAt?: string | null,
): ActivationLifecycleState {
  if (!capabilities) return 'capabilities-unavailable'
  if (!capabilities.requiresActivation) return 'not-required'
  return activatedAt ? 'activated' : 'pending'
}

/** Commands that are reported by the device, intentionally exposed in venue/org UI, and that it would still obey. */
export function getSupportedRemoteCommands(device: CommandTarget): TpvCommandType[] {
  if (!acceptsRemoteCommands(device)) return []
  return device?.capabilities?.supportedRemoteCommands.filter(command => UI_AVAILABLE_COMMANDS.includes(command)) ?? []
}

/** Safe intersection for mixed bulk selections. One unknown legacy projection closes the action set. */
export function getCommonSupportedRemoteCommands(devices: CommandTarget[]): TpvCommandType[] {
  if (devices.length === 0 || devices.some(item => !item?.capabilities)) return []
  const [first, ...rest] = devices
  return getSupportedRemoteCommands(first).filter(command => rest.every(item => canSendCommand(item, command)))
}

export function getDeviceActionPolicy(
  device: (NonNullable<CommandTarget> & { activatedAt?: string | null; type?: string | null }) | null | undefined,
): DeviceActionPolicy {
  const { capabilities, activatedAt } = device ?? {}
  const supportedRemoteCommands = getSupportedRemoteCommands(device)
  const isAvoqadoTpv = device?.type === 'TPV_ANDROID'

  return {
    activationState: getActivationLifecycleState(capabilities, activatedAt),
    activationPending: isActivationPending(capabilities, activatedAt),
    canDeactivate: canDeactivate(capabilities, activatedAt),
    canConfigurePayments: canConfigurePayments(capabilities),
    canRequestDisplayInversion: canRequestDisplayInversion(capabilities),
    supportedRemoteCommands,
    // La pestaña no depende del estado: en una retirada sigue ahí para consultar el historial.
    showRemoteCommands: getSupportedRemoteCommands({ capabilities }).length > 0,
    showTpvMessages: isAvoqadoTpv,
    showTpvSettings: isAvoqadoTpv,
  }
}

export function getCapabilityStateTranslationKey(state: CapabilityState): CapabilityStateTranslationKey {
  return CAPABILITY_STATE_TRANSLATION_KEYS[state]
}
