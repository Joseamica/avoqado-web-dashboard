/**
 * `Recipe.totalCost` que manda el SERVIDOR ya es el costo de UNA porción: el calculador de recetas del SERVIDOR
 * (recipe-cost-calculator.ts) suma el costo de todos los ingredientes y lo divide entre `portionYield` antes de guardarlo.
 * No se vuelve a dividir aquí (hz:ddfcd1d0:D11: en una receta que rinde 24, el panel enseñaba $0.16 por porción en vez
 * de $3.85). El costo de la tanda completa es ese costo por las porciones que rinde.
 *
 * Los Decimal del SERVIDOR llegan como texto, por eso se aceptan los dos.
 */
export interface RecipeCostBreakdown {
  /** Lo que cuesta una porción: es `Recipe.totalCost` tal cual. */
  costPerPortion: number
  /** Lo que cuesta la tanda completa (todas las porciones que rinde la receta). */
  batchCost: number
}

export function recipeCostBreakdown(recipe: {
  totalCost: number | string | null | undefined
  portionYield: number | string | null | undefined
}): RecipeCostBreakdown {
  const perPortion = Number(recipe.totalCost)
  const costPerPortion = Number.isFinite(perPortion) ? perPortion : 0
  const portions = Number(recipe.portionYield)
  const portionYield = Number.isFinite(portions) && portions > 0 ? portions : 1
  return { costPerPortion, batchCost: costPerPortion * portionYield }
}
