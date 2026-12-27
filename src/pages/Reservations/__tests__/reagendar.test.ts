import { describe, it, expect } from 'vitest'

import { avisosPosibles, conHorarioDeHoy, horaDelNegocioAUtc, horaQueNoExiste } from '../reagendar'

// Encargo e781ce: «Reagendar» mandaba la hora del `<input type="datetime-local">` sin zona y el
// SERVIDOR la leía en UTC: la cita quedaba 6 h antes en México.
describe('horaDelNegocioAUtc', () => {
  it('15:00 de un negocio en CDMX es 21:00 UTC', () => {
    expect(horaDelNegocioAUtc('2026-11-12T15:00', 'America/Mexico_City')).toBe('2026-11-12T21:00:00.000Z')
  })

  it('usa la zona del negocio, no la del navegador (Cancún = UTC-5)', () => {
    expect(horaDelNegocioAUtc('2026-11-12T15:00', 'America/Cancun')).toBe('2026-11-12T20:00:00.000Z')
  })

  it('vacío o inválido devuelve null', () => {
    expect(horaDelNegocioAUtc('', 'America/Mexico_City')).toBeNull()
    expect(horaDelNegocioAUtc('no-es-fecha', 'America/Mexico_City')).toBeNull()
  })

  // naa485b3: en Tijuana el 14-mar-2027 el reloj salta de 02:00 a 03:00. Luxon corría «02:30» a 03:30 sin avisar.
  it('una hora que no existe por el cambio de horario (Tijuana) devuelve null, no otra hora', () => {
    expect(horaDelNegocioAUtc('2027-03-14T02:30', 'America/Tijuana')).toBeNull()
    expect(horaQueNoExiste('2027-03-14T02:30', 'America/Tijuana')).toBe(true)
  })

  it('la de antes y después del salto, y la que pasa dos veces en noviembre, sí existen', () => {
    expect(horaDelNegocioAUtc('2027-03-14T01:59', 'America/Tijuana')).toBe('2027-03-14T09:59:00.000Z')
    expect(horaDelNegocioAUtc('2027-03-14T03:00', 'America/Tijuana')).toBe('2027-03-14T10:00:00.000Z')
    expect(horaDelNegocioAUtc('2026-11-01T01:30', 'America/Tijuana')).not.toBeNull()
    expect(horaQueNoExiste('2026-11-01T01:30', 'America/Tijuana')).toBe(false)
    expect(horaQueNoExiste('2027-03-14T02:30', 'America/Mexico_City')).toBe(false)
  })
})

it('hz:4088e050:D6: el horario de hoy entra en la reserva, salvo que la que se ve sea más nueva (Codex r2 #4)', () => {
  const vista = {
    startsAt: '2026-11-12T16:00:00.000Z',
    endsAt: '2026-11-12T17:00:00.000Z',
    duration: 60,
    updatedAt: '2026-11-01T00:00:01.000Z',
  }
  const hoy = { startsAt: '2026-11-12T16:15:00.000Z', endsAt: '2026-11-12T17:45:00.000Z', updatedAt: '2026-11-01T00:00:02.000Z' }
  expect(conHorarioDeHoy(vista, hoy)).toEqual({ ...hoy, duration: 90 })
  expect(conHorarioDeHoy(vista, { ...hoy, updatedAt: '2026-11-01T00:00:00.000Z' })).toBe(vista)
  expect(conHorarioDeHoy(vista, undefined)).toBe(vista)
})

// hz:b9e7d269:D2: sólo lo que de verdad le llega («push» no le llega a nadie); el primero es el que viene marcado.
describe('avisosPosibles', () => {
  const base = { customer: null, guestPhone: null, guestEmail: null }

  it('con teléfono y correo, los dos, y viene marcado WhatsApp', () => {
    expect(avisosPosibles({ ...base, guestPhone: '+5215551234567', guestEmail: 'a@b.com' })).toEqual(['whatsapp', 'email', 'none'])
  })

  it('sólo con teléfono, no ofrece correo', () => {
    expect(avisosPosibles({ ...base, customer: { phone: '+5215551234567', email: null } })).toEqual(['whatsapp', 'none'])
  })

  it('sólo con correo, no ofrece WhatsApp', () => {
    expect(avisosPosibles({ ...base, guestEmail: 'a@b.com' })).toEqual(['email', 'none'])
    expect(avisosPosibles({ ...base, customer: { phone: null, email: 'a@b.com' } })).toEqual(['email', 'none'])
  })

  it('sin teléfono ni correo, sin aviso', () => {
    expect(avisosPosibles(base)).toEqual(['none'])
  })
})
