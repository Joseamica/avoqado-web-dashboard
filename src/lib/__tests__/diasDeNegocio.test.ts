/**
 * «Ventas por hora laboral» (hz:117e7d39:D5): qué días de negocio (4:00 a. m. a 4:00 a. m.) pide la fila del Inicio para el periodo
 * elegido y su comparación. Antes de las 4:00 todavía corre el día de negocio de ayer (como el «Today» de Toast).
 */
import { describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { diasDeNegocio } from '../diasDeNegocio'

const MX = 'America/Mexico_City'
const dia = (iso: string) => {
  const d = DateTime.fromISO(iso, { zone: MX })
  return { from: d.startOf('day').toJSDate(), to: d.endOf('day').toJSDate() }
}
const rango = (de: string, a: string) => ({
  from: DateTime.fromISO(de, { zone: MX }).startOf('day').toJSDate(),
  to: DateTime.fromISO(a, { zone: MX }).endOf('day').toJSDate(),
})
const a = (iso: string) => DateTime.fromISO(iso, { zone: MX }).toJSDate()

describe('diasDeNegocio', () => {
  it('«Hoy» contra «Ayer» a mediodía: las mismas fechas', () => {
    expect(diasDeNegocio(dia('2026-11-03'), dia('2026-11-02'), MX, a('2026-11-03T12:00'))).toMatchObject({
      desde: '2026-11-03',
      hasta: '2026-11-03',
      anteriorDesde: '2026-11-02',
      anteriorHasta: '2026-11-02',
      anteriorCorte: '2026-11-02T18:00:00.000Z',
    })
  })

  it('«Hoy» a las 3:59 a. m. todavía es el día de negocio de ayer (y su comparación, el de antier); a las 4:00 ya es hoy', () => {
    expect(diasDeNegocio(dia('2026-11-03'), dia('2026-11-02'), MX, a('2026-11-03T03:59'))).toMatchObject({
      desde: '2026-11-02',
      hasta: '2026-11-02',
      anteriorDesde: '2026-11-01',
      anteriorHasta: '2026-11-01',
    })
    expect(diasDeNegocio(dia('2026-11-03'), dia('2026-11-02'), MX, a('2026-11-03T04:00')).desde).toBe('2026-11-03')
  })

  it('«Últimos 7 días» a las 2:00 a. m.: los 7 días de negocio que terminan en el que va; un periodo que ya pasó no se mueve', () => {
    expect(diasDeNegocio(rango('2026-10-28', '2026-11-03'), rango('2026-10-21', '2026-10-27'), MX, a('2026-11-03T02:00'))).toMatchObject({
      desde: '2026-10-27',
      hasta: '2026-11-02',
      anteriorDesde: '2026-10-20',
      anteriorHasta: '2026-10-26',
    })
    expect(diasDeNegocio(dia('2026-11-01'), dia('2026-10-31'), MX, a('2026-11-03T02:00'))).toMatchObject({
      desde: '2026-11-01',
      hasta: '2026-11-01',
      anteriorDesde: '2026-10-31',
      anteriorHasta: '2026-10-31',
    })
  })

  it('las fechas son las del negocio, no las de la computadora (UTC a las 23:00 del negocio ya es otro día)', () => {
    // 2-nov 23:00 en la Ciudad de México = 3-nov 05:00 UTC.
    expect(diasDeNegocio(dia('2026-11-02'), dia('2026-11-01'), MX, a('2026-11-02T23:00')).desde).toBe('2026-11-02')
  })

  it('Codex panel r1 #1: el corte de la comparación sale con la regla de las demás filas (un mes antes, no 30 días)', () => {
    // vie 31-oct-2026, 12:00: «Este mes» contra septiembre (el selector movió un mes).
    const r = diasDeNegocio(
      rango('2026-10-01', '2026-10-31'),
      { ...rango('2026-09-01', '2026-09-30'), mover: { months: 1 } },
      MX,
      a('2026-10-31T12:00'),
    )
    expect(r).toEqual({
      desde: '2026-10-01',
      hasta: '2026-10-31',
      anteriorDesde: '2026-09-01',
      anteriorHasta: '2026-09-30',
      anteriorCorte: '2026-09-30T18:00:00.000Z',
    })
  })

  it('«Hoy» a las 3:00 p. m. contra «Ayer»: ayer hasta las 3:00 p. m.; un periodo que ya terminó no lleva corte', () => {
    expect(diasDeNegocio(dia('2026-11-03'), dia('2026-11-02'), MX, a('2026-11-03T15:00')).anteriorCorte).toBe('2026-11-02T21:00:00.000Z')
    expect(diasDeNegocio(dia('2026-11-01'), dia('2026-10-31'), MX, a('2026-11-03T15:00')).anteriorCorte).toBeUndefined()
  })

  it('«Ayer» a las 2:00 a. m. todavía va a la mitad (su día de negocio cierra a las 4:00): lleva corte', () => {
    // mar 3-nov 2:00 a. m.: «Ayer» (lun 2) es el día de negocio en curso; su comparación (dom 1) hasta las 2:00 del lun 2.
    const r = diasDeNegocio(dia('2026-11-02'), dia('2026-11-01'), MX, a('2026-11-03T02:00'))
    expect(r).toMatchObject({ desde: '2026-11-02', anteriorDesde: '2026-11-01', anteriorCorte: '2026-11-02T08:00:00.000Z' })
  })
})
