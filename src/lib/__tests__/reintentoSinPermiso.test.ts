import { describe, expect, it } from 'vitest'
import { reintentarSalvoPlazo, reintentarSalvoSinPermiso } from '../reintentoSinPermiso'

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

describe('reintentarSalvoPlazo (D25: los reintentos de «Roles y permisos» los hace TanStack)', () => {
  it('un fallo rápido se reintenta 2 veces; un plazo agotado y un «sin permiso», nunca', () => {
    expect(reintentarSalvoPlazo(0, { response: { status: 503 } })).toBe(true)
    expect(reintentarSalvoPlazo(1, { code: 'ERR_NETWORK' })).toBe(true)
    expect(reintentarSalvoPlazo(2, { response: { status: 503 } })).toBe(false)
    expect(reintentarSalvoPlazo(0, { code: 'ECONNABORTED' })).toBe(false)
    expect(reintentarSalvoPlazo(0, { response: { status: 403 } })).toBe(false)
  })
})
