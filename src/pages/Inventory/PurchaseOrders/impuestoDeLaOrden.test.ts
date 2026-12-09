import { describe, expect, it } from 'vitest'
import {
  aCentavos,
  centavosDelRenglon,
  subtotalDeRenglones,
  tarifasEditables,
  tasaDeCuatroDecimales,
  tasaDeImporteFijo,
  tasaDelImpuesto,
  totalesDeLaOrden,
} from './impuestoDeLaOrden'

// D43 (hz:77bc0e80:D43): las mismas cuentas que `calcularTotalesDeOrden` del SERVIDOR.
describe('tasaDeImporteFijo', () => {
  it('🔴 $12.50 sobre $3,000 se manda como 0.42 % y el resumen dice $12.60, lo mismo que dará la copia', () => {
    const tasa = tasaDeImporteFijo(12.5, 3000)
    expect(tasa).toBe(0.0042)
    expect(totalesDeLaOrden(3000, tasa).impuesto).toBe(12.6)
  })
  it('un importe que sí cabe en la tasa queda igual', () => {
    expect(totalesDeLaOrden(1000, tasaDeImporteFijo(160, 1000)).impuesto).toBe(160)
  })
  it('sin subtotal no hay tasa', () => {
    expect(tasaDeImporteFijo(50, 0)).toBe(0)
  })
})

describe('totalesDeLaOrden (Codex r2 #4)', () => {
  it('🔴 el total es la suma de lo que se ve, como el SERVIDOR y el CFDI: $10.013 al 16 % = $10.01 + $1.60 = $11.61 (D51 r3)', () => {
    expect(totalesDeLaOrden(10.013, 0.16)).toEqual({ subtotal: 10.01, impuesto: 1.6, comision: 0, total: 11.61 })
    expect(totalesDeLaOrden(10.013, 0.16, 0.03)).toEqual({ subtotal: 10.01, impuesto: 1.6, comision: 0.3, total: 11.91 })
  })
  it('🔴 16.65 % tecleado se manda como 0.1665 y sobre $10 da $1.67, como el SERVIDOR', () => {
    const tasa = tasaDeCuatroDecimales(16.65 / 100)
    expect(tasa).toBe(0.1665)
    expect(totalesDeLaOrden(10, tasa).impuesto).toBe(1.67)
  })
  it('la comisión entra al total', () => {
    expect(totalesDeLaOrden(1000, 0.08, 0.05)).toEqual({ subtotal: 1000, impuesto: 80, comision: 50, total: 1130 })
  })
  it('a centavos sin el ruido del punto flotante', () => {
    expect(aCentavos(1.005)).toBe(1.01)
    expect(aCentavos(0.00499999999)).toBe(0)
  })
  it('🔴 redondea el número decimal como Postgres, no lo sube por las 12 cifras (Codex r3 #2): $1,600.0049999984 → $1,600.00', () => {
    expect(aCentavos(10000.03124999 * 0.16)).toBe(1600)
    expect(aCentavos(2.675)).toBe(2.68) // en binario es 2.67499…; el SERVIDOR guarda 2.68
    expect(aCentavos(-1.005)).toBe(-1.01)
    expect(aCentavos(1e-7)).toBe(0)
    expect(aCentavos(1234567.895)).toBe(1234567.9)
  })
})

describe('tasaDelImpuesto', () => {
  it('apagado es 0; en % se manda con 4 decimales; fijo se convierte con el subtotal', () => {
    expect(tasaDelImpuesto({ enabled: false, type: 'percentage', rate: 0.16 }, 100)).toBe(0)
    expect(tasaDelImpuesto({ enabled: true, type: 'percentage', rate: 16.65 / 100 }, 100)).toBe(0.1665)
    expect(tasaDelImpuesto({ enabled: true, type: 'fixed', amount: 12.5 }, 3000)).toBe(0.0042)
  })
})

describe('tarifasEditables (Codex r3 #4)', () => {
  it('sólo borrador y enviada, como acepta el SERVIDOR', () => {
    expect(['DRAFT', 'SENT'].every(tarifasEditables)).toBe(true)
    expect(['REJECTED', 'PENDING_APPROVAL', 'APPROVED', 'CONFIRMED', 'RECEIVED', undefined].some(tarifasEditables)).toBe(false)
  })
})

describe('totalesDeLaOrden con lo que manda el SERVIDOR', () => {
  it('la tasa de una orden guardada llega como texto y se lee igual', () => {
    expect(totalesDeLaOrden(100, '0.1600' as never, '0.0500' as never)).toEqual({ subtotal: 100, impuesto: 16, comision: 5, total: 121 })
  })
})

describe('centavosDelRenglon (D51 r4 #3 y #4)', () => {
  it('🔴 1.001 kg × $5 = $5.01, sin el ruido del flotante (5.005 → 5.00 con flotantes)', () => {
    expect(centavosDelRenglon(1.001, 5)).toBe(501)
  })
  it('🔴 cada renglón al centavo y el subtotal es su suma: dos de 0.5 × $2.01 = $1.01 + $1.01 = $2.02', () => {
    expect(centavosDelRenglon(0.5, 2.01)).toBe(101)
    expect(
      subtotalDeRenglones([
        { cantidad: 0.5, precio: 2.01 },
        { cantidad: 0.5, precio: 2.01 },
      ]),
    ).toBe(2.02)
  })
  it('la cantidad va a 3 decimales y el precio a 8, como sus columnas: 1.00049 kg × $500 = $500.00; 0.9996 kg × $10.014 = $10.01', () => {
    expect(centavosDelRenglon(1.00049, 500)).toBe(50000)
    expect(centavosDelRenglon(0.9996, 10.014)).toBe(1001)
  })
  it('lo que no se pudo leer cuenta como 0', () => {
    expect(centavosDelRenglon(Number.NaN, 5)).toBe(0)
  })
})
