import { expect, it } from 'vitest'
import {
  cantidadQueLlego,
  cartonSugerido,
  conLaNota,
  cuentaDeLaBascula,
  desenlaceDe,
  faltaPorRecibir,
  sePuedePesar,
  subtotalesPartidos,
} from './recepcionDelPanel'

const error = (status?: number, code?: string) => ({
  ok: false as const,
  error: status ? { response: { status, data: { code, message: 'texto del servidor' } } } : new Error('red'),
})

it('cantidadQueLlego: mayor que 0 y a lo más 3 decimales (Codex r3 #2)', () => {
  expect(cantidadQueLlego('1.5')).toBe(1.5)
  expect(cantidadQueLlego(' 2,25 ')).toBe(2.25)
  expect(cantidadQueLlego('0.001')).toBe(0.001)
  for (const malo of ['0', '0.000', '-1', '0.0004', '1e3', 'abc', '', '1.2.3']) expect(cantidadQueLlego(malo)).toBeNull()
  // D43: «1,500» puede ser mil quinientos o uno y medio; no se adivina. Lo que no deja duda sí entra.
  expect(cantidadQueLlego('1,500')).toBeNull()
  expect(cantidadQueLlego('1,500.5')).toBe(1500.5)
  expect(cantidadQueLlego('1,5')).toBe(1.5)
  // Codex D43 r1 #2: «0,125» kg no puede ser miles y se rechazaba; los ceros del final no cuentan como decimales.
  expect(cantidadQueLlego('0,125')).toBe(0.125)
  expect(cantidadQueLlego('2.5000')).toBe(2.5)
  expect(cantidadQueLlego('12.50\t2')).toBeNull()
})

it('faltaPorRecibir sin ruido del flotante', () => {
  expect(faltaPorRecibir(1.7, 0.6)).toBe(1.1)
  expect(faltaPorRecibir(3, 5)).toBe(0)
})

it('subtotalesPartidos: lo recibido = cantidad × precio y lo que falta = el resto, para que sumen el renglón (hz:ca369b5a:D2)', () => {
  expect(subtotalesPartidos(300, 30, 5)).toEqual({ recibido: 150, falta: 150 })
  expect(subtotalesPartidos(100, 33.333333, 1)).toEqual({ recibido: 33.33, falta: 66.67 })
  // 1 × 1.005 da 100.49999… centavos en flotante; se redondea como el servidor (mitad hacia arriba).
  expect(subtotalesPartidos(2.01, 1.005, 1)).toEqual({ recibido: 1.01, falta: 1 })
  // D56: y se redondea UNA vez. $1.0049999 queda abajo del medio centavo.
  expect(subtotalesPartidos(2.01, 1.0049999, 1)).toEqual({ recibido: 1, falta: 1.01 })
})

it('desenlaceDe: sólo un success:true es GUARDADO; sin respuesta, 5xx, 408 y 429 son DUDA', () => {
  expect(desenlaceDe({ ok: true, data: { success: true } })).toBe('GUARDADO')
  expect(desenlaceDe({ ok: true, data: '<html>' })).toBe('DUDA')
  for (const s of [undefined, 500, 502, 408, 429]) expect(desenlaceDe(error(s))).toBe('DUDA')
})

it('desenlaceDe: un 4xx es RECHAZADO, también 401, 403 y el HTML de un intermediario (hz:b269897f:D1, camino D)', () => {
  for (const s of [400, 401, 403, 404]) expect(desenlaceDe(error(s))).toBe('RECHAZADO')
  expect(desenlaceDe(error(409, 'RECEIVE_ORDER_CHANGED'))).toBe('RECHAZADO')
  expect(desenlaceDe({ ok: false, error: { response: { status: 404, data: '<html>Not Found</html>' } } })).toBe('RECHAZADO')
})

it('cuentaDeLaBascula: el caso del cliente cuadra al gramo (hz:8c61d087:D1)', () => {
  // 50 cajas, dos básculas, 100 kg de cartón ⇒ 1,096.84 kg.
  expect(cuentaDeLaBascula(['1149.5', '47.34'], '50', '100')).toEqual({
    pesada: { empaques: 50, bruto: 1196.84, empaqueVacio: 100 },
    neto: 1096.84,
  })
  // Sin el ruido del flotante (0.1 + 0.2 = 0.30000000000000004); en kilos no hay cajas.
  expect(cuentaDeLaBascula(['0.1', '0.2'], '', '0')).toEqual({ pesada: { empaques: 0, bruto: 0.3, empaqueVacio: 0 }, neto: 0.3 })
  // El cartón pesa más que la báscula: se calcula y quien pinta lo dice.
  expect(cuentaDeLaBascula(['1'], '1', '2')?.neto).toBe(-1)
  for (const [pesadas, cajas, carton] of [
    [[''], '1', '2'],
    [['abc'], '1', '2'],
    // Una pesada en blanco no se salta: faltarían sus kilos (Codex r12 #1).
    [['10', ''], '1', '2'],
    [['10'], '1.5', '2'],
    [['10'], '1', '-2'],
    // El cartón en blanco o con más de 3 decimales no se adivina ni se redondea (Codex r9 #2, r10 #2).
    [['10'], '1', ''],
    [['10'], '1', '2.0001'],
  ] as const)
    expect(cuentaDeLaBascula([...pesadas], cajas, carton)).toBeNull()
})

it('cartonSugerido: cajas × empaque vacío a 3 decimales, sin el ruido del flotante (Codex r11 N4)', () => {
  expect(cartonSugerido('50', '2.000000')).toBe('100')
  expect(cartonSugerido('3', '0.333333')).toBe('1')
  expect(cartonSugerido('1', '0.5025')).toBe('0.503')
  expect(cartonSugerido('3', '0.1675')).toBe('0.503')
  expect(cartonSugerido('2', '0')).toBe('0')
  for (const cajas of ['', '0', '1.5', 'abc']) expect(cartonSugerido(cajas, '2')).toBeNull()
})

it('sePuedePesar: un insumo por peso, en kilos o en cajas con su factor', () => {
  expect(sePuedePesar({ rawMaterialId: 'rm', unit: 'KILOGRAM', quantityOrdered: 3 })).toBe(true)
  expect(sePuedePesar({ rawMaterialId: 'rm', unit: 'GRAM', quantityOrdered: 3 })).toBe(true)
  expect(sePuedePesar({ rawMaterialId: 'rm', unit: 'UNIT', quantityOrdered: 3 })).toBe(false)
  expect(sePuedePesar({ rawMaterialId: null, unit: 'KILOGRAM', quantityOrdered: 3 })).toBe(false)
  const caja = { rawMaterialId: 'rm', unit: 'KILOGRAM', presentationName: 'caja', quantityOrdered: '50' }
  expect(sePuedePesar(caja)).toBe(false)
  expect(sePuedePesar({ ...caja, presentationFactor: '22' })).toBe(true)
  expect(sePuedePesar({ ...caja, unit: 'UNIT', presentationFactor: '12' })).toBe(false)
  // Lo pedido (cajas × contenido) tiene que caber en 3 decimales, como lo revisa el SERVIDOR (Codex r10).
  expect(sePuedePesar({ ...caja, presentationFactor: '22.1234', quantityOrdered: '1' })).toBe(false)
  expect(sePuedePesar({ ...caja, presentationFactor: '22.1234', quantityOrdered: '10' })).toBe(true)
  expect(sePuedePesar({ ...caja, presentationFactor: '0.0004', quantityOrdered: '1' })).toBe(false)
  expect(sePuedePesar({ ...caja, presentationFactor: '9999999.999999', quantityOrdered: '99999999.999' })).toBe(false)
})

it('conLaNota: entra lo menor entre la nota y el neto (el cliente paga la nota; si falta peso, se descuenta)', () => {
  expect(conLaNota(1096.84, '1096')).toEqual({ entra: 1096, nota: 1096 })
  expect(conLaNota(1095, '1096')).toEqual({ entra: 1095, nota: 1096 })
  expect(conLaNota(1095, '1,096')).toBeNull() // la coma de miles no se adivina (precedente 8-dic)
  expect(conLaNota(1096.84, '')).toEqual({ entra: 1096.84 })
  expect(conLaNota(1096.84, '  ')).toEqual({ entra: 1096.84 })
  for (const mala of ['0', '-1', '1.2345', 'abc']) expect(conLaNota(10, mala)).toBeNull()
})
