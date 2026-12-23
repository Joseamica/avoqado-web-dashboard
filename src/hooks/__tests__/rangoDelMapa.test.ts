import { describe, expect, it } from 'vitest'
import { rangoPasaDelMaximoDelMapa } from '@/hooks/useStoresAnalysis'

// Regresión (2-dic): con 10 meses el «Mapa de Ventas» se pedía igual y el SERVIDOR contestaba error.
describe('rangoPasaDelMaximoDelMapa (misma cuenta que la guardia del SERVIDOR)', () => {
  it('90 días cabe; 91 ya no', () => {
    expect(rangoPasaDelMaximoDelMapa('2026-09-01', '2026-11-30')).toBe(false) // 90
    expect(rangoPasaDelMaximoDelMapa('2026-08-31', '2026-11-30')).toBe(true) // 91
  })
  it('un día y el caso real de 10 meses', () => {
    expect(rangoPasaDelMaximoDelMapa('2026-12-01', '2026-12-01')).toBe(false)
    expect(rangoPasaDelMaximoDelMapa('2026-01-30', '2026-11-30')).toBe(true)
  })
})
