// D4 (30-oct): con la zona real de cada sucursal, la comparación «vs periodo anterior» del Inicio restaba MILISEGUNDOS. Al cruzar
// un cambio de horario (Tijuana, 1-nov) el periodo anterior se corría una hora: «últimos 7 días» comparaba contra desde el 18-oct
// 23:00 en vez del 19-oct 00:00. El periodo anterior se cuenta en DÍAS del negocio.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'
import { getLast30Days, getLast7Days, getPreviousPeriod, getToday, getYesterday } from '../datetime'

const dias = (zona: string, desde: string, hasta: string) => ({
  from: DateTime.fromISO(desde, { zone: zona }).startOf('day').toJSDate(),
  to: DateTime.fromISO(hasta, { zone: zona }).endOf('day').toJSDate(),
})
const iso = (r: { from: Date; to: Date }) => ({ from: r.from.toISOString(), to: r.to.toISOString() })

describe('getPreviousPeriod cuenta días del negocio', () => {
  it('Tijuana, «últimos 7 días» el día del cambio de horario: los 7 días anteriores completos', () => {
    const tz = 'America/Tijuana'
    expect(iso(getPreviousPeriod(dias(tz, '2026-10-26', '2026-11-01'), tz))).toEqual(iso(dias(tz, '2026-10-19', '2026-10-25')))
  })

  it('Tijuana, el periodo anterior cae sobre el cambio de horario: también días completos', () => {
    const tz = 'America/Tijuana'
    expect(iso(getPreviousPeriod(dias(tz, '2026-11-02', '2026-11-08'), tz))).toEqual(iso(dias(tz, '2026-10-26', '2026-11-01')))
  })

  it('CDMX, 7 días: los 7 anteriores, igual que antes', () => {
    const tz = 'America/Mexico_City'
    expect(iso(getPreviousPeriod(dias(tz, '2026-10-23', '2026-10-29'), tz))).toEqual({
      from: '2026-10-16T06:00:00.000Z',
      to: '2026-10-23T05:59:59.999Z',
    })
  })

  it('un solo día (Hoy) compara contra el día anterior completo', () => {
    const tz = 'America/Cancun'
    expect(iso(getPreviousPeriod(dias(tz, '2026-10-30', '2026-10-30'), tz))).toEqual(iso(dias(tz, '2026-10-29', '2026-10-29')))
  })

  it('un rango que no es de días completos conserva la misma duración, terminando justo antes (como siempre)', () => {
    const r = { from: new Date('2026-10-16T18:30:00.000Z'), to: new Date('2026-10-30T18:30:00.000Z') }
    expect(iso(getPreviousPeriod(r, 'America/Mexico_City'))).toEqual({
      from: '2026-10-02T18:29:59.999Z',
      to: '2026-10-16T18:29:59.999Z',
    })
  })
})

// hz:117e7d39:D6 — con el día de negocio (4:00), «Hoy» es el día que contiene «ahora»: a la 1:30 del 6 todavía es el 5.
describe('los atajos con el día de negocio a las 4:00', () => {
  const MX = 'America/Mexico_City'
  afterEach(() => {
    vi.useRealTimers()
  })
  const ala130del6 = () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-06T07:30:00.000Z')) // 1:30 del 6-dic en México
  }

  it('a la 1:30 del 6: «Hoy» es el 5 (de sus 4:00 a las 3:59:59.999 del 6) y «Ayer» el 4', () => {
    ala130del6()
    expect(iso(getToday(MX, 4))).toEqual({ from: '2026-12-05T10:00:00.000Z', to: '2026-12-06T09:59:59.999Z' })
    expect(iso(getYesterday(MX, 4))).toEqual({ from: '2026-12-04T10:00:00.000Z', to: '2026-12-05T09:59:59.999Z' })
  })

  it('a la 1:30 del 6: «Últimos 7 días» y «Últimos 30 días» terminan con el día de negocio 5', () => {
    ala130del6()
    expect(iso(getLast7Days(MX, 4))).toEqual({ from: '2026-11-29T10:00:00.000Z', to: '2026-12-06T09:59:59.999Z' })
    expect(iso(getLast30Days(MX, 4))).toEqual({ from: '2026-11-06T10:00:00.000Z', to: '2026-12-06T09:59:59.999Z' })
  })

  it('sin la hora (0) nada cambia: a la 1:30 del 6, «Hoy» es el 6 de medianoche a medianoche', () => {
    ala130del6()
    expect(iso(getToday(MX))).toEqual({ from: '2026-12-06T06:00:00.000Z', to: '2026-12-07T05:59:59.999Z' })
  })

  it('el periodo anterior de 7 días de negocio cruzando el cambio de horario (Tijuana): los 7 anteriores completos, a las 4:00', () => {
    const tz = 'America/Tijuana'
    const negocio = (desde: string, hasta: string) => ({
      from: DateTime.fromISO(`${desde}T04:00`, { zone: tz }).toJSDate(),
      to: DateTime.fromISO(`${hasta}T04:00`, { zone: tz }).plus({ days: 1 }).minus({ milliseconds: 1 }).toJSDate(),
    })
    expect(iso(getPreviousPeriod(negocio('2026-11-02', '2026-11-08'), tz, 4))).toEqual(iso(negocio('2026-10-26', '2026-11-01')))
  })
})
