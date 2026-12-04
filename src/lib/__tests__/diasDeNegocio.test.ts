/**
 * «Ventas por hora laboral» (hz:117e7d39:D5): qué días de negocio (4:00 a. m. a 4:00 a. m.) pide la fila del Inicio para el periodo
 * elegido y su comparación. hz:117e7d39:D6 (Codex plan r2 #1): el Inicio ya elige días de negocio, así que CADA extremo del rango es
 * su día de negocio con la regla de las 4:00; ya no se «recorre» un día según la hora del reloj.
 */
import { describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { diasDeNegocio } from '../diasDeNegocio'

const MX = 'America/Mexico_City'
/** Los días de negocio del `de` al `a`: de las 4:00 del primero a las 3:59:59.999 del día después del último. */
const rango = (de: string, a: string) => ({
  from: DateTime.fromISO(`${de}T04:00`, { zone: MX }).toJSDate(),
  to: DateTime.fromISO(`${a}T04:00`, { zone: MX }).plus({ days: 1 }).minus({ milliseconds: 1 }).toJSDate(),
})
const dia = (iso: string) => rango(iso, iso)

describe('diasDeNegocio', () => {
  it('«Hoy» contra «Ayer»: las fechas de cada día de negocio', () => {
    expect(diasDeNegocio(dia('2026-11-03'), dia('2026-11-02'), MX)).toMatchObject({
      desde: '2026-11-03',
      hasta: '2026-11-03',
      anteriorDesde: '2026-11-02',
      anteriorHasta: '2026-11-02',
    })
  })

  it('el último instante del día (3:59:59.999 del siguiente) sigue siendo ese día; ningún extremo se pasa al otro', () => {
    // «Hoy» a la 1:30 del 6-dic es el día de negocio del 5 (5-dic 4:00 → 6-dic 3:59:59.999): pide el 5, no 4–5 ni 5–6.
    expect(diasDeNegocio(dia('2026-12-05'), dia('2026-12-04'), MX)).toMatchObject({
      desde: '2026-12-05',
      hasta: '2026-12-05',
      anteriorDesde: '2026-12-04',
      anteriorHasta: '2026-12-04',
    })
  })

  it('«Últimos 7 días»: el primer y el último día de negocio del periodo', () => {
    expect(diasDeNegocio(rango('2026-10-27', '2026-11-02'), rango('2026-10-20', '2026-10-26'), MX)).toMatchObject({
      desde: '2026-10-27',
      hasta: '2026-11-02',
      anteriorDesde: '2026-10-20',
      anteriorHasta: '2026-10-26',
    })
  })

  it('las fechas son las del negocio, no las de la computadora (UTC a las 23:00 del negocio ya es otro día)', () => {
    // 2-nov 23:00 en la Ciudad de México = 3-nov 05:00 UTC: sigue siendo el día de negocio del 2.
    const r = {
      from: DateTime.fromISO('2026-11-02T04:00', { zone: MX }).toJSDate(),
      to: DateTime.fromISO('2026-11-02T23:00', { zone: MX }).toJSDate(),
    }
    expect(diasDeNegocio(r, dia('2026-11-01'), MX)).toMatchObject({ desde: '2026-11-02', hasta: '2026-11-02' })
  })

  it('Codex panel r1 #1: cuánto se movió la comparación sale con la regla de las demás filas (un mes, no 30 días)', () => {
    const r = diasDeNegocio(rango('2026-10-01', '2026-10-31'), { ...rango('2026-09-01', '2026-09-30'), mover: { months: 1 } }, MX)
    expect(r).toEqual({ desde: '2026-10-01', hasta: '2026-10-31', anteriorDesde: '2026-09-01', anteriorHasta: '2026-09-30', mover: 'P1M' })
  })

  // T8 Minor 3: la hora llega del hook (`conDiaDeNegocio`). Si algún día «Ventas por hora laboral» se prende sin el día de negocio, el
  // Inicio elige días de calendario (de medianoche): «Hoy» a la 1:30 del 6 es el 6, no el 5.
  it('🔴 con hora 0 (sin el día de negocio), «Hoy» de calendario del 6 pide el 6, no el 5', () => {
    const calendario = (iso: string) => ({
      from: DateTime.fromISO(`${iso}T00:00`, { zone: MX }).toJSDate(),
      to: DateTime.fromISO(`${iso}T00:00`, { zone: MX }).plus({ days: 1 }).minus({ milliseconds: 1 }).toJSDate(),
    })
    expect(diasDeNegocio(calendario('2026-12-06'), calendario('2026-12-05'), MX, 0)).toMatchObject({
      desde: '2026-12-06',
      hasta: '2026-12-06',
      anteriorDesde: '2026-12-05',
      anteriorHasta: '2026-12-05',
    })
  })

  it('sin `mover` en el rango, se deduce: «Hoy» contra «Ayer» es un día; contra el mismo día del año pasado, un año', () => {
    expect(diasDeNegocio(dia('2026-11-03'), dia('2026-11-02'), MX).mover).toBe('P1D')
    expect(diasDeNegocio(dia('2026-11-03'), dia('2025-11-03'), MX).mover).toBe('P1Y')
  })
})
