import { describe, expect, it } from 'vitest'
import type { OperatingHours } from '@/types/reservation'
import { diaCerrado, errorDelDia, estanGuardadas, juntarSeguidas } from '../horarioDelDia'

const r = (open: string, close: string) => ({ open, close })

describe('errorDelDia', () => {
  it.each([
    ['cierra de madrugada', [r('18:00', '02:00')], null],
    ['uno tras otro, tocándose', [r('09:00', '14:00'), r('14:00', '20:00')], null],
    ['a medio escribir', [r('09:00', '14:00'), r('', '')], null],
    ['abre y cierra a la misma hora', [r('09:00', '09:00')], 'invalidTime'],
    ['encimados, en cualquier orden', [r('12:00', '20:00'), r('09:00', '14:00')], 'hoursOverlap'],
    ['el mismo dos veces', [r('09:00', '14:00'), r('09:00', '14:00')], 'hoursOverlap'],
    ['la noche no ha cerrado cuando abre el otro', [r('18:00', '02:00'), r('20:00', '23:00')], 'hoursOverlap'],
  ])('%s', (_nombre, ranges, error) => expect(errorDelDia(ranges)).toBe(error))
})

describe('diaCerrado', () => {
  const abierto = { enabled: true, ranges: [r('09:00', '17:00')] }
  const semana = Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
      .map(d => [d, abierto])
      .concat([['sunday', { enabled: false, ranges: [] }]]),
  ) as unknown as OperatingHours
  const domingo = new Date(2027, 0, 3)
  const lunes = new Date(2027, 0, 4)

  it('la fecha le gana a su día de la semana, en los dos sentidos', () => {
    expect([diaCerrado(domingo, semana), diaCerrado(lunes, semana)]).toEqual([true, false])
    const fechas = [
      { date: '2027-01-03', ...abierto },
      { date: '2027-01-04', enabled: false, ranges: [] },
    ]
    expect([diaCerrado(domingo, semana, fechas), diaCerrado(lunes, semana, fechas)]).toEqual([false, true])
  })

  it('🔴 el día que sigue a una noche se puede tocar: ahí está su 1:00, aunque ese día no abra', () => {
    const noche = { enabled: true, ranges: [r('18:00', '02:00')] }
    const cierra = { date: '2027-01-04', enabled: false, ranges: [] }
    expect(diaCerrado(lunes, semana, [{ date: '2027-01-03', ...noche }, cierra])).toBe(false)
    expect(diaCerrado(domingo, { ...semana, saturday: noche })).toBe(false)
    expect(diaCerrado(lunes, semana, [{ date: '2027-01-03', enabled: true, ranges: [r('18:00', '00:00')] }, cierra])).toBe(true)
  })

  it('sin horario de la semana, sólo cierran las fechas', () => {
    expect(diaCerrado(domingo)).toBe(false)
    expect(diaCerrado(domingo, undefined, [{ date: '2027-01-03', enabled: false, ranges: [] }])).toBe(true)
  })
})

it('juntarSeguidas: sólo días seguidos con el mismo horario, también al cambiar de mes', () => {
  const cerrado = (date: string) => ({ date, enabled: false, ranges: [] })
  const juntas = juntarSeguidas([
    ...['2027-02-28', '2027-03-01'].map(cerrado),
    { date: '2027-03-02', enabled: true, ranges: [r('10:00', '14:00')] },
    cerrado('2027-03-04'),
  ])
  expect(juntas.map(({ from, to }) => [from, to])).toEqual([
    ['2027-02-28', '2027-03-01'],
    ['2027-03-02', '2027-03-02'],
    ['2027-03-04', '2027-03-04'],
  ])
})

it('🔴 juntarSeguidas: nunca un renglón de más de 92 días, que es lo que el SERVIDOR deja quitar de una vez', () => {
  const dias = Array.from({ length: 100 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))
  const juntas = juntarSeguidas(dias.map(date => ({ date, enabled: false, ranges: [] })))
  expect(juntas.map(({ from, to }) => [from, to])).toEqual([
    ['2027-01-01', '2027-04-02'],
    ['2027-04-03', '2027-04-10'],
  ])
})

it('estanGuardadas: sólo si la lista trae todos sus días, con ese horario', () => {
  const lista = ['2099-12-31', '2100-01-01', '2100-01-02'].map(date => ({ date, enabled: false, ranges: [] }))
  const vacaciones = { from: '2099-12-31', to: '2100-01-02', enabled: false, ranges: [] }
  expect(estanGuardadas(vacaciones, lista)).toBe(true)
  expect(estanGuardadas({ ...vacaciones, to: undefined }, lista)).toBe(true)
  expect(estanGuardadas({ ...vacaciones, to: '2100-01-03' }, lista)).toBe(false)
  expect(estanGuardadas({ ...vacaciones, enabled: true, ranges: [r('09:00', '17:00')] }, lista)).toBe(false)
  expect(estanGuardadas(vacaciones, [])).toBe(false)
})
