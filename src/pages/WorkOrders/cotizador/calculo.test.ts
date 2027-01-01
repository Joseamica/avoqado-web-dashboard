import { describe, expect, it } from 'vitest'
import { anticipoDe, gananciaDe, precioCalculado, totalDe, vigenciaDe } from './calculo'

const costo = (quantity: number, unitCost: number, extraPercent = 0) => ({
  concept: 'Material',
  quantity,
  unit: 'g',
  unitCost,
  extraPercent,
})
const COSTOS = { markupPercent: 30, lines: [costo(5, 1000, 10)] }

describe('precio calculado', () => {
  it('5 g × $1,000 con 10 % extra y 30 % de ganancia, más IVA = $8,294.00', () =>
    expect(
      precioCalculado(
        { markupPercent: 30, lines: [{ concept: 'Oro', quantity: 5, unit: 'g', unitCost: 1000, extraPercent: 10 }] },
        'IVA_16',
      ),
    ).toBe(8294))

  it('exento y 0 % no suman IVA: $7,150.00', () => {
    expect(precioCalculado(COSTOS, 'EXENTO')).toBe(7150)
    expect(precioCalculado(COSTOS, 'IVA_0')).toBe(7150)
  })

  it('8 % de frontera: $7,722.00', () => expect(precioCalculado(COSTOS, 'IVA_8')).toBe(7722))

  it('suma los costos sin redondear cada uno: tres de $0.335 dan $1.01, no $1.02', () =>
    expect(precioCalculado({ markupPercent: 0, lines: [costo(0.5, 0.67), costo(0.5, 0.67), costo(0.5, 0.67)] }, 'EXENTO')).toBe(1.01))

  it('el medio centavo sube, también donde un decimal suelto lo pierde: $1.005 es $1.01', () =>
    expect(precioCalculado({ markupPercent: 0.5, lines: [costo(1, 1)] }, 'EXENTO')).toBe(1.01))

  it('aguanta cantidades con 4 decimales e importes al tope sin perder un centavo', () =>
    expect(precioCalculado({ markupPercent: 0, lines: [costo(0.0001, 99_999_999.99), costo(1, 99_999_999.99)] }, 'EXENTO')).toBe(
      100_009_999.99,
    ))
})

describe('ganancia', () => {
  it('cobrando $10,000 la ganancia es $3,120.69 (56.74 % sobre el costo)', () =>
    expect(gananciaDe(10_000, COSTOS, 'IVA_16')).toEqual({ pesos: 3120.69, porcentaje: 56.74 }))

  it('cobrando el precio calculado es la que se pidió', () =>
    expect(gananciaDe(8294, COSTOS, 'IVA_16')).toEqual({ pesos: 1650, porcentaje: 30 }))

  it('cobrar menos de lo que cuesta da negativo', () =>
    expect(gananciaDe(5000, COSTOS, 'EXENTO')).toEqual({ pesos: -500, porcentaje: -9.09 }))

  it('si no costó nada no hay porcentaje que decir', () =>
    expect(gananciaDe(100, { markupPercent: 30, lines: [costo(1, 0)] }, 'EXENTO')).toEqual({ pesos: 100, porcentaje: null }))
})

// Los mismos casos que `reglas.ts` del SERVIDOR: redondea cada renglón y luego suma.
describe('total', () => {
  it.each([
    [[[0.125, 1]], 0.13],
    [[[1.5, 33.33]], 50],
    [[[3, 8294]], 24_882],
    [
      [
        [0.3333, 100],
        [0.3333, 100],
        [0.3333, 100],
      ],
      99.99,
    ],
    [
      [
        [0.5, 0.01],
        [0.5, 0.01],
      ],
      0.02,
    ],
    [[], 0],
  ])('%j = %s', (renglones, total) =>
    expect(totalDe((renglones as number[][]).map(([quantity, unitPrice]) => ({ quantity, unitPrice })))).toBe(total),
  )
})

describe('anticipo', () => {
  it.each([
    [8294, 50, 4147],
    [8295, 50, 4148], // $4,147.50
    [333.33, 100, 333.33], // el 100 % es el total exacto: a peso cerrado quedarían $0.33 por cobrar
    [333.66, 100, 333.66],
    [0.6, 99, 0.6], // el peso redondeado no puede pasar del total
    [8294, 0, 0],
    [1000, 33.33, 333],
  ])('$%s al %s %% = $%s', (total, porcentaje, anticipo) => expect(anticipoDe(total, porcentaje)).toBe(anticipo))
})

describe('vigencia', () => {
  it.each([
    ['sin entrega: hoy más los días de los ajustes', '2026-12-29', 7, '', '2027-01-05'],
    ['la entrega es después', '2026-12-29', 7, '2027-02-14', '2027-01-05'],
    ['la entrega es antes: ese día', '2026-12-29', 7, '2026-12-31', '2026-12-31'],
    ['la entrega ya pasó: nunca antes de hoy', '2026-12-29', 7, '2026-12-20', '2026-12-29'],
  ])('%s', (_caso, hoy, dias, entrega, vigencia) => expect(vigenciaDe(hoy, dias, entrega)).toBe(vigencia))
})
