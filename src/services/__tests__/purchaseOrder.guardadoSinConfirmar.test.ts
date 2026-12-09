import { describe, expect, it } from 'vitest'
import { guardadoSinConfirmar } from '@/services/purchaseOrder.service'

// D51 (Codex r2 #6): «No se pudo confirmar si se guardó» cuando no se sabe si el SERVIDOR guardó. Un 502/503/504 lo pone el
// intermediario (Cloudflare, Render) y puede llegar después de que el SERVIDOR ya guardó: tampoco se sabe.
describe('guardadoSinConfirmar', () => {
  it('sin respuesta (red caída o tiempo agotado) no se sabe si guardó', () => {
    expect(guardadoSinConfirmar({ code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true)
    expect(guardadoSinConfirmar({ code: 'ECONNABORTED' })).toBe(true)
  })

  it('🔴 un 502, 503 o 504 del intermediario tampoco dice si guardó', () => {
    for (const status of [408, 500, 501, 502, 503, 504]) expect(guardadoSinConfirmar({ response: { status } })).toBe(true)
  })

  it('una respuesta del SERVIDOR sí dice que no guardó (400, 409, 500)', () => {
    for (const status of [400, 409]) expect(guardadoSinConfirmar({ response: { status } })).toBe(false)
    expect(guardadoSinConfirmar(null)).toBe(true)
  })
})
