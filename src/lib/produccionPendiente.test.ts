import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  confirmaElRegistro,
  estaEnCamino,
  guardarPendiente,
  leerPendientes,
  nuevaClaveDeProduccion,
  proximoVencimiento,
  quitaElPendiente,
  quitarPendiente,
  terminarEnvio,
  VENTANA_DE_ENVIO_MS,
  type PendienteDeProduccion,
} from './produccionPendiente'

/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en el DASHBOARD: cada registro que no se confirmó vive en SU llave del navegador (Codex
 * código r1 #2), todas las pestañas ven cuál va en camino (#3), y sólo un comprobante o un rechazo identificado lo quitan (#4).
 */
const p = (clave: string, cantidad = 40, extra: Partial<PendienteDeProduccion> = {}): PendienteDeProduccion => ({
  clave,
  hora: '2026-12-06T16:42:00.000Z',
  items: [{ rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', quantity: cantidad }],
  ...extra,
})

// `src/test/setup.ts` deja localStorage como funciones vacías: aquí guarda de verdad, en memoria (lo comparten las «pestañas»).
const memoria = new Map<string, string>()
beforeEach(() => {
  memoria.clear()
  vi.mocked(localStorage.getItem).mockImplementation(k => memoria.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void memoria.set(k, String(v)))
  vi.mocked(localStorage.removeItem).mockImplementation(k => void memoria.delete(k))
  Object.defineProperty(localStorage, 'length', { configurable: true, get: () => memoria.size })
  Object.defineProperty(localStorage, 'key', { configurable: true, value: (i: number) => [...memoria.keys()][i] ?? null })
})

describe('un registro por llave', () => {
  it('cada registro va en su propia llave: guardar uno no reescribe al otro', () => {
    guardarPendiente('v1', p('prod-a'))
    guardarPendiente('v1', p('prod-b', 12))
    expect([...memoria.keys()].sort()).toEqual(['produccion-en-duda:v1:prod-a', 'produccion-en-duda:v1:prod-b'])
  })

  it('dos pestañas a la vez: la que confirma la suya no borra la que la otra acaba de guardar (Codex código r1 #2)', () => {
    guardarPendiente('v1', p('prod-a')) // pestaña A, en camino
    guardarPendiente('v1', p('prod-b')) // pestaña B guarda la suya mientras tanto
    quitarPendiente('v1', 'prod-a') // llega la respuesta de A
    expect(leerPendientes('v1').map(x => x.clave)).toEqual(['prod-b'])
  })

  it('cada sucursal tiene los suyos, aunque un id empiece como otro', () => {
    guardarPendiente('v1', p('prod-a'))
    guardarPendiente('v10', p('prod-z'))
    expect(leerPendientes('v1').map(x => x.clave)).toEqual(['prod-a'])
    expect(leerPendientes('v2')).toEqual([])
  })

  it('reescribir la misma clave no la duplica', () => {
    guardarPendiente('v1', p('prod-a'))
    guardarPendiente('v1', p('prod-a'))
    expect(leerPendientes('v1')).toHaveLength(1)
  })

  it('un valor roto se ignora sin esconder a los demás', () => {
    memoria.set('produccion-en-duda:v1:roto', '{roto')
    guardarPendiente('v1', p('prod-a'))
    expect(leerPendientes('v1').map(x => x.clave)).toEqual(['prod-a'])
  })

  it('si el navegador no puede guardar, lanza (y entonces no se manda nada) (Codex código r1 #12)', () => {
    vi.mocked(localStorage.setItem).mockImplementation(() => {
      throw new DOMException('lleno', 'QuotaExceededError')
    })
    expect(() => guardarPendiente('v1', p('prod-a'))).toThrow()
    expect(leerPendientes('v1')).toEqual([])
  })
})

describe('en camino, visible para todas las pestañas (Codex código r1 #3)', () => {
  const ahora = Date.parse('2026-12-06T16:42:10.000Z')
  const enviado = (segundosAtras: number) => p('prod-a', 40, { enviando: new Date(ahora - segundosAtras * 1000).toISOString() })

  it('recién salido: en camino (otra pestaña, o la misma tras recargar, no dice «no se confirmó»)', () => {
    expect(estaEnCamino(enviado(5), ahora)).toBe(true)
  })

  it('pasada la ventana (la pestaña se cerró a medio envío): ya no', () => {
    expect(estaEnCamino(enviado(VENTANA_DE_ENVIO_MS / 1000 + 1), ahora)).toBe(false)
  })

  it('sin marca de envío: no se confirmó', () => {
    expect(estaEnCamino(p('prod-a'), ahora)).toBe(false)
  })

  it('terminar sin respuesta lo deja guardado, con su clave y ya sin la marca', () => {
    guardarPendiente('v1', enviado(5))
    terminarEnvio('v1', 'prod-a')
    const [v] = leerPendientes('v1')
    expect(v.clave).toBe('prod-a')
    expect(v.enviando).toBeUndefined()
  })

  it('terminar el envío de uno que ya se quitó no lo revive', () => {
    terminarEnvio('v1', 'prod-a')
    expect(leerPendientes('v1')).toEqual([])
  })

  it('avisa cuándo vence el primer envío en camino', () => {
    expect(proximoVencimiento([enviado(10), enviado(30)], ahora)).toBe(VENTANA_DE_ENVIO_MS - 30_000)
    expect(proximoVencimiento([p('prod-a')], ahora)).toBeNull()
  })
})

describe('la clave', () => {
  it('cumple el formato del SERVIDOR y no se repite', () => {
    expect(nuevaClaveDeProduccion()).toMatch(/^[A-Za-z0-9_-]{8,100}$/)
    expect(nuevaClaveDeProduccion()).not.toBe(nuevaClaveDeProduccion())
  })
})

describe('¿qué cierra la duda? (Codex código r1 #4)', () => {
  const err = (status?: number, code?: string) =>
    status ? { response: { status, data: code ? { code } : '<html>' } } : { message: 'Network Error' }

  it.each([
    [409, 'PRODUCTION_KEY_REUSED'],
    [409, 'NOT_PRODUCED_IN_HOUSE'],
    [409, 'RAW_MATERIAL_INACTIVE'],
    [404, 'RAW_MATERIAL_NOT_FOUND'],
    [400, 'PRODUCTION_COST_TOO_HIGH'],
  ])('%i %s: rechazo identificado, se quita', (status, code) => expect(quitaElPendiente(err(status, code))).toBe(true))

  it.each([
    ['404 genérico (servidor sin la ruta)', err(404)],
    ['409 con otro código', err(409, 'OTRA_COSA')],
    ['400 sin código', err(400)],
    ['401', err(401)],
    ['403 con código conocido', err(403, 'NOT_PRODUCED_IN_HOUSE')],
    ['500', err(500)],
    ['sin respuesta (red)', err()],
  ])('%s: no se sabe, se queda', (_n, e) => expect(quitaElPendiente(e)).toBe(false))

  it('un 2xx con el comprobante de la corrida la confirma; sin `runId`, no', () => {
    expect(confirmaElRegistro({ data: { data: { runId: 'crun1', replayed: false } } })).toBe(true)
    expect(confirmaElRegistro({ data: { data: {} } })).toBe(false)
    expect(confirmaElRegistro({ data: '<html>ok</html>' })).toBe(false)
    expect(confirmaElRegistro({ data: { data: { runId: '' } } })).toBe(false)
  })
})
