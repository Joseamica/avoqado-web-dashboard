import { describe, expect, it } from 'vitest'
import { cumpleFiltroDeFecha, diaDeLaOrden, hoyEn, inicioDelDiaEn } from './fechasDeLaOrden'

const MX = 'America/Mexico_City'
const TIJUANA = 'America/Tijuana'

describe('diaDeLaOrden: el día de calendario del negocio, sin importar dónde está el navegador (D48)', () => {
  it('lo que guarda el asistente nuevo (medianoche del negocio) es ese día', () => {
    expect(diaDeLaOrden('2026-12-07T06:00:00.000Z', MX)).toBe('2026-12-07')
    expect(diaDeLaOrden('2026-12-07T08:00:00.000Z', TIJUANA)).toBe('2026-12-07')
  })

  it('lo que guardó el asistente viejo (medianoche UTC exacta) era ya un día de calendario: se lee tal cual', () => {
    expect(diaDeLaOrden('2026-12-07T00:00:00.000Z', MX)).toBe('2026-12-07')
  })

  it('una hora real (reorden de las 22:33, POS) es el día del negocio, no el de Londres', () => {
    expect(diaDeLaOrden('2026-12-08T04:33:10.123Z', MX)).toBe('2026-12-07')
  })

  it('sin fecha o con basura no inventa un día', () => {
    expect(diaDeLaOrden(null, MX)).toBeNull()
    expect(diaDeLaOrden('', MX)).toBeNull()
    expect(diaDeLaOrden('no es fecha', MX)).toBeNull()
  })

  it('hoyEn e inicioDelDiaEn: 7:30 p. m. del 7-dic en México sigue siendo el 7 y viaja como su medianoche', () => {
    expect(hoyEn(MX, new Date('2026-12-08T01:30:00.000Z'))).toBe('2026-12-07')
    expect(inicioDelDiaEn('2026-12-07', MX)).toBe('2026-12-07T06:00:00.000Z')
  })
})

describe('cumpleFiltroDeFecha: «En», «Antes», «Después» y «Entre» comparan el día que se ve en la lista (Codex r1 #5)', () => {
  const del7 = '2026-12-07T06:00:00.000Z'
  const viejaDel7 = '2026-12-07T00:00:00.000Z'

  it('«En el 7» encuentra la orden del 7, nueva o vieja', () => {
    for (const v of [del7, viejaDel7]) expect(cumpleFiltroDeFecha(v, { operator: 'on', value: '2026-12-07' }, MX)).toBe(true)
    expect(cumpleFiltroDeFecha(del7, { operator: 'on', value: '2026-12-08' }, MX)).toBe(false)
  })

  it('«Entre el 7 y el 7» la incluye; «Antes del 7» y «Después del 7» no', () => {
    expect(cumpleFiltroDeFecha(del7, { operator: 'between', value: '2026-12-07', value2: '2026-12-07' }, MX)).toBe(true)
    expect(cumpleFiltroDeFecha(del7, { operator: 'before', value: '2026-12-07' }, MX)).toBe(false)
    expect(cumpleFiltroDeFecha(del7, { operator: 'after', value: '2026-12-07' }, MX)).toBe(false)
    expect(cumpleFiltroDeFecha(del7, { operator: 'before', value: '2026-12-08' }, MX)).toBe(true)
    expect(cumpleFiltroDeFecha(del7, { operator: 'after', value: '2026-12-06' }, MX)).toBe(true)
  })

  it('«En los últimos N días» sigue midiendo contra la hora de ahora', () => {
    const ahora = new Date('2026-12-08T15:00:00.000Z')
    expect(cumpleFiltroDeFecha(del7, { operator: 'last', value: 2, unit: 'days' }, MX, ahora)).toBe(true)
    expect(cumpleFiltroDeFecha('2026-11-01T06:00:00.000Z', { operator: 'last', value: 2, unit: 'days' }, MX, ahora)).toBe(false)
  })

  it('sin fecha no pasa ningún filtro (la entrega esperada es opcional)', () => {
    expect(cumpleFiltroDeFecha(null, { operator: 'on', value: '2026-12-07' }, MX)).toBe(false)
  })
})
