import { describe, expect, it } from 'vitest'
import { comparable, estadoDeLectura, estadoDelDesglose } from '../useDashboardData'

const v = { grossSales: 100, discounts: 0, refunds: 0, netSales: 100 }
const q = (
  o: Partial<{ isPending: boolean; isFetching: boolean; isError: boolean; isPaused: boolean; data: { ventas: typeof v | null } }>,
) => ({
  isPending: false,
  isFetching: false,
  isError: false,
  ...o,
})

// Codex r4 #1/#2, r5 #1 y r6 #1 fueron la misma familia: cada estado de la lectura se decidía aparte. Aquí, todos a la vez.
describe('estado de UNA lectura del desglose de ventas', () => {
  it.each([
    ['esperando a sus tarjetas (sin arrancar)', 'cargando', q({ isPending: true })],
    ['primera lectura en curso', 'cargando', q({ isPending: true, isFetching: true })],
    ['llegó bien', 'listo', q({ data: { ventas: v } })],
    ['llegó bien y se vuelve a pedir', 'listo', q({ isFetching: true, data: { ventas: v } })],
    ['llegó vacía (QR anterior a medias)', 'caido', q({ data: { ventas: null } })],
    ['vacía y se reintenta', 'cargando', q({ isFetching: true, data: { ventas: null } })],
    ['falló', 'caido', q({ isError: true })],
    ['falló y se reintenta', 'cargando', q({ isError: true, isFetching: true })],
    ['falló una recarga (TanStack guarda lo viejo)', 'caido', q({ isError: true, data: { ventas: v } })],
    ['falló una recarga y se reintenta', 'cargando', q({ isError: true, isFetching: true, data: { ventas: v } })],
    // hz:117e7d39:D8: una sola regla en todo el panel; sin red (consulta pausada) es caída, con su «Reintentar».
    ['sin red antes de llegar (pausada)', 'caido', q({ isPending: true, isPaused: true })],
    ['sin red, pero ya había llegado', 'listo', q({ isPaused: true, data: { ventas: v } })],
  ] as const)('%s → %s', (_, esperado, lectura) => {
    const r = estadoDelDesglose(lectura)
    expect(r.estado).toBe(esperado)
    expect(r.ventas).toEqual(esperado === 'listo' ? v : null)
  })
})

describe('estado de una lectura aparte (indicadores de «Gráficas (Home)», hz:117e7d39:D1)', () => {
  it('sin red antes de llegar (pausada) → caída, como `falloDeCarga` (Codex r1 #3)', () => {
    expect(estadoDeLectura({ isPending: true, isFetching: false, isError: false, isPaused: true }, null).estado).toBe('caido')
  })
  it('sin red pero ya había llegado → listo', () => {
    expect(estadoDeLectura({ isPending: false, isFetching: false, isError: false, isPaused: true }, { n: 1 }).estado).toBe('listo')
  })
})

describe('una flecha sólo compara lecturas quietas (hz:117e7d39:D8, founder «A»)', () => {
  const quieta = { isError: false, isFetching: false, isPaused: false }
  it.each([
    ['quieta y con dato', quieta, { n: 1 }, true],
    ['sin dato', quieta, null, false],
    [
      'se está volviendo a pedir (recarga normal, reintento tras una falla o recarga que canceló otra)',
      { ...quieta, isFetching: true },
      { n: 1 },
      false,
    ],
    ['falló (TanStack guarda lo de antes)', { ...quieta, isError: true }, { n: 1 }, false],
    ['sin red (pausada) con un dato de antes', { ...quieta, isPaused: true }, { n: 1 }, false],
  ] as const)('%s → %s', (_, q, valor, esperado) => {
    expect(comparable(q, valor)).toBe(esperado)
  })
})
