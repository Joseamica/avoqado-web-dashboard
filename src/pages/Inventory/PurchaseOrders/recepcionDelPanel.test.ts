import { beforeEach, expect, it, vi } from 'vitest'
import {
  anotarEnvio,
  cantidadQueLlego,
  desenlaceDe,
  envioEnDuda,
  faltaPorRecibir,
  mandando,
  soltarEnvio,
  subtotalesPartidos,
} from './recepcionDelPanel'

// `src/test/setup.ts` deja `localStorage` como vi.fn() vacíos (y `mockReset` los limpia): aquí se les da un almacén real, porque
// la recepción en duda vive ahí (hz:b269897f:D1, Codex r11 #2).
const almacen = new Map<string, string>()
beforeEach(() => {
  almacen.clear()
  vi.mocked(localStorage.getItem).mockImplementation((k: string) => almacen.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k: string, v: string) => void almacen.set(k, String(v)))
  vi.mocked(localStorage.removeItem).mockImplementation((k: string) => void almacen.delete(k))
  vi.mocked(localStorage.clear).mockImplementation(() => almacen.clear())
})

const error = (status?: number, code?: string) => ({
  ok: false as const,
  error: status ? { response: { status, data: { code, message: 'texto del servidor' } } } : new Error('red'),
})

it('cantidadQueLlego: mayor que 0 y a lo más 3 decimales (Codex r3 #2)', () => {
  expect(cantidadQueLlego('1.5')).toBe(1.5)
  expect(cantidadQueLlego(' 2,25 ')).toBe(2.25)
  expect(cantidadQueLlego('0.001')).toBe(0.001)
  for (const malo of ['0', '0.000', '-1', '0.0004', '1e3', 'abc', '', '1.2.3']) expect(cantidadQueLlego(malo)).toBeNull()
})

it('faltaPorRecibir sin ruido del flotante', () => {
  expect(faltaPorRecibir(1.7, 0.6)).toBe(1.1)
  expect(faltaPorRecibir(3, 5)).toBe(0)
})

it('desenlaceDe: sólo un success:true es GUARDADO; sin respuesta, 5xx, 408 y 429 son DUDA', () => {
  expect(desenlaceDe({ ok: true, data: { success: true } }, false)).toBe('GUARDADO')
  expect(desenlaceDe({ ok: true, data: '<html>' }, false)).toBe('DUDA')
  for (const s of [undefined, 500, 502, 408, 429]) expect(desenlaceDe(error(s), false)).toBe('DUDA')
})

it('desenlaceDe: un 4xx es RECHAZADO; tras una duda, sólo 401/403 siguen en duda', () => {
  expect(desenlaceDe(error(400), false)).toBe('RECHAZADO')
  expect(desenlaceDe(error(401), false)).toBe('RECHAZADO')
  expect(desenlaceDe(error(400), true)).toBe('RECHAZADO')
  expect(desenlaceDe(error(404), true)).toBe('RECHAZADO')
  expect(desenlaceDe(error(409, 'RECEIVE_KEY_REUSED'), true)).toBe('RECHAZADO')
  expect(desenlaceDe(error(401), true)).toBe('DUDA')
  expect(desenlaceDe(error(403), true)).toBe('DUDA')
})

it('desenlaceDe: tras una duda, un 4xx sin el cuerpo del servidor (HTML de un intermediario) sigue en duda (Codex r5 #3)', () => {
  const html = { response: { status: 404, data: '<html>Not Found</html>' } }
  expect(desenlaceDe({ ok: false, error: html }, true)).toBe('DUDA')
  expect(desenlaceDe({ ok: false, error: html }, false)).toBe('RECHAZADO')
})

it('🔴 si la pestaña no deja guardar, anotarEnvio contesta false y no queda nada guardado (hz:b269897f:D1, Codex r6 #2)', () => {
  vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
    throw new Error('QuotaExceededError')
  })
  expect(anotarEnvio('v:po-lleno', { llave: 'k-1', items: [{ itemId: 'b', receivedQuantity: 4 }] })).toBe(false)
  expect(envioEnDuda('v:po-lleno')).toBeUndefined()
  expect(anotarEnvio('v:po-lleno', { llave: 'k-2', items: [{ itemId: 'b', receivedQuantity: 4 }] })).toBe(true)
  soltarEnvio('v:po-lleno', 'k-2')
  expect(envioEnDuda('v:po-lleno')).toBeUndefined()
})

it('soltarEnvio sólo suelta el envío de ESA llave: la respuesta vieja de K1 no borra el K2 guardado después (Codex r5 #2, hz:b269897f:D1)', () => {
  const k2 = { llave: 'k-2', items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] }
  anotarEnvio('v:po', { llave: 'k-1', items: [{ itemId: 'b', receivedQuantity: 4, quantityReceivedBefore: 0 }] })
  anotarEnvio('v:po', k2)
  soltarEnvio('v:po', 'k-1')
  expect(envioEnDuda('v:po')).toEqual(k2)
  soltarEnvio('v:po', 'k-2')
  expect(envioEnDuda('v:po')).toBeUndefined()
})

it('subtotalesPartidos: lo recibido = cantidad × precio y lo que falta = el resto, para que sumen el renglón (hz:ca369b5a:D2)', () => {
  expect(subtotalesPartidos(300, 30, 5)).toEqual({ recibido: 150, falta: 150 })
  expect(subtotalesPartidos(100, 33.333333, 1)).toEqual({ recibido: 33.33, falta: 66.67 })
  // 1 × 1.005 da 100.49999… centavos en flotante; se redondea como el servidor (mitad hacia arriba).
  expect(subtotalesPartidos(2.01, 1.005, 1)).toEqual({ recibido: 1.01, falta: 1 })
})

it('🔴 el envío que esta pestaña está mandando no cuenta como duda; al terminar sin respuesta, sí (Codex r7 #2 y #9, r8 #2)', async () => {
  const orden = 'v:po-viaja'
  expect(anotarEnvio(orden, { llave: 'k-viaja', items: [{ itemId: 'b', receivedQuantity: 4 }] })).toBe(true)
  let pierde!: () => void
  const viaje = mandando('k-viaja', () => new Promise<void>((_, rechazar) => (pierde = () => rechazar(new Error('sin respuesta')))))
  expect(envioEnDuda(orden)).toBeUndefined()
  pierde()
  await viaje.catch(() => undefined)
  expect(envioEnDuda(orden)).toMatchObject({ llave: 'k-viaja' })
  soltarEnvio(orden, 'k-viaja')
  expect(envioEnDuda(orden)).toBeUndefined()
})

// Codex r8 #1: la pestaña se recarga mientras «Guardar» viaja. La página nueva no lo está mandando, así que es duda y sólo ofrece
// «Repetir» (como `develop`); antes quedaba guardado como «todavía viaja» y dejaba capturar otra vez las mismas cajas.
it('🔴 tras recargar la pestaña, el envío que viajaba es duda (Codex r8 #1)', () => {
  localStorage.setItem(
    'avoqado:recepcion-en-duda:v:po-recarga',
    JSON.stringify({ llave: 'k-recarga', enDuda: false, items: [{ itemId: 'b', receivedQuantity: 2, quantityReceivedBefore: 0 }] }),
  )
  expect(envioEnDuda('v:po-recarga')).toMatchObject({ llave: 'k-recarga' })
  soltarEnvio('v:po-recarga', 'k-recarga')
})

it('un envío guardado por la versión anterior (sin la marca) cuenta como duda', () => {
  localStorage.setItem('avoqado:recepcion-en-duda:v:po-viejo', JSON.stringify({ llave: 'k-viejo', items: [] }))
  expect(envioEnDuda('v:po-viejo')).toMatchObject({ llave: 'k-viejo' })
  soltarEnvio('v:po-viejo', 'k-viejo')
})
