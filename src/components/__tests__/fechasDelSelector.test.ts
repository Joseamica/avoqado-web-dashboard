// D1 (28-oct): el selector de fechas corría el rango un día cuando la computadora estaba en otra zona que el negocio.
// El calendario entrega la medianoche del NAVEGADOR y el final se reinterpretaba en la zona del negocio: en Madrid,
// elegir «1–8 oct» para un negocio en México mandaba hasta el 7-oct 23:59 y el 8 se perdía.
import { afterEach, describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { diaAnteriorDelNegocio, diaDelNegocio, instantesDelNegocio, mismoRango } from '../fechasDelSelector'

const MX = 'America/Mexico_City'
const zonaOriginal = process.env.TZ

afterEach(() => {
  process.env.TZ = zonaOriginal
})

describe.each(['Europe/Madrid', 'Asia/Tokyo', 'America/Los_Angeles', 'America/Mexico_City'])(
  'con la computadora en %s y el negocio en México',
  zonaDelNavegador => {
    it('los días elegidos se mandan enteros en la hora del negocio', () => {
      process.env.TZ = zonaDelNavegador
      const r = instantesDelNegocio({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 8) }, MX)
      expect(r.from.toISOString()).toBe('2026-10-01T06:00:00.000Z')
      expect(r.to.toISOString()).toBe('2026-10-09T05:59:59.999Z')
    })

    it('un solo día elegido es ese día entero, no un rango vacío', () => {
      process.env.TZ = zonaDelNavegador
      const r = instantesDelNegocio({ from: new Date(2026, 9, 8), to: undefined }, MX)
      expect(r.from.toISOString()).toBe('2026-10-08T06:00:00.000Z')
      expect(r.to.toISOString()).toBe('2026-10-09T05:59:59.999Z')
    })

    it('el calendario pinta el día del negocio de lo que manda la pantalla', () => {
      process.env.TZ = zonaDelNavegador
      // 7-oct 23:59:59.999 en México (fin de día) y 1-oct 00:00 en México (inicio de día).
      const fin = diaDelNegocio(new Date('2026-10-08T05:59:59.999Z'), MX)
      const inicio = diaDelNegocio(new Date('2026-10-01T06:00:00.000Z'), MX)
      expect([fin.getFullYear(), fin.getMonth() + 1, fin.getDate()]).toEqual([2026, 10, 7])
      expect([inicio.getFullYear(), inicio.getMonth() + 1, inicio.getDate()]).toEqual([2026, 10, 1])
    })

    it('ida y vuelta: lo que pinta y lo que manda son el mismo día', () => {
      process.env.TZ = zonaDelNavegador
      const r = instantesDelNegocio({ from: new Date(2026, 10, 1), to: new Date(2026, 10, 1) }, MX) // cambio de horario en EE. UU.
      const dia = diaDelNegocio(r.to, MX)
      expect([dia.getMonth() + 1, dia.getDate()]).toEqual([11, 1])
      expect(r.from.toISOString()).toBe('2026-11-01T06:00:00.000Z')
    })
  },
)

describe('mismoRango (lo que decide si «Aplicar» avisa a la pantalla)', () => {
  const uno = new Date(2026, 9, 1)
  const siete = new Date(2026, 9, 7)
  it('«1–7 oct» y «sólo el 1» son rangos distintos', () => {
    expect(mismoRango({ from: uno, to: siete }, { from: uno, to: undefined })).toBe(false)
  })
  it('los mismos días son el mismo rango, aunque sean otros objetos', () => {
    expect(mismoRango({ from: uno, to: siete }, { from: new Date(2026, 9, 1), to: new Date(2026, 9, 7) })).toBe(true)
  })
  it('sin comparar (ninguno) es igual; sólo uno no', () => {
    expect(mismoRango(undefined, undefined)).toBe(true)
    expect(mismoRango({ from: uno }, undefined)).toBe(false)
  })
})

describe.each(['Europe/Madrid', 'America/Los_Angeles', 'America/Mexico_City'])('«vs día anterior» con la computadora en %s', zona => {
  it('es el día entero anterior en México, también al cruzar el cambio de horario', () => {
    process.env.TZ = zona
    // 25-oct (Madrid ya cambió de horario esa madrugada) y 2-nov (Los Ángeles cambió el 1).
    expect(diaAnteriorDelNegocio(new Date('2026-10-25T06:00:00.000Z'), MX)).toEqual({
      start: '2026-10-24T06:00:00.000Z',
      end: '2026-10-25T05:59:59.999Z',
    })
    expect(diaAnteriorDelNegocio(new Date('2026-11-02T06:00:00.000Z'), MX)).toEqual({
      start: '2026-11-01T06:00:00.000Z',
      end: '2026-11-02T05:59:59.999Z',
    })
  })
})

// hz:117e7d39:D6 — el día de negocio: con hora h, el día D va de D h:00 a D+1 h:00 − 1 ms en la zona del negocio. Con 0 (la
// omisión), todo lo de arriba sigue igual.
describe.each(['Europe/Madrid', 'America/Mexico_City'])('el día de negocio a las 4:00, con la computadora en %s', zonaDelNavegador => {
  it('el día elegido va de sus 4:00 a las 3:59:59.999 del día siguiente', () => {
    process.env.TZ = zonaDelNavegador
    const r = instantesDelNegocio({ from: new Date(2026, 11, 5), to: undefined }, MX, 4)
    expect(r.from.toISOString()).toBe('2026-12-05T10:00:00.000Z')
    expect(r.to.toISOString()).toBe('2026-12-06T09:59:59.999Z')
  })

  it('la 1:30 del 6 es todavía el día 5; las 4:00 ya son el 6; el último instante del 5 pinta el 5', () => {
    process.env.TZ = zonaDelNavegador
    const dia = (d: Date) => [d.getMonth() + 1, d.getDate()]
    expect(dia(diaDelNegocio(new Date('2026-12-06T07:30:00.000Z'), MX, 4))).toEqual([12, 5])
    expect(dia(diaDelNegocio(new Date('2026-12-06T10:00:00.000Z'), MX, 4))).toEqual([12, 6])
    expect(dia(diaDelNegocio(new Date('2026-12-06T09:59:59.999Z'), MX, 4))).toEqual([12, 5])
  })

  it('«vs día anterior» a la 1:30 del 6: el día de negocio 4', () => {
    process.env.TZ = zonaDelNavegador
    expect(diaAnteriorDelNegocio(new Date('2026-12-06T07:30:00.000Z'), MX, 4)).toEqual({
      start: '2026-12-04T10:00:00.000Z',
      end: '2026-12-05T09:59:59.999Z',
    })
  })
})

// Una hora que no existe se recorre a la siguiente; una que se repite toma la primera. Con las 4:00 no pasa en México, pero se fija.
describe.each(['America/Tijuana', 'America/Ojinaga', 'America/Ciudad_Juarez'])('los cambios de horario en %s', zona => {
  const local = (d: Date) => DateTime.fromJSDate(d).setZone(zona)
  const delDia = (iso: string, hora: number) => {
    const d = DateTime.fromISO(iso)
    return instantesDelNegocio({ from: new Date(d.year, d.month - 1, d.day) }, zona, hora)
  }

  it('con las 4:00, el día que se adelanta y el que se atrasa empiezan y terminan a las 4:00 del reloj', () => {
    for (const iso of ['2027-03-14', '2026-11-01']) {
      const r = delDia(iso, 4)
      expect(local(r.from).toFormat('yyyy-MM-dd HH:mm')).toBe(`${iso} 04:00`)
      expect(local(r.to).toFormat('HH:mm:ss.SSS')).toBe('03:59:59.999')
      expect(+r.to + 1).toBe(+delDia(DateTime.fromISO(iso).plus({ days: 1 }).toISODate()!, 4).from)
    }
  })

  it('la hora que no existe (las 2:00 del 14-mar-2027) se recorre a las 3:00', () => {
    expect(local(delDia('2027-03-14', 2).from).toFormat('HH:mm')).toBe('03:00')
  })

  it('la hora que se repite (la 1:00 del 1-nov-2026) toma la primera', () => {
    const { from } = delDia('2026-11-01', 1)
    expect(local(from).hour).toBe(1)
    expect(local(new Date(+from + 3_600_000)).hour).toBe(1) // una hora después vuelve a ser la 1:00: ésta era la primera
  })
})
