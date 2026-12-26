// ft-graves, D-D1: reglas de la clave de una operación que crea algo. La clave es de la OPERACIÓN, no del clic.
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { olvidarPendientes, quedoEnDuda, quedoPendiente, recordarClave, useEnvioUnico, type Paso } from '../envioUnico'

const sinRespuesta = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' })
const conEstado = (status: number) => Object.assign(new Error(`status ${status}`), { response: { status, data: {} } })

const montar = () => renderHook(() => useEnvioUnico()).result
/** Corre la operación y anota la clave de cada paso; `falla` decide qué lanza cada paso. */
const correr = async (
  envio: ReturnType<typeof montar>,
  huella: string,
  pasos: string[],
  falla: (paso: string) => unknown = () => null,
) => {
  const claves: Record<string, string> = {}
  await act(async () => {
    await envio.current
      .enviar(huella, async (paso: Paso) => {
        for (const nombre of pasos) {
          await paso(nombre, async clave => {
            claves[nombre] = clave
            const error = falla(nombre)
            if (error) throw error
          })
        }
      })
      .catch(() => {})
  })
  return claves
}

beforeEach(() => olvidarPendientes())

describe('useEnvioUnico', () => {
  it('dos envíos en el mismo instante corren la operación UNA vez', async () => {
    const envio = montar()
    let veces = 0
    await act(async () => {
      const a = envio.current.enviar('h', async () => {
        veces++
      })
      const b = envio.current.enviar('h', async () => {
        veces++
      })
      await Promise.all([a, b])
    })
    expect(veces).toBe(1)
  })

  it('sin respuesta, el siguiente intento con el MISMO cuerpo manda la MISMA clave', async () => {
    const envio = montar()
    const primero = await correr(envio, 'h', ['esquema'], () => sinRespuesta())
    const segundo = await correr(envio, 'h', ['esquema'])
    expect(segundo.esquema).toBe(primero.esquema)
  })

  it('un 5xx también deja la operación en duda: misma clave', async () => {
    const envio = montar()
    const primero = await correr(envio, 'h', ['esquema'], () => conEstado(502))
    const segundo = await correr(envio, 'h', ['esquema'])
    expect(segundo.esquema).toBe(primero.esquema)
  })

  it('tras un 4xx (definitivo) el siguiente intento lleva clave nueva', async () => {
    const envio = montar()
    const primero = await correr(envio, 'h', ['esquema'], () => conEstado(400))
    const segundo = await correr(envio, 'h', ['esquema'])
    expect(segundo.esquema).not.toBe(primero.esquema)
  })

  // hz:5b427945:D1, Codex código r1 #2: guardó, contestó 502, un 403 intermedio soltaba la clave y el siguiente intento guardaba otra vez.
  it.each([
    ['por default, el 4xx la suelta', undefined, false],
    ['con `laDudaManda`, se conserva hasta el éxito', { laDudaManda: true }, true],
  ])('en duda y luego un 4xx: %s', async (_caso, opciones, esLaMisma) => {
    const envio = renderHook(() => useEnvioUnico(opciones)).result
    const primero = await correr(envio, 'h', ['ajuste'], () => conEstado(502))
    const rechazado = await correr(envio, 'h', ['ajuste'], () => conEstado(403))
    const tercero = await correr(envio, 'h', ['ajuste'])
    expect(rechazado.ajuste).toBe(primero.ajuste)
    expect(tercero.ajuste === primero.ajuste).toBe(esLaMisma)
    expect((await correr(envio, 'h', ['ajuste'])).ajuste).not.toBe(tercero.ajuste)
  })

  it('con `laDudaManda`, un 4xx sin duda antes sigue siendo definitivo', async () => {
    const envio = renderHook(() => useEnvioUnico({ laDudaManda: true })).result
    const primero = await correr(envio, 'h', ['ajuste'], () => conEstado(400))
    expect((await correr(envio, 'h', ['ajuste'])).ajuste).not.toBe(primero.ajuste)
  })

  // Codex código r2: axios repite solo el error de red y esconde el primero; aquí sólo llega el rechazo del segundo.
  it('con `laDudaManda`, un 4xx que contestó el reintento automático de axios deja la operación en duda', async () => {
    const envio = renderHook(() => useEnvioUnico({ laDudaManda: true })).result
    const primero = await correr(envio, 'h', ['ajuste'], () => Object.assign(conEstado(403), { config: { _retry: true } }))
    expect(quedoPendiente('h')).toBe(true)
    expect((await correr(envio, 'h', ['ajuste'])).ajuste).toBe(primero.ajuste)
    expect(quedoPendiente('h')).toBe(false)
  })

  it('con `laDudaManda`, un 409 «en curso» seguido de un 4xx también queda en duda', async () => {
    vi.useFakeTimers()
    try {
      const envio = renderHook(() => useEnvioUnico({ laDudaManda: true })).result
      const enCurso = Object.assign(new Error('409'), { response: { status: 409, data: { error: 'IDEMPOTENCY_IN_FLIGHT' } } })
      const claves: string[] = []
      await act(async () => {
        const p = envio.current
          .enviar('h', paso => paso('ajuste', async clave => Promise.reject(claves.push(clave) === 1 ? enCurso : conEstado(403))))
          .catch(() => {})
        await vi.advanceTimersByTimeAsync(5000)
        await p
      })
      vi.useRealTimers()
      expect((await correr(envio, 'h', ['ajuste'])).ajuste).toBe(claves[0])
    } finally {
      vi.useRealTimers()
    }
  })

  it('tras un éxito, otro intento con lo mismo es otra operación: clave nueva', async () => {
    const envio = montar()
    const primero = await correr(envio, 'h', ['esquema'])
    const segundo = await correr(envio, 'h', ['esquema'])
    expect(segundo.esquema).not.toBe(primero.esquema)
  })

  it('si el cuerpo cambió, clave nueva aunque el intento anterior quedara en duda', async () => {
    const envio = montar()
    const primero = await correr(envio, 'h1', ['esquema'], () => sinRespuesta())
    const segundo = await correr(envio, 'h2', ['esquema'])
    expect(segundo.esquema).not.toBe(primero.esquema)
  })

  it('en varios pasos, lo ya creado conserva su clave y el paso con 4xx lleva una nueva', async () => {
    const envio = montar()
    const primero = await correr(envio, 'h', ['esquema', 'excepcion'], p => (p === 'excepcion' ? conEstado(400) : null))
    const segundo = await correr(envio, 'h', ['esquema', 'excepcion'])
    expect(segundo.esquema).toBe(primero.esquema)
    expect(segundo.excepcion).not.toBe(primero.excepcion)
  })

  it('cerrar y volver a abrir (otro componente) con el mismo cuerpo en duda reusa la clave', async () => {
    const primero = await correr(montar(), 'h', ['esquema'], () => sinRespuesta())
    const segundo = await correr(montar(), 'h', ['esquema'])
    expect(segundo.esquema).toBe(primero.esquema)
  })

  describe('409 IDEMPOTENCY_IN_FLIGHT (el primer intento sigue en curso en el servidor)', () => {
    const enCurso = () =>
      Object.assign(new Error('409'), { response: { status: 409, data: { error: 'IDEMPOTENCY_IN_FLIGHT', message: 'en curso' } } })

    it('🔴 reintenta solo, con la MISMA clave, hasta que el servidor contesta', async () => {
      vi.useFakeTimers()
      try {
        const envio = montar()
        const claves: string[] = []
        let veces = 0
        let resultado: unknown
        await act(async () => {
          const p = envio.current.enviar('h', paso =>
            paso('esquema', async clave => {
              claves.push(clave)
              if (veces++ < 2) throw enCurso()
              return 'creado'
            }),
          )
          await vi.advanceTimersByTimeAsync(5000)
          resultado = await p
        })
        expect(resultado).toBe('creado')
        expect(claves).toHaveLength(3)
        expect(new Set(claves).size).toBe(1)
      } finally {
        vi.useRealTimers()
      }
    })

    it('🔴 si sigue en curso tras los reintentos, queda en duda: el siguiente intento usa la misma clave', async () => {
      vi.useFakeTimers()
      try {
        const envio = montar()
        const claves: string[] = []
        await act(async () => {
          const p = envio.current
            .enviar('h', paso => paso('esquema', async clave => (claves.push(clave), Promise.reject(enCurso()))))
            .catch(() => {})
          await vi.advanceTimersByTimeAsync(20000)
          await p
        })
        vi.useRealTimers()
        const despues = await correr(envio, 'h', ['esquema'])
        expect(new Set([...claves, despues.esquema]).size).toBe(1)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it('recordarClave (tarjetas de regalo, tras recargar la página): el siguiente envío con esa huella y ese paso usa la clave devuelta', async () => {
    recordarClave('h', 'esquema', 'clave-de-antes-de-recargar')
    const claves = await correr(montar(), 'h', ['esquema', 'niveles'])
    expect(claves.esquema).toBe('clave-de-antes-de-recargar')
    expect(claves.niveles).not.toBe('clave-de-antes-de-recargar')
  })

  it('una operación en duda no se olvida aunque después haya cien rechazos de otras', async () => {
    const envio = renderHook(() => useEnvioUnico({ laDudaManda: true })).result
    const intentar = (huella: string, error: unknown) =>
      act(async () => void (await envio.current.enviar(huella, paso => paso('ajuste', () => Promise.reject(error))).catch(() => {})))
    await intentar('en duda', sinRespuesta())
    for (let i = 0; i < 100; i++) await intentar(`rechazada ${i}`, conEstado(400))
    expect(quedoPendiente('en duda')).toBe(true)
  })

  it('quedoEnDuda: sin respuesta o 5xx sí; 4xx no', () => {
    expect(quedoEnDuda(sinRespuesta())).toBe(true)
    expect(quedoEnDuda(conEstado(503))).toBe(true)
    expect(quedoEnDuda(conEstado(409))).toBe(false)
    expect(quedoEnDuda(conEstado(400))).toBe(false)
  })
})
