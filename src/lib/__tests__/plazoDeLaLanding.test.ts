import { beforeEach, describe, expect, it } from 'vitest'

import { capturarPlazoDeLaLanding, leerPlazoDeLaLanding } from '../plazoDeLaLanding'

// El `localStorage` del setup es un simulacro vacío: aquí se usa uno de verdad.
const almacen = new Map<string, string>()
beforeEach(() => {
  almacen.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    },
  })
})

describe('plazo que la persona eligió en la página de precios', () => {
  it('«?pago=mensual» se recuerda 24 h; sin él o con otro valor, anual', () => {
    const ahora = 1_000_000_000_000
    expect(leerPlazoDeLaLanding(ahora)).toBe('annual')
    capturarPlazoDeLaLanding('?pago=otro', ahora)
    expect(leerPlazoDeLaLanding(ahora)).toBe('annual')
    capturarPlazoDeLaLanding('?giro=retail&pago=mensual', ahora)
    expect(leerPlazoDeLaLanding(ahora + 1000)).toBe('monthly')
    expect(leerPlazoDeLaLanding(ahora + 86_400_000)).toBe('annual')
  })

  it('«?pago=anual» borra un «mensual» anterior', () => {
    capturarPlazoDeLaLanding('?pago=mensual', 1)
    capturarPlazoDeLaLanding('?pago=anual', 2)
    expect(leerPlazoDeLaLanding(3)).toBe('annual')
  })

  it('si el navegador no deja guardar ni leer, no frena: anual', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('bloqueado')
      },
    })
    expect(() => capturarPlazoDeLaLanding('?pago=mensual', 1)).not.toThrow()
    expect(leerPlazoDeLaLanding(2)).toBe('annual')
  })
})
