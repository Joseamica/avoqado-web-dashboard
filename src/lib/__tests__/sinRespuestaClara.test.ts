import { expect, it } from 'vitest'
import { noSeSabeSiEntro } from '../sinRespuestaClara'

const contesto = (status: number, data: object, headers: object = {}) => ({ response: { status, data, headers } })
const DEL_SERVIDOR = { 'x-envio-unico': '1' }

// Codex un envío r4 #1: un 500, o un 504 con código, se tomaba como respuesta del SERVIDOR; al volver a guardar se repetían las existencias.
it.each([
  ['sin respuesta', new Error('Network Error'), true],
  ['el panel preguntó y no se pudo saber', contesto(503, { code: 'GUARDADO_SIN_SABER', message: 'x' }), true],
  ['un intermediario, 504 con código', contesto(504, { code: 'ETIMEDOUT', message: 'x' }), true],
  ['un intermediario, 500 con mensaje', contesto(500, { message: 'x' }), true],
  ['un intermediario, 403 sin mensaje', contesto(403, {}), true],
  ['el SERVIDOR falló y lo deshizo', contesto(500, { message: 'x' }, DEL_SERVIDOR), false],
  ['el SERVIDOR no pudo ver la sesión', contesto(503, { error: 'ServiceUnavailable', message: 'x' }, DEL_SERVIDOR), false],
  ['el panel preguntó y no llegó', contesto(424, { code: 'GUARDADO_NO_LLEGO', message: 'x' }), false],
  ['un rechazo', contesto(409, { code: 'PRODUCT_CHANGED', message: 'x' }), false],
])('🔴 ¿no se sabe si entró? %s → %#', (_caso, error, noSeSabe) => {
  expect(noSeSabeSiEntro(error)).toBe(noSeSabe)
})
