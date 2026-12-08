import { describe, expect, it } from 'vitest'
import { esRespuestaDudosa } from '../respuestaDudosa'

// hz:ea4f509b:D2 (r13): sin respuesta, sin tiempo, un 5xx o un 429 no dicen si el cambio quedó; un 4xx sí es la respuesta del SERVIDOR.
describe('esRespuestaDudosa', () => {
  it.each([
    ['sin red', { message: 'Network Error' }],
    ['se acabó el plazo', { code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' }],
    ['el SERVIDOR falló', { response: { status: 503 } }],
    ['demasiadas peticiones', { response: { status: 429 } }],
  ])('🔴 %s: dudosa', (_, error) => expect(esRespuestaDudosa(error)).toBe(true))

  it.each([
    ['409', { response: { status: 409, data: { code: 'RESERVATION_CHANGED' } } }],
    ['422', { response: { status: 422 } }],
    ['respuesta sin status', { response: { data: { message: 'Ese lugar ya está ocupado.' } } }],
  ])('%s: la respuesta del SERVIDOR manda', (_, error) => expect(esRespuestaDudosa(error)).toBe(false))
})
