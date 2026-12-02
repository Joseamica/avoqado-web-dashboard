import { describe, expect, it } from 'vitest'

import { foodCostPctParaOrdenar, recipeCostBreakdown, recipeLineBatchCost } from './recipeCost'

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

  it('la tanda es la porción guardada × las porciones: el mismo número en todas las pantallas (redondeo de 1 centavo aceptado)', () => {
    // $100 entre 300: el SERVIDOR guarda 0.3333 por porción; la tanda que se enseña es 99.99 en editor, detalle y lista.
    expect(recipeCostBreakdown({ totalCost: '0.3333', portionYield: 300 }).batchCost).toBeCloseTo(99.99, 6)
  })

  it('el renglón usa lo que guardó el SERVIDOR aunque el precio del insumo ya haya cambiado (Codex r2)', () => {
    const linea = { quantity: '10', unit: 'PIECE', costPerServing: '10.0000', rawMaterial: { unit: 'PIECE', costPerUnit: '12.0000' } }
    expect(recipeLineBatchCost(linea, 10)).toBe(100)
  })

  it('un ingrediente en otra unidad usa el costo por porción que ya convirtió el SERVIDOR', () => {
    // 250 g de un insumo que se compra por kg a $80: el SERVIDOR guardó $20 por porción (rinde 1).
    const linea = { quantity: '250', unit: 'GRAM', costPerServing: '20.0000', rawMaterial: { unit: 'KILOGRAM', costPerUnit: '80' } }
    expect(recipeLineBatchCost(linea, 1)).toBe(20)
  })

  it('sin costo por porción guardado y con la misma unidad, el renglón se estima con el precio del insumo', () => {
    const linea = { quantity: '4', unit: 'PIECE', costPerServing: null, rawMaterial: { unit: 'PIECE', costPerUnit: '2.5' } }
    expect(recipeLineBatchCost(linea, 1)).toBe(10)
  })

  it('sin costo por porción guardado y en otra unidad, convierte a la unidad del insumo: 250 g a $30/kg = $7.50 (D15)', () => {
    const linea = { quantity: '250', unit: 'GRAM', costPerServing: null, rawMaterial: { unit: 'KILOGRAM', costPerUnit: '30' } }
    expect(recipeLineBatchCost(linea, 1)).toBeCloseTo(7.5)
  })

  it('unidades que no se convierten (peso contra pieza) no inventan un costo', () => {
    const linea = { quantity: '250', unit: 'GRAM', costPerServing: null, rawMaterial: { unit: 'PIECE', costPerUnit: '30' } }
    expect(recipeLineBatchCost(linea, 1)).toBeNull()
  })

  it('% para ordenar: sin precio de venta va al final, nunca NaN ni Infinity', () => {
    expect(foodCostPctParaOrdenar('10', '20')).toBe(50)
    expect(foodCostPctParaOrdenar('0', '0')).toBe(Number.MAX_VALUE)
    expect(foodCostPctParaOrdenar('5', 0)).toBe(Number.MAX_VALUE)
    expect(foodCostPctParaOrdenar(null, '20')).toBe(Number.MAX_VALUE)
  })
})
