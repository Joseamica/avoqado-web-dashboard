import { describe, expect, it } from 'vitest'
import {
  ETIQUETA_IVA_COMPRA,
  aCentavos,
  centavosDelRenglon,
  ivaDeCompraDelProducto,
  subtotalDeRenglones,
  tarifasEditables,
  tasaDeCuatroDecimales,
  tasaDeImporteFijo,
  tasaDelImpuesto,
  totalesDeLaOrden,
  totalesPorRenglon,
  type IvaCompra,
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

// D8 (hz:b269897f:D8): la cuenta por renglón, gemela de `calcularTotalesPorRenglon` del SERVIDOR. Mismos casos que sus pruebas.
describe('totalesPorRenglon (D8)', () => {
  const renglon = (precio: number, iva: IvaCompra, cantidad = 1) => ({ cantidad, precio, iva })

  it('las etiquetas de pantalla son las del spec', () => {
    expect(ETIQUETA_IVA_COMPRA).toEqual({ IVA_16: '16 %', IVA_0: 'Tasa 0 %', EXENTO: 'Exento' })
  })

  it('🔴 mixta: $100 al 0 % + $100 al 16 % = $200 + $16 = $216, tasa efectiva 0.08 y la de 16 % primero', () => {
    const r = totalesPorRenglon([renglon(100, 'IVA_0'), renglon(100, 'IVA_16')])
    expect(r).toEqual({
      subtotal: 200,
      impuesto: 16,
      comision: 0,
      total: 216,
      tasa: 0.08,
      porTasa: [
        { tasa: 0.16, base: 100, impuesto: 16 },
        { tasa: 0, base: 100, impuesto: 0 },
      ],
    })
  })

  it('mixta no exacta: $100 al 16 % + $200 exento dan $16 de IVA y tasa 0.0533 (16/300 a 4 decimales)', () => {
    const r = totalesPorRenglon([renglon(100, 'IVA_16'), renglon(200, 'IVA_0')])
    expect([r.subtotal, r.impuesto, r.total, r.tasa]).toEqual([300, 16, 316, 0.0533])
  })

  it('IVA_0 y EXENTO valen lo mismo: comparten fila', () => {
    const r = totalesPorRenglon([renglon(10, 'IVA_0'), renglon(5, 'EXENTO', 2)])
    expect(r.porTasa).toEqual([{ tasa: 0, base: 20, impuesto: 0 }])
    expect(r.tasa).toBe(0)
  })

  it('🔴 agrupa ANTES de redondear: 3 renglones de $0.05 al 16 % dan $0.02 (renglón por renglón serían $0.03)', () => {
    const r = totalesPorRenglon([renglon(0.05, 'IVA_16'), renglon(0.05, 'IVA_16'), renglon(0.05, 'IVA_16')])
    expect([r.subtotal, r.impuesto]).toEqual([0.15, 0.02])
  })

  it('🔴 dos renglones de $1.005 al 16 %: subtotal $2.02 y total $2.34', () => {
    const r = totalesPorRenglon([renglon(1.005, 'IVA_16'), renglon(1.005, 'IVA_16')])
    expect([r.subtotal, r.total]).toEqual([2.02, 2.34])
  })

  it('subtotal cero con 0 % y 16 %: sin impuesto ni comisión y la tasa es la mayor presente (0.16)', () => {
    const r = totalesPorRenglon([renglon(0, 'IVA_0'), renglon(0, 'IVA_16')], 0.05)
    expect([r.impuesto, r.comision, r.tasa]).toEqual([0, 0, 0.16])
  })

  it('la comisión va sobre el subtotal, como D51', () => {
    const r = totalesPorRenglon([renglon(100, 'IVA_0'), renglon(100, 'IVA_16')], 0.05)
    expect([r.comision, r.total]).toEqual([10, 226])
  })

  it('la comisión llega también como texto («0.0500») y sin renglones todo es 0', () => {
    expect(totalesPorRenglon([renglon(100, 'IVA_16')], '0.0500').comision).toBe(5)
    expect(totalesPorRenglon([])).toEqual({ subtotal: 0, impuesto: 0, comision: 0, total: 0, tasa: 0, porTasa: [] })
  })

  it('🔴 paridad con totalesDeLaOrden en una sola tasa, en toda una rejilla (cantidades, precios con medio centavo, 3 IVAs, comisión 0 y no 0)', () => {
    const tasas: Record<IvaCompra, number> = { IVA_16: 0.16, IVA_0: 0, EXENTO: 0 }
    const juegos = [
      [renglon(1.005, 'IVA_16', 1)],
      [renglon(0.05, 'IVA_16', 1), renglon(0.05, 'IVA_16', 2), renglon(0.05, 'IVA_16', 3)],
      [renglon(2.675, 'IVA_16', 3), renglon(10.014, 'IVA_16', 0.9996)],
      [renglon(5, 'IVA_16', 1.001), renglon(2.01, 'IVA_16', 0.5), renglon(2.01, 'IVA_16', 0.5)],
      [renglon(19.995, 'IVA_16', 7), renglon(0.015, 'IVA_16', 33)],
      [renglon(1234.5678, 'IVA_16', 12.345)],
      [renglon(0, 'IVA_16', 4)],
    ]
    let casos = 0
    for (const iva of Object.keys(tasas) as IvaCompra[]) {
      for (const comision of [0, 0.03, 0.0125, '0.0500']) {
        for (const juego of juegos) {
          const renglones = juego.map(r => ({ ...r, iva }))
          const viejo = totalesDeLaOrden(subtotalDeRenglones(renglones), tasas[iva], comision)
          const nuevo = totalesPorRenglon(renglones, comision)
          expect([nuevo.subtotal, nuevo.impuesto, nuevo.comision, nuevo.total]).toEqual([
            viejo.subtotal,
            viejo.impuesto,
            viejo.comision,
            viejo.total,
          ])
          expect(nuevo.tasa).toBe(tasas[iva])
          casos++
        }
      }
    }
    expect(casos).toBe(84)
  })
})

describe('ivaDeCompraDelProducto (D8): la misma tabla que el SERVIDOR', () => {
  it.each([
    ['IVA_16', 'IVA_16'],
    ['IVA_0', 'IVA_0'],
    ['EXENTO', 'EXENTO'],
    ['NO_OBJETO', 'EXENTO'],
    ['IVA_8', 'IVA_16'],
    ['BLOQUEADO_03', 'IVA_16'],
    ['BLOQUEADO_04', 'IVA_16'],
  ])('%s → %s', (venta, compra) => {
    expect(ivaDeCompraDelProducto(venta)).toBe(compra)
  })

  it.each([undefined, null, '', 'OTRO'])('sin dato o desconocido (%s) no supone el 16: queda sin IVA', venta => {
    expect(ivaDeCompraDelProducto(venta)).toBeUndefined()
  })
})
