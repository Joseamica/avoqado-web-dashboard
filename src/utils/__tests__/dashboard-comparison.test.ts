import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { buildCompareOptions, cortarALaMismaHora, detectRangeKind, periodoEnCurso } from '../dashboard-comparison'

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
    // El tope no le quita la unidad que usa «hasta la misma hora» (hz:117e7d39:D9).
    expect(opcion.range.mover).toEqual({ years: 1 })
  })

  it('con el periodo largo a la mitad, «hasta la misma hora» no deshace el tope', () => {
    const actual = rango('2025-12-01', '2026-12-31')
    const opcion = buildCompareOptions(actual, tz, 'es').find(o => o.id === 'year')!
    const ahora = DateTime.fromISO('2026-12-03T12:00', { zone: tz }).toJSDate()
    const cortado = cortarALaMismaHora(actual, opcion.range, tz, ahora)
    expect(+cortado.to).toBeLessThan(+actual.from)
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

// hz:117e7d39:D9: «Hoy» a mediodía contra «Ayer» completo decía «↓55 %» aunque fuera igual que ayer a esa hora.
describe('cortarALaMismaHora: el periodo anterior, hasta el mismo momento que lleva el actual', () => {
  const en = (iso: string, zona = tz) => DateTime.fromISO(iso, { zone: zona })
  const dias = (desde: string, hasta: string, zona = tz) => ({
    from: en(desde, zona).startOf('day').toJSDate(),
    to: en(hasta, zona).endOf('day').toJSDate(),
  })
  const hora = (d: Date, zona = tz) => DateTime.fromJSDate(d).setZone(zona).toFormat('yyyy-MM-dd HH:mm')
  const cortar = (actual: { from: Date; to: Date }, anterior: { from: Date; to: Date }, ahora: string, zona = tz) =>
    cortarALaMismaHora(actual, anterior, zona, en(ahora, zona).toJSDate())

  it('«Hoy» a las 12:00 contra «Ayer»: ayer sólo hasta las 12:00, desde su inicio', () => {
    const ayer = dias('2026-12-01', '2026-12-01')
    const r = cortar(dias('2026-12-02', '2026-12-02'), ayer, '2026-12-02T12:00')
    expect(hora(r.to)).toBe('2026-12-01 12:00')
    expect(+r.from).toBe(+ayer.from)
  })

  // Codex r1 #3 de D9: en su inicio, «30 días antes» también cuadra con «un mes antes», y restar un mes perdía un día de ventas.
  it('«Últimos 30 días» el 13 de junio a las 12:00: el anterior llega hasta el 14 de mayo a las 12:00 (30 días antes, no un mes)', () => {
    const r = cortar(dias('2026-05-15', '2026-06-13'), dias('2026-04-15', '2026-05-14'), '2026-06-13T12:00')
    expect(hora(r.to)).toBe('2026-05-14 12:00')
  })

  it('«Esta semana» contra 4 semanas antes, el domingo 29 de marzo a las 12:00: llega hasta el domingo 1 de marzo a las 12:00', () => {
    const r = cortar(dias('2026-03-23', '2026-03-29'), dias('2026-02-23', '2026-03-01'), '2026-03-29T12:00')
    expect(hora(r.to)).toBe('2026-03-01 12:00')
  })

  it('un periodo que ya terminó, o que todavía no empieza, se compara completo', () => {
    const antier = dias('2026-11-30', '2026-11-30')
    expect(cortar(dias('2026-12-01', '2026-12-01'), antier, '2026-12-02T12:00')).toEqual(antier)
    expect(cortar(dias('2026-12-03', '2026-12-03'), antier, '2026-12-02T12:00')).toEqual(antier)
  })

  it('el mismo día de la semana pasada, hace 4 y hace 52 semanas: ese día a la misma hora', () => {
    const hoy = dias('2026-12-02', '2026-12-02')
    expect(hora(cortar(hoy, dias('2026-11-25', '2026-11-25'), '2026-12-02T09:30').to)).toBe('2026-11-25 09:30')
    expect(hora(cortar(hoy, dias('2026-11-04', '2026-11-04'), '2026-12-02T09:30').to)).toBe('2026-11-04 09:30')
    expect(hora(cortar(hoy, dias('2025-12-03', '2025-12-03'), '2026-12-02T09:30').to)).toBe('2025-12-03 09:30')
  })

  it('la semana y los «últimos 7 días» a la mitad: los mismos días y la misma hora del periodo anterior', () => {
    const semana = cortar(dias('2026-11-30', '2026-12-06'), dias('2026-11-23', '2026-11-29'), '2026-12-02T18:15')
    expect(hora(semana.to)).toBe('2026-11-25 18:15')
    const ultimos7 = cortar(dias('2026-11-26', '2026-12-02'), dias('2026-11-19', '2026-11-25'), '2026-12-02T18:15')
    expect(hora(ultimos7.to)).toBe('2026-11-25 18:15')
  })

  it('el mes a la mitad contra el mes anterior: el mismo día del mes; si ese mes es más corto, hasta donde llegue', () => {
    expect(hora(cortar(mes('2026-11-15'), mes('2026-10-15'), '2026-11-15T12:00').to)).toBe('2026-10-15 12:00')
    expect(hora(cortar(mes('2027-03-30'), mes('2027-02-10'), '2027-03-30T12:00').to)).toBe('2027-02-28 12:00')
  })

  it('el año a la mitad contra el año pasado: la misma fecha, también tras un 29 de febrero', () => {
    const r = cortar(dias('2028-01-01', '2028-12-31'), dias('2027-01-01', '2027-12-31'), '2028-03-15T12:00')
    expect(hora(r.to)).toBe('2027-03-15 12:00')
  })

  it('con cambio de horario (Tijuana, 14-mar-2027) la hora del reloj es la misma', () => {
    const tj = 'America/Tijuana'
    const r = cortar(dias('2027-03-14', '2027-03-14', tj), dias('2027-03-13', '2027-03-13', tj), '2027-03-14T15:00', tj)
    expect(hora(r.to, tj)).toBe('2027-03-13 15:00')
  })

  it('un periodo anterior de horas sueltas se mueve el tiempo exacto', () => {
    const actual = { from: en('2026-12-02T08:00').toJSDate(), to: en('2026-12-02T16:00').toJSDate() }
    const anterior = { from: en('2026-12-02T00:00').toJSDate(), to: en('2026-12-02T07:59:59.999').toJSDate() }
    expect(hora(cortar(actual, anterior, '2026-12-02T10:00').to)).toBe('2026-12-02 02:00')
  })

  it('🔴 Codex r2 #3: «Hoy → 4 semanas antes» el 28-feb (el 31-ene también «cuadra» con un mes): corta el 31-ene a la misma hora', () => {
    const r = cortar(dias('2027-02-28', '2027-02-28'), dias('2027-01-31', '2027-01-31'), '2027-02-28T12:00')
    expect([hora(r.from), hora(r.to)]).toEqual(['2027-01-31 00:00', '2027-01-31 12:00'])
  })

  it('🔴 Codex r3 #2: un rango a mano de 91 días (1-dic a 29-feb) contra «período anterior», que también «cuadra» con 3 meses: corta 91 días antes', () => {
    const actual = { from: en('2027-12-01T00:00').toJSDate(), to: en('2028-02-29T00:00').endOf('day').toJSDate() }
    const periodo = buildCompareOptions(actual, tz, 'es').find(o => o.id === 'period')!
    const r = cortarALaMismaHora(actual, periodo.range, tz, en('2027-12-31T12:00').toJSDate())
    expect([hora(r.from), hora(r.to)]).toEqual(['2027-09-01 00:00', '2027-10-01 12:00'])
  })

  // La familia entera, no caso por caso (Codex r1 #3, r2 #3 y r3 #2 eran la misma: deducir la unidad de dos rangos). Para CADA día
  // de dos años (uno bisiesto) y CADA comparación que arma el Inicio, el corte es el de la unidad con que se armó, que desde r3
  // viaja con el rango (`mover`): ya no se deduce.
  it('cada día de 2027 y 2028, con cada periodo y cada comparación del Inicio: el corte es «ahora» movido la unidad de esa opción', () => {
    const unidad: Record<string, Record<string, object>> = {
      dia: { day: { days: 1 }, weekday: { weeks: 1 }, weeks4: { weeks: 4 }, weeks52: { weeks: 52 }, year: { years: 1 } },
      semana: { week: { weeks: 1 }, weeks4: { weeks: 4 }, year: { years: 1 } },
      mes: { month: { months: 1 }, year: { years: 1 } },
      anio: { year: { years: 1 }, years2: { years: 2 }, years3: { years: 3 } },
      diez: { period: { days: 10 }, year: { years: 1 } },
      noventa: { period: { days: 91 }, year: { years: 1 } },
    }
    const malos: string[] = []
    for (let d = en('2027-01-01T12:00'); d.year < 2029; d = d.plus({ days: 1 })) {
      const de = (a: DateTime, b: DateTime) => ({ from: a.startOf('day').toJSDate(), to: b.endOf('day').toJSDate() })
      const periodos = {
        dia: de(d, d),
        semana: de(d.startOf('week'), d.endOf('week')),
        mes: de(d.startOf('month'), d.endOf('month')),
        anio: de(d.startOf('year'), d.endOf('year')),
        diez: de(d.minus({ days: 9 }), d),
        noventa: de(d.minus({ days: 90 }), d),
      }
      for (const [nombre, actual] of Object.entries(periodos)) {
        const opciones = buildCompareOptions(actual, tz, 'es')
        if (
          opciones
            .map(o => o.id)
            .sort()
            .join() !== Object.keys(unidad[nombre]).sort().join()
        )
          malos.push(`${d.toISODate()} ${nombre}: otras opciones`)
        for (const o of opciones) {
          if (!o.range.mover) malos.push(`${d.toISODate()} ${nombre}/${o.id}: sin su unidad`)
          const esperado = Math.min(+d.minus(unidad[nombre][o.id]), +o.range.to)
          const r = cortarALaMismaHora(actual, o.range, tz, d.toJSDate())
          if (+r.from !== +o.range.from || +r.to !== esperado) malos.push(`${d.toISODate()} ${nombre}/${o.id}: ${hora(r.to)}`)
        }
      }
    }
    expect(malos).toEqual([])
  }, 60_000)
})

// hz:38821b26:D2 — con el Inicio abierto de un día a otro, «Hoy» seguía enseñando el día que ya había terminado hasta recargar.
describe('el periodo elegido que iba en curso y ya terminó pasa al que va en curso', () => {
  type Unidad = 'day' | 'week' | 'month' | 'year'
  const en = (iso: string, zona = tz) => DateTime.fromISO(iso, { zone: zona })
  const de = (iso: string, u: Unidad, zona = tz) => ({ from: en(iso, zona).startOf(u).toJSDate(), to: en(iso, zona).endOf(u).toJSDate() })
  const mover = (elegido: { from: Date; to: Date }, antes: string, ahora: string, zona = tz) =>
    periodoEnCurso(elegido, zona, en(antes, zona).toMillis(), en(ahora, zona).toMillis())

  it('«Hoy» del 2-dic, visto a las 23:55 y otra vez a las 00:00 del 3: pasa al 3-dic completo', () => {
    expect(mover(de('2026-12-02', 'day'), '2026-12-02T23:55', '2026-12-03T00:00:20')).toEqual(de('2026-12-03', 'day'))
  })

  it('la computadora durmió tres días: pasa al día de hoy, no al siguiente del que se quedó', () => {
    expect(mover(de('2026-12-04', 'day'), '2026-12-04T19:00', '2026-12-07T08:30')).toEqual(de('2026-12-07', 'day'))
  })

  it('«Esta semana», «Este mes» y «Este año» pasan a la semana, el mes y el año en curso', () => {
    // El 30-nov-2026 es lunes: la semana acaba el domingo 6 y la siguiente empieza el lunes 7.
    expect(mover(de('2026-12-02', 'week'), '2026-12-06T23:55', '2026-12-07T00:01')).toEqual(de('2026-12-07', 'week'))
    expect(mover(de('2026-12-02', 'month'), '2026-12-31T23:55', '2027-01-01T00:01')).toEqual(de('2027-01-01', 'month'))
    expect(mover(de('2026-12-02', 'year'), '2026-12-31T23:55', '2027-01-01T00:01')).toEqual(de('2027-01-01', 'year'))
  })

  it('no se mueve lo que no iba en curso o no ha terminado: «Ayer» elegido a propósito, «Hoy» a media tarde, un día futuro que nadie vio empezar', () => {
    expect(mover(de('2026-12-01', 'day'), '2026-12-02T23:55', '2026-12-03T00:01')).toBeNull()
    expect(mover(de('2026-12-02', 'day'), '2026-12-02T12:00', '2026-12-02T17:00')).toBeNull()
    expect(mover(de('2026-12-05', 'day'), '2026-12-02T12:00', '2026-12-07T09:00')).toBeNull()
  })

  it('un rango a mano no se mueve aunque fuera en curso y termine', () => {
    const aMano = { from: en('2026-12-01').startOf('day').toJSDate(), to: en('2026-12-02').endOf('day').toJSDate() }
    expect(mover(aMano, '2026-12-02T23:55', '2026-12-03T00:01')).toBeNull()
  })

  it('el día termina a la medianoche del NEGOCIO, no a la de la computadora (Tijuana va dos horas atrás de Ciudad de México)', () => {
    const tijuana = 'America/Tijuana'
    const hoy = de('2026-12-02', 'day', tijuana)
    // 00:30 del 3-dic en Ciudad de México = 22:30 del 2-dic en Tijuana: allá el día sigue.
    expect(periodoEnCurso(hoy, tijuana, en('2026-12-02T23:55').toMillis(), en('2026-12-03T00:30').toMillis())).toBeNull()
    expect(mover(hoy, '2026-12-02T23:55', '2026-12-03T00:01', tijuana)).toEqual(de('2026-12-03', 'day', tijuana))
  })
})

// hz:117e7d39:D6 — con el día de negocio a las 4:00, los bordes son las 4:00 y el día de cada extremo es su día de negocio.
describe('la comparación con el día de negocio a las 4:00', () => {
  const en = (iso: string) => DateTime.fromISO(iso, { zone: tz })
  // Del día de negocio `desde` al `hasta`: de sus 4:00 a las 3:59:59.999 del día siguiente al último.
  const negocio = (desde: string, hasta = desde) => ({
    from: en(`${desde}T04:00`).toJSDate(),
    to: en(`${hasta}T04:00`).plus({ days: 1 }).minus({ milliseconds: 1 }).toJSDate(),
  })
  const iso = (r: { from: Date; to: Date }) => [r.from.toISOString(), r.to.toISOString()]

  it('detectRangeKind: un día, una semana, un mes y un año de negocio', () => {
    expect(detectRangeKind(negocio('2026-12-05'), tz, 4)).toBe('day')
    expect(detectRangeKind(negocio('2026-11-30', '2026-12-06'), tz, 4)).toBe('week')
    expect(detectRangeKind(negocio('2026-12-01', '2026-12-31'), tz, 4)).toBe('month')
    expect(detectRangeKind(negocio('2026-01-01', '2026-12-31'), tz, 4)).toBe('year')
    // Sin la hora, el mismo rango cruza dos días del calendario.
    expect(detectRangeKind(negocio('2026-12-05'), tz)).toBe('custom')
  })

  it('diciembre de negocio contra noviembre de negocio completo', () => {
    const opciones = buildCompareOptions(negocio('2026-12-01', '2026-12-31'), tz, 'es', 4)
    const mesAnterior = opciones.find(o => o.id === 'month')!
    expect(iso(mesAnterior.range)).toEqual(iso(negocio('2026-11-01', '2026-11-30')))
    expect(mesAnterior.sublabel).toBe('nov 2026')
  })

  it('el día 5 de negocio contra el 4, y la semana con su domingo (no el lunes siguiente)', () => {
    const dia = buildCompareOptions(negocio('2026-12-05'), tz, 'es', 4).find(o => o.id === 'day')!
    expect(iso(dia.range)).toEqual(iso(negocio('2026-12-04')))
    const semana = buildCompareOptions(negocio('2026-11-30', '2026-12-06'), tz, 'es', 4).find(o => o.id === 'week')!
    expect(iso(semana.range)).toEqual(iso(negocio('2026-11-23', '2026-11-29')))
    expect(semana.sublabel).toMatch(/^23 nov\.? – 29 nov\.? 2026$/)
  })

  it('un rango a mano de 10 días de negocio cuenta 10, no 11', () => {
    const periodo = buildCompareOptions(negocio('2026-12-01', '2026-12-10'), tz, 'es', 4).find(o => o.id === 'period')!
    expect(periodo.range.mover).toEqual({ days: 10 })
    expect(iso(periodo.range)).toEqual(iso(negocio('2026-11-21', '2026-11-30')))
    expect(periodo.sublabel).toMatch(/^21 nov\.? – 30 nov\.? 2026$/)
  })

  // Codex código r1 #6: restar un año a cada instante pasaba el 29-feb a 28-feb en el fin y lo dejaba antes del inicio, o perdía el día.
  it('🔴 «año anterior» del 28-feb-2024 (un día de negocio) es el 28-feb-2023 entero: el fin queda después del inicio', () => {
    const anio = buildCompareOptions(negocio('2024-02-28'), tz, 'es', 4).find(o => o.id === 'year')!
    expect(iso(anio.range)).toEqual(iso(negocio('2023-02-28')))
    expect(+anio.range.to).toBeGreaterThan(+anio.range.from)
    expect(anio.range.mover).toEqual({ years: 1 })
  })

  it('🔴 1–28 feb 2024 contra «año anterior»: del 1 al 28-feb-2023 completos, sin perder el último día', () => {
    const anio = buildCompareOptions(negocio('2024-02-01', '2024-02-28'), tz, 'es', 4).find(o => o.id === 'year')!
    expect(iso(anio.range)).toEqual(iso(negocio('2023-02-01', '2023-02-28')))
  })

  it('el 29-feb-2024 contra «año anterior» es el 28-feb-2023; el mismo día de la semana pasada, el 22-feb entero', () => {
    const opciones = buildCompareOptions(negocio('2024-02-29'), tz, 'es', 4)
    expect(iso(opciones.find(o => o.id === 'year')!.range)).toEqual(iso(negocio('2023-02-28')))
    expect(iso(opciones.find(o => o.id === 'weekday')!.range)).toEqual(iso(negocio('2024-02-22')))
  })

  // Codex r2 #1: el 29-feb-2028 a la 1:30 «Hoy» es el 28 de negocio; «año anterior» es el 28-feb-2027 de negocio y `ahora − 1 año`
  // (28-feb-2027 01:30) cae ANTES de su inicio (4:00): el rango salía invertido y las tarjetas en cero. Se corta lo mismo que lleva hoy.
  it('🔴 «año anterior» el 29-feb-2028 a la 1:30: el 28-feb-2027 desde sus 4:00 y 21.5 h, con el fin después del inicio', () => {
    const hoy = negocio('2028-02-28')
    const anio = buildCompareOptions(hoy, tz, 'es', 4).find(o => o.id === 'year')!.range
    const r = cortarALaMismaHora(hoy, anio, tz, en('2028-02-29T01:30').toJSDate())
    expect(+r.from).toBe(+anio.from)
    expect(+r.to).toBeGreaterThan(+r.from)
    expect(+r.to - +r.from).toBe(21.5 * 3_600_000)
    expect(iso(r)).toEqual([en('2027-02-28T04:00').toJSDate().toISOString(), en('2027-03-01T01:30').toJSDate().toISOString()])
  })

  it('regresión: el mes de negocio a la mitad contra el mes anterior se corta el mismo día y hora (el 15 a las 12:00)', () => {
    const dic = negocio('2026-12-01', '2026-12-31')
    const nov = buildCompareOptions(dic, tz, 'es', 4).find(o => o.id === 'month')!.range
    const r = cortarALaMismaHora(dic, nov, tz, en('2026-12-15T12:00').toJSDate())
    expect(iso(r)).toEqual([iso(nov)[0], en('2026-11-15T12:00').toJSDate().toISOString()])
  })

  it('periodoEnCurso: «Hoy» (el 5) cambia al 6 a las 4:00, no a la medianoche', () => {
    const hoy = negocio('2026-12-05')
    const mover = (antes: string, ahora: string) => periodoEnCurso(hoy, tz, en(antes).toMillis(), en(ahora).toMillis(), 4)
    expect(mover('2026-12-05T23:55', '2026-12-06T00:01')).toBeNull()
    expect(mover('2026-12-06T03:55', '2026-12-06T03:59:30')).toBeNull()
    expect(iso(mover('2026-12-06T03:55', '2026-12-06T04:00:20')!)).toEqual(iso(negocio('2026-12-06')))
  })

  it('periodoEnCurso: «Este mes» pasa a enero el 1 a las 4:00', () => {
    const r = periodoEnCurso(
      negocio('2026-12-01', '2026-12-31'),
      tz,
      en('2027-01-01T03:55').toMillis(),
      en('2027-01-01T04:01').toMillis(),
      4,
    )
    expect(iso(r!)).toEqual(iso(negocio('2027-01-01', '2027-01-31')))
  })
})
