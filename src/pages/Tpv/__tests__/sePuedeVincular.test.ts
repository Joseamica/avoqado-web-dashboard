import { describe, expect, it } from 'vitest'

import { asignadasQueBloquean, llaveDeAngelPayEnOtroNegocio, sePuedeVincular } from '../deviceListPresentation'

// Caso real (30-nov-2026): la N86 de una segunda sucursal ofrecía la cuenta de AngelPay de la primera, y el SERVIDOR la
// rechazaba con ANGELPAY_LOGIN_EN_OTRO_NEGOCIO.
const SUCURSAL_A = 'venue-a'
const SUCURSAL_B = 'venue-b'

const angelpayDeA = { provider: { code: 'ANGELPAY' }, angelpayUserAccount: { venueId: SUCURSAL_A } }
const angelpayLegacy = { provider: { code: 'ANGELPAY' }, angelpayUserAccount: null }
const blumon = { provider: { code: 'BLUMON' }, angelpayUserAccount: null }
const stripe = { provider: { code: 'STRIPE' } }

describe('sePuedeVincular (lo mismo que acepta el SERVIDOR)', () => {
  it('NO ofrece en la terminal de B la cuenta de AngelPay cuyo usuario vive en A', () => {
    expect(sePuedeVincular(angelpayDeA, { brand: 'NEXGO', venueId: SUCURSAL_B })).toBe(false)
    expect(llaveDeAngelPayEnOtroNegocio(angelpayDeA, { venueId: SUCURSAL_B })).toBe(true)
  })

  it('sí la ofrece en una terminal de A', () => {
    expect(sePuedeVincular(angelpayDeA, { brand: 'NEXGO', venueId: SUCURSAL_A })).toBe(true)
    expect(llaveDeAngelPayEnOtroNegocio(angelpayDeA, { venueId: SUCURSAL_A })).toBe(false)
  })

  it('NO cruza procesador y marca: Blumon en NEXGO ni AngelPay en PAX', () => {
    expect(sePuedeVincular(blumon, { brand: 'NEXGO', venueId: SUCURSAL_A })).toBe(false)
    expect(sePuedeVincular(angelpayDeA, { brand: 'PAX', venueId: SUCURSAL_A })).toBe(false)
  })

  it('Blumon en PAX se ofrece en cualquier negocio, como hoy (el SERVIDOR no lo limita por negocio)', () => {
    expect(sePuedeVincular(blumon, { brand: 'PAX', venueId: SUCURSAL_B })).toBe(true)
  })

  it('una cuenta de AngelPay sin usuario ligado (legacy) se ofrece, como la acepta el SERVIDOR', () => {
    expect(sePuedeVincular(angelpayLegacy, { brand: 'NEXGO', venueId: SUCURSAL_B })).toBe(true)
  })

  it('un procesador sin marca obligatoria y una terminal sin marca no se filtran por marca', () => {
    expect(sePuedeVincular(stripe, { brand: 'NEXGO', venueId: SUCURSAL_A })).toBe(true)
    expect(sePuedeVincular(blumon, { brand: null, venueId: SUCURSAL_A })).toBe(true)
    // ...pero el usuario de AngelPay sigue teniendo que vivir en el negocio de la terminal
    expect(sePuedeVincular(angelpayDeA, { brand: null, venueId: SUCURSAL_B })).toBe(false)
  })

  it('la marca se compara exacta, como el SERVIDOR (una marca cruda no pasa)', () => {
    expect(sePuedeVincular(angelpayDeA, { brand: 'Nexgo', venueId: SUCURSAL_A })).toBe(false)
  })
})

describe('asignadasQueBloquean (el SERVIDOR revisa la lista completa)', () => {
  it('una PAX que ya trae una cuenta de AngelPay: bloquea cualquier vínculo nuevo, aunque la candidata sea Blumon', () => {
    const pax = { brand: 'PAX', venueId: SUCURSAL_A }
    expect(sePuedeVincular(blumon, pax)).toBe(true)
    expect(asignadasQueBloquean([angelpayDeA], pax)).toEqual([angelpayDeA])
  })

  it('una N86 de B con la cuenta de AngelPay de A ya asignada (estado viejo): también bloquea', () => {
    expect(asignadasQueBloquean([angelpayDeA], { brand: 'NEXGO', venueId: SUCURSAL_B })).toEqual([angelpayDeA])
  })

  it('con todas las asignadas en regla no bloquea nada', () => {
    expect(asignadasQueBloquean([angelpayDeA, angelpayLegacy], { brand: 'NEXGO', venueId: SUCURSAL_A })).toEqual([])
  })
})
