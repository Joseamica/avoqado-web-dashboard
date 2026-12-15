/**
 * El costo del insumo (`costPerUnit`) está en SU unidad (p. ej. $30 por kg). Si la receta lo pide en otra (250 g), la
 * cantidad se pasa a la unidad del insumo antes de multiplicar, igual que el SERVIDOR (`convertUnit` en
 * avoqado-server/src/utils/unitConversion.ts, usado por recipe-cost-calculator.ts). Sin esto, 250 g a $30/kg salían
 * $7,500 en vez de $7.50 (hz:ddfcd1d0:D15).
 *
 * Factores copiados de UNIT_METADATA del SERVIDOR: cuánto vale 1 unidad en la unidad base de su tipo.
 */
const PESO: Record<string, number> = { MILLIGRAM: 0.001, GRAM: 1, KILOGRAM: 1000, TON: 1_000_000, OUNCE: 28.3495, POUND: 453.592 }
const VOLUMEN: Record<string, number> = {
  MILLILITER: 1,
  LITER: 1000,
  TEASPOON: 4.92892,
  TABLESPOON: 14.7868,
  FLUID_OUNCE: 29.5735,
  CUP: 236.588,
  PINT: 473.176,
  QUART: 946.353,
  GALLON: 3785.41,
}
const CONTEO: Record<string, number> = { UNIT: 1, PIECE: 1, DOZEN: 12, CASE: 24, BOX: 1, BAG: 1, BOTTLE: 1, CAN: 1, JAR: 1 }
const LONGITUD: Record<string, number> = { MILLIMETER: 0.001, CENTIMETER: 0.01, METER: 1, INCH: 0.0254, FOOT: 0.3048 }
const TIEMPO: Record<string, number> = { MINUTE: 1, HOUR: 60, DAY: 1440 }
const TIPOS = [PESO, VOLUMEN, CONTEO, LONGITUD, TIEMPO]

/** `cantidad` en `deUnidad`, expresada en `aUnidad`; `null` si son de tipos distintos o desconocidas (el SERVIDOR
 * rechaza esa receta con INCOMPATIBLE_LINE_UNIT). */
export function convertirUnidad(cantidad: number, deUnidad: string | undefined, aUnidad: string | undefined): number | null {
  if (deUnidad === aUnidad) return cantidad
  if (!deUnidad || !aUnidad) return null
  const tipo = TIPOS.find(t => deUnidad in t && aUnidad in t)
  return tipo ? (cantidad * tipo[deUnidad]) / tipo[aUnidad] : null
}

/** Para pintar: si no se puede convertir, la cantidad tal cual. */
export function enUnidadDelInsumo(cantidad: number, deUnidad: string | undefined, aUnidad: string | undefined): number {
  return convertirUnidad(cantidad, deUnidad, aUnidad) ?? cantidad
}

/** Lo que cuesta un renglón de la receta (la cantidad de la tanda completa) con el costo del insumo en su unidad. */
export function costoDelRenglon(
  renglon: { quantity: number | string; unit?: string },
  insumo: { costPerUnit: number | string | null | undefined; unit?: string } | undefined | null,
): number {
  if (!insumo) return 0
  return Number(insumo.costPerUnit ?? 0) * enUnidadDelInsumo(Number(renglon.quantity), renglon.unit, insumo.unit)
}
