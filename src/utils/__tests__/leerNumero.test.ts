import { describe, expect, it } from 'vitest'
import { decimalesDe, leerNumero, normalizarNumero } from '../leerNumero'

// D43 (hz:77bc0e80:D43): parseFloat cortaba en la coma («12,50» → 12) y la orden de compra se guardaba sin aviso.
describe('leerNumero', () => {
  it('lee lo normal, con punto decimal', () => {
    for (const [texto, n] of [
      ['12.50', 12.5],
      ['1250', 1250],
      [' 3 ', 3],
      ['.5', 0.5],
      ['1.', 1],
      ['0', 0],
      ['0.00000001', 1e-8],
    ] as const)
      expect(leerNumero(texto)).toBe(n)
  })

  it('quita el signo de pesos y las comas de miles cuando no hay duda', () => {
    expect(leerNumero('$1,250.50')).toBe(1250.5)
    expect(leerNumero('1,250,000')).toBe(1250000)
    expect(leerNumero('$ 12.50')).toBe(12.5)
  })

  it('🔴 la coma decimal se lee como decimal cuando no puede ser de miles, nunca se corta', () => {
    expect(leerNumero('12,50')).toBe(12.5)
    expect(leerNumero('1,5')).toBe(1.5)
    // Codex D43 r1 #2: «0,125» kg y «1234,125» no pueden ser miles (antes se rechazaban en «Recibir artículo»).
    expect(leerNumero('0,125')).toBe(0.125)
    expect(leerNumero('1234,125')).toBe(1234.125)
    expect(leerNumero('1,2345')).toBe(1.2345)
  })

  it('🔴 dos celdas pegadas (tabulador o espacio en medio) no se juntan: «12.50⇥2» no es 12.502 (Codex D43 r1 #1)', () => {
    for (const pegado of ['12.50\t2', '12.50 2', '1 500', '$12.50 $2', '12.5\n2']) expect(leerNumero(pegado)).toBeNull()
    expect(leerNumero('\t12.50\n')).toBe(12.5)
  })

  it('cuenta los decimales sin los ceros del final', () => {
    expect(decimalesDe(normalizarNumero('12.500')!)).toBe(1)
    expect(decimalesDe(normalizarNumero('0.0004')!)).toBe(4)
    expect(decimalesDe(normalizarNumero('16')!)).toBe(0)
  })

  it('🔴 lo que no se puede leer sin adivinar da null (el campo avisa)', () => {
    for (const malo of ['1,500', '12,500', '999,999', '1.250,50', '1.2.3', 'abc', '-1', '1e3', ',5', '12,', '', '.', '1,50,000'])
      expect(leerNumero(malo)).toBeNull()
  })
})
