import { describe, expect, it } from 'vitest'

import { recipeCostBreakdown, recipeLineBatchCost } from './recipeCost'

describe('recipeCostBreakdown (hz:ddfcd1d0:D11)', () => {
  it('totalCost ya es por porción: no se divide, y la tanda es por las porciones', () => {
    expect(recipeCostBreakdown({ totalCost: 3.85, portionYield: 24 })).toEqual({ costPerPortion: 3.85, batchCost: 92.4 })
  })

  it('acepta el Decimal como texto, como llega del SERVIDOR', () => {
    expect(recipeCostBreakdown({ totalCost: '3.8500', portionYield: 24 })).toEqual({ costPerPortion: 3.85, batchCost: 92.4 })
  })

  it('una receta de una porción: tanda y porción cuestan lo mismo', () => {
    expect(recipeCostBreakdown({ totalCost: '12.5', portionYield: 1 })).toEqual({ costPerPortion: 12.5, batchCost: 12.5 })
  })

  it('sin costo o con porciones inválidas no inventa números', () => {
    expect(recipeCostBreakdown({ totalCost: null, portionYield: 4 })).toEqual({ costPerPortion: 0, batchCost: 0 })
    expect(recipeCostBreakdown({ totalCost: 5, portionYield: 0 })).toEqual({ costPerPortion: 5, batchCost: 5 })
  })

  it('la tanda sale de los ingredientes sin redondear: $100 entre 300 es $100, no 0.3333 × 300', () => {
    const linea = { quantity: '100.000', unit: 'PIECE', costPerServing: '0.3333', rawMaterial: { unit: 'PIECE', costPerUnit: '1.0000' } }
    expect(recipeCostBreakdown({ totalCost: '0.3333', portionYield: 300, lines: [linea] })).toEqual({
      costPerPortion: 0.3333,
      batchCost: 100,
    })
  })

  it('un ingrediente en otra unidad usa el costo por porción que ya convirtió el SERVIDOR', () => {
    // 250 g de un insumo que se compra por kg a $80: el SERVIDOR guardó $20 por porción (rinde 1).
    const linea = { quantity: '250', unit: 'GRAM', costPerServing: '20.0000', rawMaterial: { unit: 'KILOGRAM', costPerUnit: '80' } }
    expect(recipeLineBatchCost(linea, 1)).toBe(20)
  })

  it('si un ingrediente no se puede costear aquí, la tanda sale del total del SERVIDOR', () => {
    const linea = { quantity: '250', unit: 'GRAM', costPerServing: null, rawMaterial: { unit: 'KILOGRAM', costPerUnit: '80' } }
    expect(recipeCostBreakdown({ totalCost: '5', portionYield: 4, lines: [linea] })).toEqual({ costPerPortion: 5, batchCost: 20 })
  })
})
