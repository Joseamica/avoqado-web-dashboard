import { versionAnteriorA } from './customer-display/model'
import { looksLikeWindows, type DeviceListInput } from './deviceListPresentation'

/**
 * «Bloqueo de pantalla con PIN» (hz:5e806e4b, `docs/audit/2026-11-30-kiosco-lo-que-falto/bloqueo-final.md`).
 * Sólo el POS de ANDROID y el de WINDOWS lo traen; iOS va después.
 */
export function muestraBloqueoDePantalla(type: string | null | undefined): boolean {
  return type === 'POS_ANDROID' || type === 'POS_DESKTOP'
}

/** Desde dónde se cambió (`source` de la bitácora del SERVIDOR); otro valor no se nombra. */
export const SCREEN_LOCK_SOURCES = ['DASHBOARD', 'POS', 'MCP'] as const

/** `screenLock.lastChange` de la ficha del aparato: el último cambio de la bitácora. */
export type ScreenLockLastChange = { at: string; by: string | null; source: string | null }

/** Los únicos minutos que acepta el SERVIDOR (`Terminal.screenLockMinutes`). */
export const SCREEN_LOCK_MINUTES = [1, 2, 5, 10] as const

/**
 * Desde qué versión la app se bloquea. Se compara por NOMBRE (`Terminal.version`): WINDOWS manda «X.Y.Z-escritorio».
 * `null` = ninguna versión publicada lo trae todavía, y todo aparato ve «necesita actualizar».
 * TODO(hz:5e806e4b): al publicar, poner aquí el nombre que lo trae — ANDROID: tag `vX.Y.Z` de avoqado-android;
 * WINDOWS: tag `tienda-windows/vX.Y.Z` (sin el «-escritorio»).
 */
export const SCREEN_LOCK_MIN_VERSION: { android: string | null; windows: string | null } = {
  android: null,
  windows: null,
}

export function bloqueoNecesitaActualizar(device: DeviceListInput, minimos = SCREEN_LOCK_MIN_VERSION): boolean {
  return versionAnteriorA(device.version, looksLikeWindows(device) ? minimos.windows : minimos.android)
}
