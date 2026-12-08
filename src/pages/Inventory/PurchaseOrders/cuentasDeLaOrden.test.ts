import { describe, expect, it } from 'vitest'
import { cuentasComoElServidor, tasaDeImpuestoQueSeManda, totalComoElServidor } from './cuentasDeLaOrden'

describe('totalComoElServidor: el mismo Decimal que calcularTotalesDeOrden, sin flotantes (Codex r2 #3, r3 #3, r4 #2)', () => {
  const r = (q: number, p: number) => ({ quantityOrdered: q, unitPrice: p })

  it('el medio centavo exacto sube y lo que queda abajo baja', () => {
    expect(totalComoElServidor([r(1, 4.5)], 0.16, 0.05)).toBe(5.45) // 5.445
    expect(totalComoElServidor([r(0.25, 17.99999999)], 0.16, 0.05)).toBe(5.45) // 4.50 + 0.72 + 0.23 (antes 5.444999996975 → 5.44)
    expect(totalComoElServidor([r(150, 231.41)], 0.16, 0.05)).toBe(42000.92) // 42000.915
  })

  it('IVA de monto fijo: con la misma tasa aproximada y a 20 cifras sale lo que guarda el SERVIDOR (Codex r3 #3, r5 #3)', () => {
    const fijo = (q: number, p: number, monto: number) =>
      totalComoElServidor([r(q, p)], tasaDeImpuestoQueSeManda({ enabled: true, type: 'fixed', amount: monto }, q * p), 0)
    expect(fijo(0.5, 20.01, 1)).toBe(11.01) // 10.01 + 1.00 (antes 11.004999999999999931 → 11.00)
    expect(fijo(0.5, 19.69, 0.25)).toBe(10.1) // 9.85 + 0.25
  })

  it('un precio fuera de rango no lanza: da Infinity (Codex r6)', () => {
    expect(totalComoElServidor([r(1, Number('1e309'))], 0.16, 0)).toBe(Infinity)
  })

  it('sin IVA ni comisión es la suma de los renglones', () => {
    expect(totalComoElServidor([r(2, 180), r(3, 0.1)], 0, 0)).toBe(360.3)
  })
})

describe('el total es la suma de lo que ve el proveedor, como el SERVIDOR (hz:7b93121d:D3, Codex r1 #1)', () => {
  const r = (q: number, p: number) => ({ quantityOrdered: q, unitPrice: p })

  it('🔴 $100.10 con IVA 16 % y comisión 5 %: $16.02 + $5.01 y total $121.13', () => {
    expect(cuentasComoElServidor([r(1, 100.1)], 0.16, 0.05)).toEqual({ subtotal: 100.1, taxAmount: 16.02, commission: 5.01, total: 121.13 })
  })

  it('🔴 100 subtotales ($100.00 a $100.99) dan el mismo total que calcularTotalesDeOrden del SERVIDOR', () => {
    // Totales que dio el SERVIDOR (decimal.js) con estos mismos datos.
    const delServidor = [
      '121.00',
      '121.01',
      '121.02',
      '121.03',
      '121.05',
      '121.06',
      '121.07',
      '121.08',
      '121.09',
      '121.10',
      '121.13',
      '121.14',
      '121.15',
      '121.16',
      '121.17',
      '121.18',
      '121.20',
      '121.21',
      '121.22',
      '121.23',
      '121.24',
      '121.25',
      '121.27',
      '121.28',
      '121.29',
      '121.30',
      '121.31',
      '121.32',
      '121.33',
      '121.35',
      '121.37',
      '121.38',
      '121.39',
      '121.40',
      '121.41',
      '121.43',
      '121.44',
      '121.45',
      '121.46',
      '121.47',
      '121.48',
      '121.50',
      '121.51',
      '121.52',
      '121.53',
      '121.54',
      '121.55',
      '121.57',
      '121.58',
      '121.59',
      '121.61',
      '121.62',
      '121.63',
      '121.64',
      '121.66',
      '121.67',
      '121.68',
      '121.69',
      '121.70',
      '121.71',
      '121.73',
      '121.74',
      '121.75',
      '121.76',
      '121.77',
      '121.78',
      '121.80',
      '121.81',
      '121.82',
      '121.83',
      '121.85',
      '121.86',
      '121.88',
      '121.89',
      '121.90',
      '121.91',
      '121.92',
      '121.93',
      '121.94',
      '121.96',
      '121.97',
      '121.98',
      '121.99',
      '122.00',
      '122.01',
      '122.03',
      '122.04',
      '122.05',
      '122.06',
      '122.07',
      '122.09',
      '122.11',
      '122.12',
      '122.13',
      '122.14',
      '122.15',
      '122.16',
      '122.18',
      '122.19',
      '122.20',
    ]
    expect(Array.from({ length: 100 }, (_, i) => totalComoElServidor([r(1, (10000 + i) / 100)], 0.16, 0.05).toFixed(2))).toEqual(
      delServidor,
    )
  })

  it('🔴 renglones en kilos (con más de dos decimales) y comisión de 3.5 %: el mismo total que el SERVIDOR', () => {
    const delServidor = [
      '10.95',
      '10.96',
      '10.96',
      '10.97',
      '10.97',
      '10.98',
      '10.98',
      '10.99',
      '10.99',
      '11.00',
      '11.00',
      '11.02',
      '11.02',
      '11.03',
      '11.03',
      '11.04',
      '11.04',
      '11.05',
      '11.05',
      '11.06',
      '11.06',
      '11.07',
      '11.07',
      '11.08',
      '11.08',
      '11.11',
      '11.11',
      '11.12',
      '11.12',
      '11.13',
      '11.13',
      '11.14',
      '11.14',
      '11.15',
      '11.15',
      '11.16',
      '11.16',
      '11.18',
      '11.18',
      '11.19',
      '11.19',
      '11.20',
      '11.20',
      '11.21',
      '11.21',
      '11.22',
      '11.22',
      '11.23',
      '11.23',
      '11.25',
      '11.25',
      '11.26',
      '11.26',
      '11.27',
      '11.27',
      '11.28',
      '11.28',
      '11.29',
      '11.29',
      '11.30',
      '11.30',
      '11.32',
      '11.32',
      '11.33',
      '11.33',
      '11.34',
      '11.34',
      '11.35',
      '11.35',
      '11.36',
      '11.36',
      '11.37',
      '11.37',
      '11.38',
      '11.38',
      '11.40',
      '11.40',
      '11.41',
      '11.41',
      '11.42',
      '11.42',
      '11.43',
      '11.43',
      '11.45',
      '11.45',
      '11.46',
      '11.46',
      '11.48',
      '11.48',
      '11.49',
      '11.49',
      '11.50',
      '11.50',
      '11.51',
      '11.51',
      '11.52',
      '11.52',
      '11.53',
      '11.53',
      '11.55',
    ]
    expect(
      Array.from({ length: 100 }, (_, i) => totalComoElServidor([r(0.5, (1000 + i) / 100), r(1.25, 3.33)], 0.16, 0.035).toFixed(2)),
    ).toEqual(delServidor)
  })

  it('subtotal + IVA + comisión = total, siempre', () => {
    for (let c = 1; c <= 5000; c += 3) {
      const x = cuentasComoElServidor([r(0.5, c / 100)], 0.16, 0.05)
      expect(Math.round((x.subtotal + x.taxAmount + x.commission) * 100)).toBe(Math.round(x.total * 100))
    }
  })
})
