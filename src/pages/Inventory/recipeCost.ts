/**
 * `Recipe.totalCost` que manda el SERVIDOR ya es el costo de UNA porción: el calculador de recetas del SERVIDOR
 * (recipe-cost-calculator.ts) suma el costo de todos los ingredientes y lo divide entre `portionYield` antes de guardarlo.
 * No se vuelve a dividir aquí (hz:ddfcd1d0:D11: en una receta que rinde 24, el panel enseñaba $0.16 por porción en vez
 * de $3.85).
 *
 * Una sola fuente: todo sale de lo que GUARDÓ el SERVIDOR (`totalCost`, `costPerServing`), nunca del precio vivo del
 * insumo. Si el precio del insumo cambió y la receta aún no se recalcula, todas las pantallas enseñan el mismo número
 * (Codex r2: el editor con el precio vivo y la lista con el guardado daban dos tandas distintas).
 * Redondeo conocido: el SERVIDOR guarda la porción con 4 decimales, así que la tanda (= porción × porciones) puede
 * quedar 1 centavo abajo en rindes muy grandes ($100 entre 300 ⇒ $99.99). Se acepta: la porción, que es el número
 * que se usa para precio y food cost, es exacta y la misma en todas las pantallas.
 *
 * Los Decimal del SERVIDOR llegan como texto, por eso se aceptan los dos.
 */
type Decimalish = number | string | null | undefined

export interface RecipeCostLine {
  quantity: Decimalish
  unit: string
  costPerServing?: Decimalish
  rawMaterial?: { unit?: string; costPerUnit?: Decimalish } | null
}

export interface RecipeCostBreakdown {
  /** Lo que cuesta una porción: es `Recipe.totalCost` tal cual. */
  costPerPortion: number
  /** Lo que cuesta la tanda completa (todas las porciones que rinde la receta). */
  batchCost: number
}

function finite(value: Decimalish): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function savedPortions(portionYield: Decimalish): number {
  const n = finite(portionYield)
  return n !== null && n > 0 ? n : 1
}

/**
 * Lo que cuesta un ingrediente en la tanda completa, o `null` si con lo que llegó no se puede saber.
 * - Misma unidad que el insumo: cantidad × costo por unidad, exacto, como lo calcula el SERVIDOR.
 * - Otra unidad: el panel no tiene la tabla completa de conversiones del SERVIDOR, así que usa el costo por porción
 *   que el SERVIDOR ya convirtió (`costPerServing`, 4 decimales) por las porciones guardadas.
 */
export function recipeLineBatchCost(line: RecipeCostLine, portionYield: Decimalish): number | null {
  // Lo guardado por el SERVIDOR (ya convertido de unidad) manda.
  const costPerServing = finite(line.costPerServing)
  if (costPerServing !== null && costPerServing > 0) return costPerServing * savedPortions(portionYield)
  // `costPerServing` llega null (o 0) si a la receta nunca se le recalculó el costo: sólo entonces, y sólo con la misma
  // unidad del insumo, se estima con el precio del insumo.
  const quantity = finite(line.quantity)
  const costPerUnit = finite(line.rawMaterial?.costPerUnit)
  if (line.rawMaterial?.unit === line.unit && quantity !== null && costPerUnit !== null) return quantity * costPerUnit
  return null
}

export function recipeCostBreakdown(recipe: { totalCost: Decimalish; portionYield: Decimalish }): RecipeCostBreakdown {
  const costPerPortion = finite(recipe.totalCost) ?? 0
  return { costPerPortion, batchCost: costPerPortion * savedPortions(recipe.portionYield) }
}

/**
 * % de costo de alimentos para ORDENAR: sin precio de venta (0 o inválido) o sin costo válido no hay porcentaje, y esas
 * filas van al final en vez de devolver NaN/Infinity (NaN rompe el orden de la tabla: Codex r2 de D11).
 */
export function foodCostPctParaOrdenar(totalCost: Decimalish, price: Decimalish): number {
  const cost = finite(totalCost)
  const p = finite(price)
  if (cost === null || p === null || p <= 0) return Number.MAX_VALUE
  return (cost / p) * 100
}
