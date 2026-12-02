/**
 * `Recipe.totalCost` que manda el SERVIDOR ya es el costo de UNA porción: el calculador de recetas del SERVIDOR
 * (recipe-cost-calculator.ts) suma el costo de todos los ingredientes y lo divide entre `portionYield` antes de guardarlo.
 * No se vuelve a dividir aquí (hz:ddfcd1d0:D11: en una receta que rinde 24, el panel enseñaba $0.16 por porción en vez
 * de $3.85).
 *
 * Redondeo: el SERVIDOR guarda la porción con 4 decimales, así que porción × porciones no regresa la tanda exacta
 * ($100 entre 300 se guarda 0.3333, que por 300 da $99.99). Por eso la porción que se enseña es `totalCost` tal cual
 * (el mismo centavo en todas las pantallas) y la tanda sale de los ingredientes, sin redondear.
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
  const quantity = finite(line.quantity)
  const costPerUnit = finite(line.rawMaterial?.costPerUnit)
  if (line.rawMaterial?.unit === line.unit && quantity !== null && costPerUnit !== null) return quantity * costPerUnit
  // `costPerServing` llega null (o 0) si a la receta nunca se le recalculó el costo: entonces no sirve.
  const costPerServing = finite(line.costPerServing)
  if (costPerServing !== null && costPerServing > 0) return costPerServing * savedPortions(portionYield)
  return null
}

export function recipeCostBreakdown(recipe: {
  totalCost: Decimalish
  portionYield: Decimalish
  lines?: readonly RecipeCostLine[] | null
}): RecipeCostBreakdown {
  const costPerPortion = finite(recipe.totalCost) ?? 0
  const portions = savedPortions(recipe.portionYield)
  // Sin ingredientes, o con uno que no se puede costear aquí, la tanda sale del total del SERVIDOR.
  const fallback = costPerPortion * portions
  const lines = recipe.lines ?? []
  if (lines.length === 0) return { costPerPortion, batchCost: fallback }
  let batchCost = 0
  for (const line of lines) {
    const lineCost = recipeLineBatchCost(line, portions)
    if (lineCost === null) return { costPerPortion, batchCost: fallback }
    batchCost += lineCost
  }
  return { costPerPortion, batchCost }
}
