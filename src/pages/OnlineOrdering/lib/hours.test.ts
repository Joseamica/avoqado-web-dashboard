import { describe, it, expect } from 'vitest'
import { defaultWeek, encimadoDelDia, overnightNotes, validateWeek } from './hours'

const week = (friday: { open: string; close: string }[], enabled = true) => ({ ...defaultWeek(), friday: { enabled, ranges: friday } })

describe('hours', () => {
  it('semana por omisión es válida y sin madrugadas', () => {
    expect(validateWeek(defaultWeek())).toEqual([])
    expect(overnightNotes(defaultWeek())).toEqual([])
  })
  it('null (sin horario) no valida nada', () => {
    expect(validateWeek(null)).toEqual([])
    expect(overnightNotes(null)).toEqual([])
  })
  it('09:00–09:00 es error', () => {
    expect(validateWeek(week([{ open: '09:00', close: '09:00' }]))).toEqual(['sameTime'])
  })
  it('día abierto sin rangos y rango vacío son error; día cerrado sin rangos no', () => {
    expect(validateWeek(week([]))).toEqual(['dayNeedsRange'])
    expect(validateWeek(week([{ open: '', close: '' }]))).toEqual(['incompleteRange'])
    expect(validateWeek(week([], false))).toEqual([])
  })
  it('09:00–09:00 no genera nota de madrugada', () => {
    expect(overnightNotes(week([{ open: '09:00', close: '09:00' }]))).toEqual([])
  })
  it('viernes 22:00–02:00 cierra el sábado a las 2:00', () => {
    const w = week([{ open: '22:00', close: '02:00' }])
    expect(validateWeek(w)).toEqual([])
    expect(overnightNotes(w)).toEqual([{ day: 'friday', nextDay: 'saturday', close: '2:00' }])
  })
  it('domingo en madrugada cierra el lunes', () => {
    const w = { ...defaultWeek(), sunday: { enabled: true, ranges: [{ open: '20:00', close: '01:30' }] } }
    expect(overnightNotes(w)).toEqual([{ day: 'sunday', nextDay: 'monday', close: '1:30' }])
  })
})

describe('encimadoDelDia: el mismo criterio que el servidor (hz:dfe25992:D33)', () => {
  const conSabado = (cierre: string, sabado: { open: string; close: string }[], abierto = true) => ({
    ...week([{ open: '18:00', close: cierre }]),
    saturday: { enabled: abierto, ranges: sabado },
  })
  it('viernes 18:00 a 2:00 y sábado a la 1:00: se enciman; a las 2:00 en punto se tocan y se vale', () => {
    expect(encimadoDelDia(conSabado('02:00', [{ open: '01:00', close: '05:00' }]), 'friday')).toBe('saturday')
    expect(encimadoDelDia(conSabado('02:00', [{ open: '02:00', close: '05:00' }]), 'friday')).toBeNull()
  })
  it('un sábado cerrado no estorba, y cerrar a las 12 de la noche tampoco', () => {
    expect(encimadoDelDia(conSabado('02:00', [{ open: '01:00', close: '05:00' }], false), 'friday')).toBeNull()
    expect(encimadoDelDia(conSabado('00:00', [{ open: '00:00', close: '05:00' }]), 'friday')).toBeNull()
  })
  it('la noche del domingo llega al lunes', () => {
    const w = { ...defaultWeek(), sunday: { enabled: true, ranges: [{ open: '20:00', close: '10:00' }] } }
    expect(encimadoDelDia(w, 'sunday')).toBe('monday')
  })
  it('dos turnos del mismo día', () => {
    expect(encimadoDelDia(week([{ open: '09:00', close: '14:00' }, { open: '13:00', close: '18:00' }]), 'friday')).toBe('friday')
    expect(encimadoDelDia(week([{ open: '18:00', close: '02:00' }, { open: '17:00', close: '19:00' }]), 'friday')).toBe('friday')
    expect(encimadoDelDia(week([{ open: '09:00', close: '14:00' }, { open: '18:00', close: '02:00' }]), 'friday')).toBeNull()
  })
  it('🔴 abrir de 0:00 a 2:00 el mismo día que cierra a las 2:00 del siguiente: son madrugadas distintas', () => {
    const turnos = [{ open: '00:00', close: '02:00' }, { open: '12:00', close: '14:00' }, { open: '18:00', close: '02:00' }]
    expect(encimadoDelDia({ ...week(turnos), saturday: { enabled: false, ranges: [] } }, 'friday')).toBeNull()
  })
  it('lo que falta por llenar no se marca', () => {
    expect(encimadoDelDia(week([{ open: '18:00', close: '02:00' }, { open: '', close: '' }]), 'friday')).toBeNull()
  })
})
