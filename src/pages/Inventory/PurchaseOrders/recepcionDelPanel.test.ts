import { expect, it } from 'vitest'
import { cantidadQueLlego, desenlaceDe, faltaPorRecibir, subtotalesPartidos } from './recepcionDelPanel'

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
