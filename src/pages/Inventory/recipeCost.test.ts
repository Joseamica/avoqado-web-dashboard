import { describe, expect, it } from 'vitest'

import { recipeCostBreakdown } from './recipeCost'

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
})
