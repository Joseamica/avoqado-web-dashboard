import { describe, expect, it } from 'vitest'
import { aCentavos, tasaDeImporteFijo } from './impuestoDeLaOrden'

// D43 (hz:77bc0e80:D43, Codex r1 #6): el SERVIDOR guarda la tasa con 4 decimales y con ella recalcula al editar y al duplicar.
describe('tasaDeImporteFijo', () => {
  it('🔴 $12.50 sobre $3,000 se manda como 0.42 % y el resumen dice $12.60, lo mismo que dará la copia', () => {
    const tasa = tasaDeImporteFijo(12.5, 3000)
    expect(tasa).toBe(0.0042)
    expect(aCentavos(3000 * tasa)).toBe(12.6)
  })
  it('un importe que sí cabe en la tasa queda igual', () => {
    expect(aCentavos(1000 * tasaDeImporteFijo(160, 1000))).toBe(160)
  })
  it('sin subtotal no hay tasa', () => {
    expect(tasaDeImporteFijo(50, 0)).toBe(0)
  })
})
