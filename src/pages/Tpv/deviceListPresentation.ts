import { DateTime } from 'luxon'

import { normalizeFormFactor, type DeviceFormFactorKey } from '@/lib/device-kind'
import { TERMINAL_ONLINE_THRESHOLD_MS } from '@/lib/terminal-status'
import { isProviderCompatibleWithBrand } from '@/lib/providerDeviceCompatibility'

/**
 * Cómo se PRESENTA cada dispositivo en la lista de Dispositivos (rediseño 8-oct-2026,
 * maqueta A1: una sola tabla al estilo Square con columna «Sistema»).
 *
 * Son funciones puras para que las reglas se prueben sin montar la página. Cada una lee
 * los campos crudos que el server ya manda en `GET /dashboard/venues/:id/tpvs` (la fila
 * completa de `Terminal`, sin `select`), así que no hace falta cambiar el server.
 */
export interface DeviceListInput {
  type?: string | null
  status?: string | null
  activatedAt?: string | null
  isLocked?: boolean | null
  lastHeartbeat?: string | null
  formFactor?: string | null
  osVersion?: string | null
  modelIdentifier?: string | null
  model?: string | null
  brand?: string | null
  version?: string | null
  serialNumber?: string | null
  deviceUid?: string | null
  systemInfo?: unknown
  /** Cómo dibuja el POS de Windows su computadora; sólo lo manda la ficha de UN aparato (hz:a5fa2439:D2). */
  deviceDiagnostics?: unknown
}

// ── Rol ────────────────────────────────────────────────────────────────────────

/** TPV_* = terminal de COBRO (PAX/NEXGO con SDK bancario). POS_* = la app POS en hardware genérico. */
export function isPaymentTerminal(device: Pick<DeviceListInput, 'type'>): boolean {
  return device.type === 'TPV_ANDROID' || device.type === 'TPV_IOS'
}

export type DeviceRole = 'paymentTerminal' | 'pointOfSale' | 'printer' | 'kitchenDisplay' | 'other'

export function getDeviceRole(device: Pick<DeviceListInput, 'type'>): DeviceRole {
  switch (device.type) {
    case 'TPV_ANDROID':
    case 'TPV_IOS':
      return 'paymentTerminal'
    case 'POS_ANDROID':
    case 'POS_IOS':
    case 'POS_DESKTOP':
      return 'pointOfSale'
    case 'PRINTER_RECEIPT':
    case 'PRINTER_KITCHEN':
      return 'printer'
    case 'KDS':
      return 'kitchenDisplay'
    default:
      return 'other'
  }
}

/**
 * La lista de cuentas de una terminal al vincular o quitar una. El SERVIDOR reemplaza la lista completa: si no se leyó
 * lo que ya tiene (`actuales` sin definir), no hay lista que mandar, porque le quitaría sus otras cuentas.
 */
export function cuentasAlVincular(actuales: string[] | undefined, cuenta: string): string[] | null {
  // Sin repetidas: el SERVIDOR cuenta las cuentas que encuentra contra las que llegan, y una repetida (de altas viejas que la
  // agregaron dos veces) le hacía rechazar cualquier vínculo nuevo.
  return actuales ? [...new Set([...actuales, cuenta])] : null
}
export function cuentasAlQuitar(actuales: string[] | undefined, cuenta: string): string[] | null {
  return actuales ? actuales.filter(id => id !== cuenta) : null
}

export interface CuentaParaVincular {
  provider?: { code?: string } | null
  angelpayUserAccount?: { venueId: string } | null
}
export interface TerminalParaVincular {
  brand?: string | null
  venueId?: string | null
}

/** La cuenta es de AngelPay y su usuario (correo y PIN) vive en otro negocio: la terminal no recibiría sus credenciales. */
export function llaveDeAngelPayEnOtroNegocio(cuenta: CuentaParaVincular, terminal: Pick<TerminalParaVincular, 'venueId'>): boolean {
  return !!cuenta.angelpayUserAccount && cuenta.angelpayUserAccount.venueId !== terminal.venueId
}

/**
 * Lo mismo que acepta el SERVIDOR al vincular (`assertMerchantsTerminalCompatible` + `assertAngelPayLoginsInVenue` en
 * avoqado-server/src/lib/providerDeviceCompatibility.ts): el procesador va con la marca de la terminal y, si es AngelPay, su
 * usuario vive en el negocio de la terminal. Sin esto la lista ofrecía las cuentas de toda la plataforma y el SERVIDOR las
 * rechazaba con un error genérico en pantalla (30-nov-2026, la N86 de una segunda sucursal con la cuenta de la primera).
 */
export function sePuedeVincular(cuenta: CuentaParaVincular, terminal: TerminalParaVincular): boolean {
  return isProviderCompatibleWithBrand(cuenta.provider?.code ?? '', terminal.brand) && !llaveDeAngelPayEnOtroNegocio(cuenta, terminal)
}

/**
 * El SERVIDOR revisa la lista COMPLETA al vincular (las que ya tiene + la nueva): una cuenta ya asignada que no pasa hace fallar
 * cualquier vínculo nuevo. Mientras haya una, no se ofrece vincular y se dice cuál quitar.
 */
export function asignadasQueBloquean<T extends CuentaParaVincular>(asignadas: T[], terminal: TerminalParaVincular): T[] {
  return asignadas.filter(cuenta => !sePuedeVincular(cuenta, terminal))
}

/**
 * Las cuentas del negocio con las que cobra una terminal SIN cuentas propias. Misma regla con la que el SERVIDOR la
 * configura (`terminal.tpv.controller.ts`): con al menos una propia usa sólo ésas (aquí: no hereda nada); sin propias,
 * las del negocio (principal, secundaria, terciaria), sólo las activas.
 */
export function cuentasQueHeredaDelNegocio<T extends { id: string; active?: boolean }>(
  idsPropios: readonly string[],
  delNegocio: ReadonlyArray<T | null | undefined>,
): T[] {
  if (idsPropios.length > 0) return []
  const heredadas = new Map<string, T>()
  for (const cuenta of delNegocio) {
    if (cuenta && cuenta.active !== false && !heredadas.has(cuenta.id)) heredadas.set(cuenta.id, cuenta)
  }
  return [...heredadas.values()]
}

// ── Sistema operativo ──────────────────────────────────────────────────────────

export type DeviceSystem = 'android' | 'ios' | 'windows' | 'unknown'

export interface DeviceSystemInfo {
  system: DeviceSystem
  /** Texto listo para pintar: «Android 14», «iOS 18.6», «iPadOS 18.5», «Windows 11», «Android». */
  label: string | null
  /** true ⇒ la celda antepone la etiqueta «TPV». */
  isPaymentTerminal: boolean
}

function readSystemInfo(device: DeviceListInput): Record<string, unknown> {
  return device.systemInfo && typeof device.systemInfo === 'object' ? (device.systemInfo as Record<string, unknown>) : {}
}

function rawOsVersion(device: DeviceListInput): string | null {
  if (device.osVersion?.trim()) return device.osVersion.trim()
  // Las TPV mandan su sistema dentro del heartbeat (`Terminal.systemInfo.osVersion`), no en la columna.
  const fromHeartbeat = readSystemInfo(device).osVersion
  return typeof fromHeartbeat === 'string' && fromHeartbeat.trim() ? fromHeartbeat.trim() : null
}

/**
 * La caja de Windows es la app de ANDROID corriendo en la PC: se registra como
 * `POS_ANDROID` con `osVersion: "Android 14"`. Lo que la delata es el modelo («Windows 11»)
 * y el sabor de la versión («2.20.1-escritorio»). Sin esto la columna diría «Android».
 */
export function looksLikeWindows(device: DeviceListInput): boolean {
  if (device.type === 'POS_DESKTOP') return true
  if (/windows/i.test(device.modelIdentifier ?? '') || /windows/i.test(device.model ?? '')) return true
  return /-escritorio$/i.test(device.version ?? '')
}

export function getDeviceSystem(device: DeviceListInput): DeviceSystemInfo {
  const paymentTerminal = isPaymentTerminal(device)
  const os = rawOsVersion(device)

  if (looksLikeWindows(device)) {
    const source = `${device.modelIdentifier ?? ''} ${device.model ?? ''}`
    const major = source.match(/windows\s*(\d+)/i)?.[1]
    return { system: 'windows', label: major ? `Windows ${major}` : 'Windows', isPaymentTerminal: paymentTerminal }
  }

  const iosByType = device.type === 'POS_IOS' || device.type === 'TPV_IOS'
  const iosMatch = os?.match(/^(iPadOS|iOS)\s*([\d.]+)?/i)
  if (iosByType || iosMatch) {
    const name = iosMatch?.[1] ? (iosMatch[1].toLowerCase() === 'ipados' ? 'iPadOS' : 'iOS') : 'iOS'
    const ver = iosMatch?.[2]
    return { system: 'ios', label: ver ? `${name} ${ver}` : name, isPaymentTerminal: paymentTerminal }
  }

  const androidByType = device.type === 'POS_ANDROID' || device.type === 'TPV_ANDROID'
  if (androidByType || /android/i.test(os ?? '')) {
    // «Android XAP OS V1.0» (sistema propio de NEXGO) no trae un número de Android: sólo «Android».
    const ver = os?.match(/android\s+(\d+(?:\.\d+)?)\b/i)?.[1]
    return { system: 'android', label: ver ? `Android ${ver}` : 'Android', isPaymentTerminal: paymentTerminal }
  }

  return { system: 'unknown', label: os, isPaymentTerminal: paymentTerminal }
}

// ── Clase de aparato (ícono) ──────────────────────────────────────────────────

/**
 * Las TPV dadas de alta por admin no traen `formFactor` (null ⇒ UNKNOWN ⇒ ícono «?»).
 * Su tipo ya dice qué son: una terminal de cobro de mano.
 */
export function getDeviceKind(device: DeviceListInput): DeviceFormFactorKey {
  if (looksLikeWindows(device)) return 'DESKTOP'
  const kind = normalizeFormFactor(device.formFactor)
  if (kind === 'UNKNOWN' && isPaymentTerminal(device)) return 'HANDHELD_POS'
  return kind
}

// ── Rendimiento (POS de Windows) ──────────────────────────────────────────────

export type DrawingModeStatus = 'PENDING_RESTART' | 'ACTIVE' | 'FAILED' | 'MANUAL' | 'NONE'
export type DevicePerformance = {
  level: 'FLUID' | 'LIGHT' | 'INSUFFICIENT' | 'UNMEASURED'
  api: string | null
  paintMs: number | null
  cpu: string | null
  ramGb: number | null
  receivedAt: string | null
  drawingMode: 'AUTO' | 'FAST' | null
  drawingModeStatus: DrawingModeStatus
}

const PERFORMANCE_LEVELS = ['FLUID', 'LIGHT', 'INSUFFICIENT'] as const
/** Cómo dibuja la app: cada uno tiene su texto en llano (`device.graphics.*`). Otro valor no se enseña. */
const GRAPHICS_APIS = ['DIRECT3D', 'OPENGL', 'SOFTWARE_FAST', 'SOFTWARE_COMPAT'] as const

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
const nonNegative = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

/**
 * Lo que la computadora del POS de Windows reportó de cómo dibuja (`Terminal.deviceDiagnostics`, hz:a5fa2439:D2).
 * `null` sólo si el aparato no es de Windows. El JSON llega como lo mandó la app: cada campo se valida solo, y uno con
 * tipo incorrecto sale `null` sin tumbar los demás.
 */
export function getDevicePerformance(device: DeviceListInput): DevicePerformance | null {
  if (!looksLikeWindows(device)) return null
  const raw = device.deviceDiagnostics
  const d = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const level = PERFORMANCE_LEVELS.find(l => l === d.performance)
  if (!level) {
    return {
      level: 'UNMEASURED',
      api: null,
      paintMs: null,
      cpu: null,
      ramGb: null,
      receivedAt: null,
      drawingMode: null,
      drawingModeStatus: 'NONE',
    }
  }
  const drawingMode = d.drawingMode === 'AUTO' || d.drawingMode === 'FAST' ? d.drawingMode : null
  const receivedAt = text(d.receivedAt)
  const drawingModeStatus: DrawingModeStatus =
    d.manual === true
      ? 'MANUAL'
      : d.failed === true
        ? 'FAILED'
        : (drawingMode === 'FAST') !== (d.forced === true)
          ? 'PENDING_RESTART'
          : drawingMode === 'FAST'
            ? 'ACTIVE'
            : 'NONE'
  return {
    level,
    api: GRAPHICS_APIS.find(api => api === d.api) ?? null,
    paintMs: nonNegative(d.paintMs),
    cpu: text(d.cpu),
    ramGb: nonNegative(d.ramGb),
    // Sólo ISO: la ficha la pinta con `DateTime.fromISO`, y lo que `Date.parse` acepta de más saldría «Invalid DateTime».
    receivedAt: receivedAt && DateTime.fromISO(receivedAt).isValid ? receivedAt : null,
    drawingMode,
    drawingModeStatus,
  }
}

// ── Batería ────────────────────────────────────────────────────────────────────

export interface DeviceBattery {
  level: number
  charging: boolean
  low: boolean
}

export const LOW_BATTERY_PERCENT = 20

/** Hoy sólo las TPV mandan batería (heartbeat → `systemInfo`). Los POS de Android/iOS todavía no. */
export function getDeviceBattery(device: DeviceListInput): DeviceBattery | null {
  const info = readSystemInfo(device)
  const level = info.batteryLevel
  if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 100) return null
  const rounded = Math.round(level)
  return { level: rounded, charging: info.batteryCharging === true, low: rounded <= LOW_BATTERY_PERCENT }
}

// ── Versión de la app ─────────────────────────────────────────────────────────

/** «2.12.2-nexgo-prod» ⇒ corta «2.12.2» (la completa va en el tooltip). */
export function getAppVersion(device: Pick<DeviceListInput, 'version'>): { short: string; full: string } | null {
  const full = device.version?.trim()
  if (!full) return null
  const short = full.replace(/^v/i, '').split('-')[0]
  return { short: short || full, full }
}

// ── Identificador ─────────────────────────────────────────────────────────────

export interface DeviceIdentifier {
  /** Lo que se pinta: completo si es corto (AVQD-N860W173400), recortado si es un uuid. */
  display: string
  /** Lo que se copia. */
  full: string
  kind: 'serial' | 'deviceUid'
}

const MAX_FULL_LENGTH = 18

function shorten(value: string): string {
  if (value.length <= MAX_FULL_LENGTH) return value
  return `${value.slice(0, 8)}…${value.slice(-4)}`
}

/** Serie si el aparato la da (PAX, NEXGO, Sunmi); si no, el `deviceUid` (iPhone nunca da serie). */
export function getDeviceIdentifier(device: DeviceListInput): DeviceIdentifier | null {
  const serial = device.serialNumber?.trim()
  if (serial) return { display: shorten(serial), full: serial, kind: 'serial' }
  const uid = device.deviceUid?.trim()
  if (uid) return { display: shorten(uid), full: uid, kind: 'deviceUid' }
  return null
}

// ── Estado ────────────────────────────────────────────────────────────────────

export type DeviceListStatusKey =
  'locked' | 'pendingActivation' | 'retired' | 'maintenance' | 'inactive' | 'online' | 'offline' | 'neverConnected'
export type DeviceStatusTone = 'success' | 'neutral' | 'warning' | 'danger' | 'info'

export interface LastSeen {
  unit: 'justNow' | 'minutes' | 'hours' | 'days'
  count: number
}

export interface DeviceListStatus {
  key: DeviceListStatusKey
  tone: DeviceStatusTone
  /** Sólo en `offline`: hace cuánto habló por última vez. */
  lastSeen: LastSeen | null
}

/** Sin conexión por más de esto ⇒ el pill se pinta en ámbar: alguien debería revisarlo. */
export const STALE_AFTER_DAYS = 7

export function getLastSeen(lastHeartbeat: string | null | undefined, now: number): LastSeen | null {
  if (!lastHeartbeat) return null
  const then = new Date(lastHeartbeat).getTime()
  if (!Number.isFinite(then)) return null
  const diffMs = Math.max(0, now - then)
  const minutes = Math.floor(diffMs / 60_000)
  if (minutes < 1) return { unit: 'justNow', count: 0 }
  if (minutes < 60) return { unit: 'minutes', count: minutes }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return { unit: 'hours', count: hours }
  return { unit: 'days', count: Math.floor(hours / 24) }
}

/**
 * «Inactiva»: a una terminal de cobro ya activada, una persona la puso así.
 *
 * 🔴 `INACTIVE` solo NO basta: así nace también una terminal sin activar, y un aparato del POS puede traerlo y vender
 * igual. En ésos dice más su conexión (`lastHeartbeat`), como siempre (hz:4c6cc82a:D7).
 */
export function isDeviceInactive(device: Pick<DeviceListInput, 'type' | 'status' | 'activatedAt'>): boolean {
  return device.status === 'INACTIVE' && !!device.activatedAt && isPaymentTerminal(device)
}

/** Por qué está apagada una acción que la terminal contesta al momento (bloquear, mantenimiento). */
export type LiveActionBlock = 'inactive' | 'pendingActivation' | 'offline'

/** El mismo texto en «Acciones», en el «⋯» de la lista y en «Comandos Remotos». */
export const LIVE_ACTION_BLOCK_TEXT = {
  inactive: 'list.menu.inactive',
  pendingActivation: 'list.status.pendingActivation',
  offline: 'list.menu.needsOnline',
} as const satisfies Record<LiveActionBlock, string>

/**
 * `null` = se puede. La ficha nunca ha mandado estas acciones a una terminal sin activar, aunque esté conectada: su razón es «Falta activar»,
 * porque «Necesita estar en línea» sería falso. No dice qué acepta el SERVIDOR: eso lo mira quien pregunta (`DeviceRowMenu`).
 */
export function getLiveActionBlock(
  device: Pick<DeviceListInput, 'type' | 'status' | 'activatedAt'>,
  connected: boolean,
): LiveActionBlock | null {
  if (isDeviceInactive(device)) return 'inactive'
  if (!connected) return 'offline'
  return device.status === 'INACTIVE' || device.status === 'PENDING_ACTIVATION' ? 'pendingActivation' : null
}

/** Un solo pill que responde «¿está funcionando?». */
export function getDeviceListStatus(device: DeviceListInput, now: number = Date.now()): DeviceListStatus {
  // Gana a bloqueada: desbloquearla no alcanza para volver a usarla.
  if (isDeviceInactive(device)) return { key: 'inactive', tone: 'neutral', lastSeen: null }
  // Retirada gana a bloqueada: ya no se puede desbloquear ni recibe comandos (hz:7d798c6d:D8).
  if (device.isLocked && device.status !== 'RETIRED') return { key: 'locked', tone: 'danger', lastSeen: null }

  switch (device.status) {
    case 'PENDING_ACTIVATION':
      return { key: 'pendingActivation', tone: 'warning', lastSeen: null }
    case 'RETIRED':
      return { key: 'retired', tone: 'neutral', lastSeen: null }
    case 'MAINTENANCE':
      return { key: 'maintenance', tone: 'info', lastSeen: null }
  }

  const lastSeen = getLastSeen(device.lastHeartbeat, now)
  if (!lastSeen) return { key: 'neverConnected', tone: 'neutral', lastSeen: null }

  const ageMs = now - new Date(device.lastHeartbeat as string).getTime()
  if (ageMs >= 0 && ageMs < TERMINAL_ONLINE_THRESHOLD_MS) return { key: 'online', tone: 'success', lastSeen: null }

  const stale = lastSeen.unit === 'days' && lastSeen.count >= STALE_AFTER_DAYS
  return { key: 'offline', tone: stale ? 'warning' : 'neutral', lastSeen }
}
