import { describe, expect, it } from 'vitest'
import { errorDelDia, estanGuardadas, juntarSeguidas } from '../horarioDelDia'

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
