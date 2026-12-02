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
