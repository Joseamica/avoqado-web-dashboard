import { describe, expect, it } from 'vitest'

import { bloqueoNecesitaActualizar, muestraBloqueoDePantalla, SCREEN_LOCK_MIN_VERSION } from '../screenLock'

describe('bloqueo de pantalla con PIN — qué aparatos y qué versión', () => {
  it('sólo el POS de ANDROID y el de WINDOWS lo traen; iOS y la TPV no', () => {
    expect(muestraBloqueoDePantalla('POS_ANDROID')).toBe(true)
    expect(muestraBloqueoDePantalla('POS_DESKTOP')).toBe(true)
    expect(muestraBloqueoDePantalla('POS_IOS')).toBe(false)
    expect(muestraBloqueoDePantalla('TPV_ANDROID')).toBe(false)
    expect(muestraBloqueoDePantalla(undefined)).toBe(false)
  })

  it('ANDROID y WINDOWS («-escritorio») se comparan cada uno con su propio mínimo, por partes', () => {
    const minimos = { android: '2.25.65', windows: '2.25.70' }
    const android = (version: string | null) => bloqueoNecesitaActualizar({ type: 'POS_ANDROID', version }, minimos)
    const windows = (version: string, type = 'POS_ANDROID') => bloqueoNecesitaActualizar({ type, version }, minimos)

    expect(android('2.25.65')).toBe(false)
    expect(android('2.26.0')).toBe(false)
    expect(android('2.25.64')).toBe(true)
    expect(android('2.9.99')).toBe(true) // por partes, no como texto

    // La app de WINDOWS se reconoce por «-escritorio» aunque su ficha diga POS_ANDROID.
    expect(windows('2.25.67-escritorio')).toBe(true)
    expect(windows('2.25.70-escritorio')).toBe(false)
    expect(windows('2.25.67-escritorio', 'POS_DESKTOP')).toBe(true)
    expect(windows('2.25.71-escritorio', 'POS_DESKTOP')).toBe(false)
  })

  it('sin versión publicada que lo traiga, todo aparato ve que necesita actualizar', () => {
    const nada = { android: null, windows: null }
    expect(bloqueoNecesitaActualizar({ type: 'POS_ANDROID', version: '9.9.9' }, nada)).toBe(true)
    expect(bloqueoNecesitaActualizar({ type: 'POS_DESKTOP', version: '9.9.9-escritorio' }, nada)).toBe(true)
  })

  it('el bloqueo sale en la 2.25.67 de ANDROID (la 2.25.65 y la 2.25.66 salieron sin él), y WINDOWS («-escritorio») lleva el mismo número', () => {
    expect(SCREEN_LOCK_MIN_VERSION).toEqual({ android: '2.25.67', windows: '2.25.67' })
    const avisa = (type: string, version: string) => bloqueoNecesitaActualizar({ type, version })

    expect(avisa('POS_ANDROID', '2.25.65')).toBe(true)
    expect(avisa('POS_ANDROID', '2.25.67')).toBe(false)
    expect(avisa('POS_ANDROID', '2.25.67-dev')).toBe(false)
    expect(avisa('POS_ANDROID', '2.26.0')).toBe(false)
    expect(avisa('POS_DESKTOP', '2.25.65-escritorio')).toBe(true)
    expect(avisa('POS_DESKTOP', '2.25.67-escritorio')).toBe(false)
    expect(avisa('POS_ANDROID', '2.25.67-escritorio')).toBe(false)
  })

  it('si el aparato no reporta versión no se le pide actualizar: no se sabe', () => {
    for (const version of [null, undefined, '', '  ']) {
      expect(bloqueoNecesitaActualizar({ type: 'POS_ANDROID', version })).toBe(false)
      expect(bloqueoNecesitaActualizar({ type: 'POS_DESKTOP', version })).toBe(false)
    }
  })
})
