import { describe, expect, it } from 'vitest'
import { proveedoresQueRecibenTarifa as quienes } from './proveedoresQueRecibenTarifa'

const vigentes = [
  { supplierId: 'a', pricePerUnit: '20', unit: 'KILOGRAM' }, // seguía al costo del insumo
  { supplierId: 'b', pricePerUnit: '25.5', unit: 'KILOGRAM' }, // precio propio
]
const sinCambio = { tocoElCosto: false, anterior: 20, nuevo: 20, unidad: 'KILOGRAM' }

describe('proveedoresQueRecibenTarifa (hz:e0204fcf:D3)', () => {
  it('guardar sin tocar el costo no toca a ningún proveedor que ya tenía tarifa', () => {
    expect(quienes(['a', 'b'], vigentes, sinCambio)).toEqual([])
  })
  it('un proveedor recién agregado sí recibe su tarifa', () => {
    expect(quienes(['a', 'b', 'c'], vigentes, sinCambio)).toEqual(['c'])
  })
  it('en un alta (sin tarifas) todos reciben', () => {
    expect(quienes(['a', 'c'], [], { ...sinCambio, tocoElCosto: true, anterior: undefined })).toEqual(['a', 'c'])
  })
  it('cambiar el costo mueve sólo al que seguía al insumo, no al de precio propio', () => {
    expect(quienes(['a', 'b'], vigentes, { ...sinCambio, tocoElCosto: true, nuevo: 22 })).toEqual(['a'])
  })
  it('elegir el mismo costo otra vez no cuenta como cambio', () => {
    expect(quienes(['a', 'b'], vigentes, { ...sinCambio, tocoElCosto: true, nuevo: 20 })).toEqual([])
  })
  it('una tarifa en otra unidad no se pisa aunque el número coincida', () => {
    const enGramos = [{ supplierId: 'a', pricePerUnit: 20, unit: 'GRAM' }]
    expect(quienes(['a'], enGramos, { ...sinCambio, tocoElCosto: true, nuevo: 22 })).toEqual([])
  })
  it('si la ficha aún no cargó sus tarifas no manda ninguna', () => {
    expect(quienes(['a', 'c'], null, { ...sinCambio, tocoElCosto: true, nuevo: 22 })).toEqual([])
  })
})
