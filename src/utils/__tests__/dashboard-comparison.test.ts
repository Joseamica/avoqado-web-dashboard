import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { buildCompareOptions } from '../dashboard-comparison'

const tz = 'America/Mexico_City'
const mes = (iso: string) => {
  const d = DateTime.fromISO(iso, { zone: tz })
  return { from: d.startOf('month').toJSDate(), to: d.endOf('month').toJSDate() }
}
const dia = (d: Date) => DateTime.fromJSDate(d).setZone(tz).toFormat('yyyy-MM-dd')

// Codex r5 #3: restar un mes a cada punta dejaba noviembre (30 días) contra el 1–30 de octubre, sin el 31.
describe('comparación de un mes completo', () => {
  it('«mes anterior» es el mes anterior completo, con su último día', () => {
    const anterior = buildCompareOptions(mes('2026-11-15'), tz, 'es').find(o => o.id === 'month')!.range
    expect([dia(anterior.from), dia(anterior.to)]).toEqual(['2026-10-01', '2026-10-31'])
  })

  it('marzo contra febrero completo, y febrero bisiesto contra el del año anterior', () => {
    const feb = buildCompareOptions(mes('2027-03-10'), tz, 'es').find(o => o.id === 'month')!.range
    expect([dia(feb.from), dia(feb.to)]).toEqual(['2027-02-01', '2027-02-28'])
    const anio = buildCompareOptions(mes('2027-02-10'), tz, 'es').find(o => o.id === 'year')!.range
    expect([dia(anio.from), dia(anio.to)]).toEqual(['2026-02-01', '2026-02-28'])
  })
})

// hz:38821b26:D3 (Codex r1 #5 de D9): un rango a mano de más de un año contra «año anterior» se encimaba un día con el actual
// y los cobros del 1-dic-2025 contaban en los dos lados. Como el SERVIDOR en el Resumen de ventas, el periodo comparado
// termina, a más tardar, un instante antes de que empiece el actual.
describe('rango a mano de más de un año contra «año anterior»', () => {
  const rango = (desde: string, hasta: string) => ({
    from: DateTime.fromISO(desde, { zone: tz }).startOf('day').toJSDate(),
    to: DateTime.fromISO(hasta, { zone: tz }).endOf('day').toJSDate(),
  })

  it('el año anterior termina justo antes de que empiece el periodo actual, sin día repetido', () => {
    const actual = rango('2025-12-01', '2026-12-01')
    const opcion = buildCompareOptions(actual, tz, 'es').find(o => o.id === 'year')!
    expect([dia(opcion.range.from), dia(opcion.range.to)]).toEqual(['2024-12-01', '2025-11-30'])
    expect(+opcion.range.to).toBe(+actual.from - 1)
    expect(opcion.sublabel).not.toContain('1 dic 2025')
  })

  it('un rango a mano de menos de un año contra «año anterior» no cambia', () => {
    const opcion = buildCompareOptions(rango('2026-03-05', '2026-06-20'), tz, 'es').find(o => o.id === 'year')!
    expect([dia(opcion.range.from), dia(opcion.range.to)]).toEqual(['2025-03-05', '2025-06-20'])
  })

  it('«periodo anterior» de un rango largo tampoco se encima', () => {
    const actual = rango('2025-12-01', '2026-12-01')
    const periodo = buildCompareOptions(actual, tz, 'es').find(o => o.id === 'period')!.range
    expect(+periodo.to).toBeLessThan(+actual.from)
  })
})
