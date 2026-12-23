import { describe, expect, it } from 'vitest'
import { convertirUnidad, costoDelRenglon, enUnidadDelInsumo } from './recipeUnits'

describe('enUnidadDelInsumo (igual que convertUnit del SERVIDOR)', () => {
  it('250 g de un insumo que se mide en kg son 0.25 kg', () => {
    expect(enUnidadDelInsumo(250, 'GRAM', 'KILOGRAM')).toBeCloseTo(0.25)
  })
  it('0.5 kg de un insumo que se mide en g son 500 g', () => {
    expect(enUnidadDelInsumo(0.5, 'KILOGRAM', 'GRAM')).toBeCloseTo(500)
  })
  it('250 ml de un insumo en litros son 0.25 l', () => {
    expect(enUnidadDelInsumo(250, 'MILLILITER', 'LITER')).toBeCloseTo(0.25)
  })
  it('1 docena son 12 piezas', () => {
    expect(enUnidadDelInsumo(1, 'DOZEN', 'UNIT')).toBe(12)
  })
  it('misma unidad, sin cambio', () => {
    expect(enUnidadDelInsumo(3, 'GRAM', 'GRAM')).toBe(3)
  })
  it('unidades que no se convierten (peso contra pieza): sin cambio', () => {
    expect(enUnidadDelInsumo(3, 'GRAM', 'UNIT')).toBe(3)
  })
})

describe('convertirUnidad', () => {
  it('peso contra pieza no se convierte', () => {
    expect(convertirUnidad(3, 'GRAM', 'UNIT')).toBeNull()
  })
  it('250 g en kg', () => {
    expect(convertirUnidad(250, 'GRAM', 'KILOGRAM')).toBeCloseTo(0.25)
  })
})

describe('costoDelRenglon', () => {
  it('250 g de un insumo a $30/kg cuestan $7.50, no $7,500 (hz:ddfcd1d0:D15)', () => {
    expect(costoDelRenglon({ quantity: 250, unit: 'GRAM' }, { costPerUnit: '30', unit: 'KILOGRAM' })).toBeCloseTo(7.5)
  })
  it('sin insumo cuesta 0', () => {
    expect(costoDelRenglon({ quantity: 250, unit: 'GRAM' }, undefined)).toBe(0)
  })
})
