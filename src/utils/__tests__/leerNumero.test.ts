import { describe, expect, it } from 'vitest'
import { leerNumero } from '../leerNumero'

// D43 (hz:77bc0e80:D43): parseFloat cortaba en la coma («12,50» → 12) y la orden de compra se guardaba sin aviso.
describe('leerNumero', () => {
  it('lee lo normal, con punto decimal', () => {
    for (const [texto, n] of [['12.50', 12.5], ['1250', 1250], [' 3 ', 3], ['.5', 0.5], ['1.', 1], ['0', 0], ['0.00000001', 1e-8]] as const)
      expect(leerNumero(texto)).toBe(n)
  })

  it('quita el signo de pesos y las comas de miles cuando no hay duda', () => {
    expect(leerNumero('$1,250.50')).toBe(1250.5)
    expect(leerNumero('1,250,000')).toBe(1250000)
    expect(leerNumero('$ 12.50')).toBe(12.5)
  })

  it('🔴 la coma decimal con 1 o 2 cifras se lee como decimal, nunca se corta', () => {
    expect(leerNumero('12,50')).toBe(12.5)
    expect(leerNumero('1,5')).toBe(1.5)
  })

  it('🔴 lo que no se puede leer sin adivinar da null (el campo avisa)', () => {
    for (const malo of ['1,500', '1.250,50', '1,2345', '1.2.3', 'abc', '-1', '1e3', ',5', '12,', '', '.', '1,50,000'])
      expect(leerNumero(malo)).toBeNull()
  })
})
