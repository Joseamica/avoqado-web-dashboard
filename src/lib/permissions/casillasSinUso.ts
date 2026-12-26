/**
 * Nombres que ninguna ruta ni app revisa: su casilla salió del editor (scripts/regenerar-catalogo-permisos.mjs), pero siguen guardados
 * en muchos puestos y conjuntos (el SERVIDOR nunca olvida un nombre). No dan acceso a nada, así que no cuentan como acceso.
 * Lo que sólo no tiene casilla y sí abre algo NO va aquí.
 */
const CASILLAS_SIN_USO: ReadonlySet<string> = new Set([
  // Los recursos en que NINGÚN nombre abre algo: su comodín tampoco (auditoría r2 #2).
  'products:*',
  'tpv-customers:*',
  'tpv-devices:*',
  // hz:828283a6:D8
  'features:update',
  'loyalty:create',
  'loyalty:delete',
  'products:read',
  'products:delete',
  'settlements:simulate',
  'teams:create',
  'tpv-devices:manage',
  'tpv-floor-elements:read',
  'tpv-orders:void',
  'tpv-products:read',
  'tpv-reports:export',
  'tpv-tables:assign',
  // hz:125405d5:D1: desde ahí la IA conectada pide `menu:create` y `menu:update`, como el panel
  'products:create',
  'products:update',
  // hz:828283a6:D3 y hz:1e91f553:D1
  'tpv-payments:send-receipt',
  'tpv-customers:read',
  'tpv-customers:create',
  'billing:tokens:read',
  'billing:tokens:purchase',
])

/** Lo que de verdad da acceso: sin los nombres que ya no tienen casilla porque nada los revisa. */
export const sinCasillasSinUso = (permisos: readonly string[]) => permisos.filter(p => !CASILLAS_SIN_USO.has(p))
