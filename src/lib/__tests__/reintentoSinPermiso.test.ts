import { describe, expect, it } from 'vitest'
import { reintentarSalvoSinPermiso, reintentarSalvoSinPermisoNiPlazo } from '../reintentoSinPermiso'

describe('reintentarSalvoSinPermiso', () => {
  it('🔴 un 403 o un 401 no se reintenta nunca', () => {
    expect(reintentarSalvoSinPermiso(0, { response: { status: 403 } })).toBe(false)
    expect(reintentarSalvoSinPermiso(0, { response: { status: 401 } })).toBe(false)
  })
  it('cualquier otro fallo conserva los 3 reintentos de siempre', () => {
    expect(reintentarSalvoSinPermiso(0, { response: { status: 500 } })).toBe(true)
    expect(reintentarSalvoSinPermiso(2, new Error('red'))).toBe(true)
    expect(reintentarSalvoSinPermiso(3, new Error('red'))).toBe(false)
  })
})

describe('reintentarSalvoSinPermisoNiPlazo', () => {
  it('una lectura que agotó su límite no se repite sola (Codex r16 #7)', () => {
    expect(reintentarSalvoSinPermisoNiPlazo(0, { code: 'ECONNABORTED', message: 'timeout of 30000ms exceeded' })).toBe(false)
    expect(reintentarSalvoSinPermisoNiPlazo(0, { response: { status: 403 } })).toBe(false)
    expect(reintentarSalvoSinPermisoNiPlazo(0, { code: 'ERR_NETWORK' })).toBe(true)
  })
})
