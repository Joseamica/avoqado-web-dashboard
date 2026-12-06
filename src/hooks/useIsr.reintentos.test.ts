import { describe, expect, it } from 'vitest'

import { reintentarIsr, repetirIsrAlVolver } from './useIsr'

// hz:7dc9092c:D18 (D18b): el dato que le falta a una sociedad no se arregla repitiendo la consulta.
const falta = { response: { status: 409, data: { code: 'FALTA_COEFICIENTE_DE_UTILIDAD' } } }
const varias = { response: { status: 409, data: { code: 'RFC_EN_VARIAS_ORGANIZACIONES' } } }

describe('useIsr · reintentos (D18b)', () => {
  it('🔴 sin coeficiente o con el RFC en varias organizaciones: sin reintentos en ráfaga, pero sí al volver el foco (Codex código r2 #7)', () => {
    expect(reintentarIsr(0, falta)).toBe(false)
    expect(reintentarIsr(0, varias)).toBe(false)
    // Si alguien lo capturó por el MCP o en otra pestaña, al volver a esta el reporte aparece solo.
    expect(repetirIsrAlVolver({ state: { error: falta } })).toBe(true)
    expect(repetirIsrAlVolver({ state: { error: varias } })).toBe(true)
  })
  it('control · un error de red se reintenta como antes (hasta 3) y los del reporte tampoco', () => {
    expect(reintentarIsr(0, new Error('Network Error'))).toBe(true)
    expect(reintentarIsr(3, new Error('Network Error'))).toBe(false)
    expect(reintentarIsr(0, { response: { data: { code: 'REPORT_TIMEOUT' } } })).toBe(false)
    expect(repetirIsrAlVolver({ state: { error: null } })).toBe(true)
  })
})
