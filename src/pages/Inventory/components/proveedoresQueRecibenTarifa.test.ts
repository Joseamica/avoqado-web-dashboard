import { describe, expect, it } from 'vitest'
import { proveedoresQueRecibenTarifa as quienes } from './proveedoresQueRecibenTarifa'

const vigentes = [{ supplierId: 'a' }, { supplierId: 'b' }]

describe('proveedoresQueRecibenTarifa (hz:e0204fcf:D3)', () => {
  it('a un proveedor que ya tenía tarifa no se le toca', () => {
    expect(quienes(['a', 'b'], vigentes)).toEqual([])
  })
  it('un proveedor recién agregado sí recibe su tarifa', () => {
    expect(quienes(['a', 'b', 'c'], vigentes)).toEqual(['c'])
  })
  it('en un alta (sin tarifas) todos reciben', () => {
    expect(quienes(['a', 'c'], [])).toEqual(['a', 'c'])
  })
  it('si la ficha aún no tiene sus tarifas frescas no manda ninguna', () => {
    expect(quienes(['a', 'c'], null)).toEqual([])
  })
})
