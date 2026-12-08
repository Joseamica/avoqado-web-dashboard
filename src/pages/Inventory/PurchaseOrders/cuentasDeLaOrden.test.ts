import { describe, expect, it } from 'vitest'
import { tasaDeImpuestoQueSeManda, totalComoElServidor } from './cuentasDeLaOrden'

describe('totalComoElServidor: el mismo Decimal que calcularTotalesDeOrden, sin flotantes (Codex r2 #3, r3 #3, r4 #2)', () => {
  const r = (q: number, p: number) => ({ quantityOrdered: q, unitPrice: p })

  it('el medio centavo exacto sube y lo que queda abajo baja', () => {
    expect(totalComoElServidor([r(1, 4.5)], 0.16, 0.05)).toBe(5.45) // 5.445
    expect(totalComoElServidor([r(0.25, 17.99999999)], 0.16, 0.05)).toBe(5.44) // 5.444999996975
    expect(totalComoElServidor([r(150, 231.41)], 0.16, 0.05)).toBe(42000.92) // 42000.915
  })

  it('IVA de monto fijo: con la misma tasa aproximada y a 20 cifras sale lo que guarda el SERVIDOR (Codex r3 #3, r5 #3)', () => {
    const fijo = (q: number, p: number, monto: number) =>
      totalComoElServidor([r(q, p)], tasaDeImpuestoQueSeManda({ enabled: true, type: 'fixed', amount: monto }, q * p), 0)
    expect(fijo(0.5, 20.01, 1)).toBe(11) // decimal.js: 11.004999999999999931
    expect(fijo(0.5, 19.69, 0.25)).toBe(10.1) // decimal.js: 10.095000000000000000
  })

  it('un precio fuera de rango no lanza: da Infinity (Codex r6)', () => {
    expect(totalComoElServidor([r(1, Number('1e309'))], 0.16, 0)).toBe(Infinity)
  })

  it('sin IVA ni comisión es la suma de los renglones', () => {
    expect(totalComoElServidor([r(2, 180), r(3, 0.1)], 0, 0)).toBe(360.3)
  })
})
