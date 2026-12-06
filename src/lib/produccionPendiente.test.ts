import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  agregarPendiente,
  fotoDePendientes,
  leerPendientes,
  marcarEnVuelo,
  pendientesSinConfirmar,
  nuevaClaveDeProduccion,
  quitarPendiente,
  quitaElPendiente,
  type PendienteDeProduccion,
} from './produccionPendiente'

/**
 * hz:ddfcd1d0:D4 · «Registrar producción» en el DASHBOARD (Codex r4 #3 y #4): cada registro que no se confirmó se guarda por
 * SU clave, nunca se pisa con el de otra pestaña, y sólo lo quita su propia respuesta.
 */
const p = (clave: string, cantidad = 40): PendienteDeProduccion => ({
  clave,
  hora: '2026-12-06T16:42:00.000Z',
  items: [{ rawMaterialId: 'c-concha', name: 'Concha horneada', unit: 'PIECE', quantity: cantidad }],
})

// `src/test/setup.ts` deja localStorage como funciones vacías: aquí guarda de verdad, en memoria.
const memoria = new Map<string, string>()
beforeEach(() => {
  memoria.clear()
  vi.mocked(localStorage.getItem).mockImplementation(k => memoria.get(k) ?? null)
  vi.mocked(localStorage.setItem).mockImplementation((k, v) => void memoria.set(k, String(v)))
  vi.mocked(localStorage.removeItem).mockImplementation(k => void memoria.delete(k))
})

describe('pendientes de producción por clave', () => {
  it('dos registros en duda (otra pestaña) se conservan los dos', () => {
    agregarPendiente('v1', p('prod-a'))
    agregarPendiente('v1', p('prod-b', 12))
    expect(leerPendientes('v1').map(x => x.clave)).toEqual(['prod-a', 'prod-b'])
  })

  it('la respuesta de una clave quita sólo la suya', () => {
    agregarPendiente('v1', p('prod-a'))
    agregarPendiente('v1', p('prod-b'))
    quitarPendiente('v1', 'prod-a')
    expect(leerPendientes('v1').map(x => x.clave)).toEqual(['prod-b'])
  })

  it('cada sucursal tiene los suyos', () => {
    agregarPendiente('v1', p('prod-a'))
    expect(leerPendientes('v2')).toEqual([])
  })

  it('reenviar la misma clave no la duplica', () => {
    agregarPendiente('v1', p('prod-a'))
    agregarPendiente('v1', p('prod-a'))
    expect(leerPendientes('v1')).toHaveLength(1)
  })

  it('un valor roto en el navegador se lee como «sin pendientes»', () => {
    memoria.set('produccion-en-duda:v1', '{roto')
    expect(leerPendientes('v1')).toEqual([])
  })

  it('lo que va en camino no se avisa como «sin confirmar»; al terminar sin respuesta, sí', () => {
    agregarPendiente('v1', p('prod-a'))
    marcarEnVuelo('prod-a', true)
    expect(pendientesSinConfirmar(fotoDePendientes('v1'))).toEqual([])
    marcarEnVuelo('prod-a', false)
    expect(pendientesSinConfirmar(fotoDePendientes('v1')).map(x => x.clave)).toEqual(['prod-a'])
  })

  it('la clave nueva cumple el formato del SERVIDOR', () => {
    expect(nuevaClaveDeProduccion()).toMatch(/^[A-Za-z0-9_-]{8,100}$/)
    expect(nuevaClaveDeProduccion()).not.toBe(nuevaClaveDeProduccion())
  })
})

describe('¿la respuesta prueba que no se aplicó?', () => {
  const err = (status?: number) => (status ? { response: { status } } : { message: 'Network Error' })
  it.each([400, 404, 409, 422])('%i: sí, se quita', status => expect(quitaElPendiente(err(status))).toBe(true))
  it.each([401, 403, 408, 429, 500, 502, 503])('%i: no se sabe, se queda', status => expect(quitaElPendiente(err(status))).toBe(false))
  it('sin respuesta (red): se queda', () => expect(quitaElPendiente(err())).toBe(false))
})
