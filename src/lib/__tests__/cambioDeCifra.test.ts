import { describe, expect, it } from 'vitest'
import { cambioDeCifra } from '../cambioDeCifra'

// hz:117e7d39:D8 — la ÚNICA regla de la flecha contra el periodo anterior (Inicio, «Gráficas (Home)» y el archivo).
describe('cambioDeCifra', () => {
  it.each([
    ['sube', 150, 100, 50],
    ['baja', 50, 100, -50],
    ['igual', 100, 100, 0],
    ['un decimal, como el Resumen de ventas', 101, 300, -66.3],
    ['un cambio chico no es «sin cambio» (Codex r1 #7)', 10010, 10000, 0.1],
    ['ni uno chiquito (Codex r2 #3): $10,000 → $10,001', 10001, 10000, 0.01],
    ['ni uno chiquito a la baja', 9999, 10000, -0.01],
    ['antes $0 y ahora no: «nuevo», nunca «+100 %»', 500, 0, 'nuevo'],
    ['los dos en 0: sin cambio', 0, 0, 0],
    ['ahora 0 y antes no: −100 % (sí es dato)', 0, 80, -100],
    ['base negativa (más devoluciones que ventas): el sentido sale del cambio real', 50, -100, 150],
  ] as const)('%s', (_, actual, anterior, esperado) => {
    expect(cambioDeCifra(actual, anterior)).toBe(esperado)
  })

  it.each([
    ['no llegó el periodo actual', null, 100],
    ['no llegó el periodo anterior', 100, null],
    ['falta un lado (undefined)', undefined, 100],
    ['no es número', Number.NaN, 100],
  ] as const)('%s: sin flecha (null)', (_, actual, anterior) => {
    expect(cambioDeCifra(actual, anterior)).toBeNull()
  })
})
