import { beforeEach, describe, expect, it } from 'vitest'
import {
  GOOGLE_SIGNUP_INTENT_KEY,
  GOOGLE_SIGNUP_INTENT_TTL_MS,
  guardarIntentoDeAltaGoogle,
  rutaDeRegresoDeGoogle,
  tomarIntentoDeAltaGoogle,
} from '../googleSignupIntent'

function almacenFalso() {
  const datos = new Map<string, string>()
  Object.defineProperty(window, 'sessionStorage', {
    value: {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    },
    writable: true,
    configurable: true,
  })
  return datos
}

describe('intento de alta con Google', () => {
  let datos: Map<string, string>
  beforeEach(() => {
    datos = almacenFalso()
  })

  it('lo que se guarda antes de ir a Google vuelve igual al regresar', () => {
    guardarIntentoDeAltaGoogle(
      {
        legalVersion: 'v1',
        hybridOfferSlug: 'septiembre-flex',
        ligaDelPlan: 'Zx_9-aQ4bT7kLm2NpR5sWd',
        launchCampaignCode: 'POS22MX',
        utm: { utm_source: 'google' },
        referrer: 'avoqado.io',
      },
      1000,
    )
    expect(tomarIntentoDeAltaGoogle(2000)).toEqual({
      legalVersion: 'v1',
      hybridOfferSlug: 'septiembre-flex',
      ligaDelPlan: 'Zx_9-aQ4bT7kLm2NpR5sWd',
      launchCampaignCode: 'POS22MX',
      utm: { utm_source: 'google' },
      referrer: 'avoqado.io',
    })
  })

  it('un referrer alterado (no es un host) no viaja al servidor', () => {
    datos.set(GOOGLE_SIGNUP_INTENT_KEY, JSON.stringify({ legalVersion: 'v1', referrer: 'https://x.com/<script>', savedAt: 1000 }))
    expect(tomarIntentoDeAltaGoogle(2000)).toEqual({ legalVersion: 'v1' })
  })

  it.each(['con espacio', 'x'.repeat(65), '', 7, null])('una liga alterada (%j) no viaja, y el alta con Google sigue', ligaDelPlan => {
    datos.set(GOOGLE_SIGNUP_INTENT_KEY, JSON.stringify({ legalVersion: 'v1', ligaDelPlan, savedAt: 1000 }))
    expect(tomarIntentoDeAltaGoogle(2000)).toEqual({ legalVersion: 'v1' })
  })

  it('🔴 se consume UNA vez: un intento viejo no convierte en alta un inicio de sesión posterior', () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' }, 1000)
    expect(tomarIntentoDeAltaGoogle(2000)).not.toBeNull()
    expect(tomarIntentoDeAltaGoogle(3000)).toBeNull()
  })

  it('🔴 caduca: pasado el plazo ya no es un alta', () => {
    guardarIntentoDeAltaGoogle({ legalVersion: 'v1' }, 0)
    expect(tomarIntentoDeAltaGoogle(GOOGLE_SIGNUP_INTENT_TTL_MS + 1)).toBeNull()
  })

  it('sin versión legal no hay intento (sin casilla no hay alta)', () => {
    datos.set(GOOGLE_SIGNUP_INTENT_KEY, JSON.stringify({ savedAt: 1000, launchCampaignCode: 'X' }))
    expect(tomarIntentoDeAltaGoogle(2000)).toBeNull()
  })

  it('un valor corrupto no revienta: simplemente no hay intento', () => {
    datos.set(GOOGLE_SIGNUP_INTENT_KEY, '{no es json')
    expect(tomarIntentoDeAltaGoogle(2000)).toBeNull()
  })

  it('un sessionStorage bloqueado no revienta ni al guardar ni al leer', () => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new Error('bloqueado')
      },
      configurable: true,
    })
    expect(() => guardarIntentoDeAltaGoogle({ legalVersion: 'v1' })).not.toThrow()
    expect(tomarIntentoDeAltaGoogle()).toBeNull()
  })
})

// hz:e67a0fbc:D2: la pantalla a la que iba la persona antes de «Continuar con Google». Antes sólo valía la orden de compra.
describe('rutaDeRegresoDeGoogle', () => {
  it.each([
    '/venues/tienda-qa/settings/billing/subscriptions',
    '/wl/venues/tienda-qa/reservations/settings?x=1#citas',
    '/venues/tienda-qa/inventory/purchase-orders/c123456789012345678901234',
    '/invite/tok-a',
    '/support/whatsapp',
    '/organizations/org-1/settings',
  ])('acepta una ruta del propio panel: %s', ruta => {
    expect(rutaDeRegresoDeGoogle(ruta)).toBe(ruta)
  })

  it.each([
    null,
    '',
    'venues/sin-diagonal',
    'https://otra-pagina.com/venues/x',
    '//otra-pagina.com',
    '/\\otra-pagina.com',
    '/\totra-pagina.com',
    '/\n/otra-pagina.com',
    '/login?returnTo=%2Fvenues%2Fx',
    '/login',
    '/signup',
    '/auth/google/callback?code=x',
    '/LOGIN',
    '/./login',
    '/venues/../auth/google/callback?code=x',
    '/%6Cogin',
    '/%2e/signup',
    '/%E0%A4%A',
    '/venues//../login',
    '/venues/x//y',
    '/venues/./x',
    '/venues/%2e%2e/login',
    '/go/login',
    '/' + 'a'.repeat(2048),
  ])('rechaza lo que no es una pantalla del panel o vuelve a la entrada: %s', ruta => {
    expect(rutaDeRegresoDeGoogle(ruta)).toBeNull()
  })
})
