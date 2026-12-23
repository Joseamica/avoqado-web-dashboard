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
 * Desde qué versión la app se bloquea: la 2.25.67 de ANDROID (la 2.25.65 y la 2.25.66 salieron a producción sin el bloqueo), y WINDOWS
 * lleva el mismo número con «-escritorio»
 * (su `VERSION_NAME` es el de ANDROID + «-escritorio»). Se compara por NOMBRE (`Terminal.version`), por partes.
 * `null` = ninguna versión publicada lo trae, y todo aparato con versión ve «necesita actualizar».
 */
export const SCREEN_LOCK_MIN_VERSION: { android: string | null; windows: string | null } = {
  android: '2.25.67',
  windows: '2.25.67',
}

/** Un aparato que no reporta versión no ve el aviso: no se sabe si la trae. */
export function bloqueoNecesitaActualizar(device: DeviceListInput, minimos = SCREEN_LOCK_MIN_VERSION): boolean {
  if (!device.version?.trim()) return false
  return versionAnteriorA(device.version, looksLikeWindows(device) ? minimos.windows : minimos.android)
}
