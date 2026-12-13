import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { esFolioDeOtraOperacion, llaveNueva, useCandado, useLlaveDeLaVentana } from '../llaveDeEnvio'

/** D1 (founder 13-nov: «A, una ventana = un folio»). */
describe('la llave de una ventana (D1, opción A)', () => {
  it('se queda igual mientras la ventana siga abierta', () => {
    const { result, rerender } = renderHook(({ abierta }) => useLlaveDeLaVentana(abierta), { initialProps: { abierta: true } })
    const primera = result.current.llave
    rerender({ abierta: true })
    rerender({ abierta: true })
    expect(result.current.llave).toBe(primera)
  })

  it('cerrar y volver a abrir estrena llave', () => {
    const { result, rerender } = renderHook(({ abierta }) => useLlaveDeLaVentana(abierta), { initialProps: { abierta: true } })
    const primera = result.current.llave
    rerender({ abierta: false })
    rerender({ abierta: true })
    expect(result.current.llave).not.toBe(primera)
  })

  it('«estrenar» (tras un éxito confirmado) cambia la llave sin cerrar', () => {
    const { result } = renderHook(() => useLlaveDeLaVentana(true))
    const primera = result.current.llave
    act(() => result.current.estrenar())
    expect(result.current.llave).not.toBe(primera)
  })

  it('la llave cabe en lo que acepta el servidor', () => {
    expect(llaveNueva()).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })

  // hz:ea4f509b:D2 (Codex r12 #8): por HTTP desde otro aparato (Vite en la red local) el navegador no da `randomUUID`; la llave sale
  // igual de `getRandomValues`, que sí está, y nunca truena (antes el botón se quedaba sin responder).
  it('🔴 sin `crypto.randomUUID` la llave sale igual, distinta cada vez', () => {
    const original = crypto.randomUUID
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
    try {
      const [a, b] = [llaveNueva(), llaveNueva()]
      expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
      expect(b).not.toBe(a)
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true })
    }
  })
})

describe('el candado del doble clic', () => {
  it('🔴 dos llamadas en el mismo instante: sólo corre la primera; al terminar se puede otra vez', async () => {
    const { result } = renderHook(() => useCandado())
    let corridas = 0
    let soltar: () => void = () => {}
    const trabajo = () =>
      new Promise<void>(r => {
        corridas += 1
        soltar = r
      })
    const primera = result.current(trabajo)
    const segunda = result.current(trabajo)
    expect(await segunda).toBeUndefined()
    soltar()
    await primera
    expect(corridas).toBe(1)
    const tercera = result.current(trabajo)
    soltar()
    await tercera
    expect(corridas).toBe(2)
  })

  // hz:4f44541a:D8: si la respuesta llega antes del segundo clic de un doble clic (o del segundo toque en una tableta), ese clic
  // mandaba otra vez lo mismo mientras la ventana se cerraba o el asistente revisaba el destino.
  it('🔴 con «retenerMs» sigue cerrado ese rato después de terminar bien', async () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(() => useCandado(500))
      let corridas = 0
      const trabajo = async () => {
        corridas += 1
      }
      await result.current(trabajo)
      expect(await result.current(trabajo)).toBeUndefined()
      await vi.advanceTimersByTimeAsync(499)
      expect(await result.current(trabajo)).toBeUndefined()
      expect(corridas).toBe(1)
      await vi.advanceTimersByTimeAsync(1)
      await result.current(trabajo)
      expect(corridas).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('🔴 con «retenerMs», si el trabajo falla se abre al momento (la persona quiere volver a intentar)', async () => {
    const { result } = renderHook(() => useCandado(500))
    let corridas = 0
    const falla = async () => {
      corridas += 1
      throw new Error('falló')
    }
    await expect(result.current(falla)).rejects.toThrow('falló')
    await expect(result.current(falla)).rejects.toThrow('falló')
    expect(corridas).toBe(2)
  })
})

describe('«ese folio ya es de otra operación»', () => {
  it('reconoce el 409 IDEMPOTENCY_KEY_REUSED del servidor y nada más', () => {
    expect(esFolioDeOtraOperacion({ response: { status: 409, data: { code: 'IDEMPOTENCY_KEY_REUSED' } } })).toBe(true)
    expect(esFolioDeOtraOperacion({ response: { status: 409, data: { code: 'OTRA_COSA' } } })).toBe(false)
    expect(esFolioDeOtraOperacion({ code: 'ERR_NETWORK' })).toBe(false)
  })
})
