/**
 * El «intento de alta con Google»: lo que `/signup` sabe ANTES de mandar a la persona a Google y
 * que el callback necesita al volver — la versión legal que aceptó, la campaña del anuncio y los UTM.
 *
 * 🔴 Por qué existe: el viaje a Google es una REDIRECCIÓN; al volver, `/auth/google/callback` sólo
 * trae el `code`. Antes el callback mandaba sólo eso, así que quien llegaba de un anuncio y elegía
 * Google perdía la campaña (pagaba precio de lista) y el clic pagado quedaba sin atribuir. Y el
 * servidor distingue «crear mi negocio» de «entrar» precisamente por este sobre: sin él, un correo
 * desconocido recibe el 403 de siempre.
 *
 * Reglas, las mismas que `acquisition.ts`:
 *  - **Nunca rompe nada.** Un `sessionStorage` bloqueado o un JSON corrupto = no hay intento.
 *  - **Se consume UNA vez** (`tomar…` lo borra): un intento viejo no puede convertir en alta un
 *    inicio de sesión posterior desde `/login`.
 *  - **Caduca** en 30 min: lo que tarda de sobra ir a Google y volver.
 */

import { LIGA } from './ligaDelPlan'

export const GOOGLE_SIGNUP_INTENT_KEY = 'avq_google_signup_v1'
export const GOOGLE_SIGNUP_INTENT_TTL_MS = 30 * 60 * 1000

export interface GoogleSignupIntent {
  legalVersion: string
  launchCampaignCode?: string
  hybridOfferSlug?: string
  /** La clave de un plan oculto (`/signup?plan=`), como en `ligaDelPlan.ts`. */
  ligaDelPlan?: string
  utm?: Record<string, string>
  /** Host del sitio de donde llegó (`avoqado.io`), como en `acquisition.ts`. */
  referrer?: string
}

interface Guardado extends GoogleSignupIntent {
  savedAt: number
}

function almacen(): Storage | null {
  try {
    return typeof window !== 'undefined' ? (window.sessionStorage ?? null) : null
  } catch {
    return null
  }
}

export function guardarIntentoDeAltaGoogle(intento: GoogleSignupIntent, ahora: number = Date.now()): boolean {
  const s = almacen()
  if (!s) return false
  try {
    const valor: Guardado = { ...intento, savedAt: ahora }
    const raw = JSON.stringify(valor)
    s.setItem(GOOGLE_SIGNUP_INTENT_KEY, raw)
    return s.getItem(GOOGLE_SIGNUP_INTENT_KEY) === raw
  } catch {
    return false
  }
}

/**
 * Borra un intento de alta sin leerlo. Lo llama el LOGIN con Google: un intento abandonado (se fue a
 * /signup y volvió atrás) no puede viajar en un inicio de sesión normal (Codex ronda 7, P3).
 */
export function descartarIntentoDeAltaGoogle(): void {
  try {
    almacen()?.removeItem(GOOGLE_SIGNUP_INTENT_KEY)
  } catch {
    /* sin almacenamiento no hay intento que descartar */
  }
}

/** Lee y BORRA el intento. Devuelve `null` si no hay, si caducó o si está corrupto. */
export function tomarIntentoDeAltaGoogle(ahora: number = Date.now()): GoogleSignupIntent | null {
  const s = almacen()
  if (!s) return null
  let crudo: string | null = null
  try {
    crudo = s.getItem(GOOGLE_SIGNUP_INTENT_KEY)
    s.removeItem(GOOGLE_SIGNUP_INTENT_KEY)
  } catch {
    return null
  }
  if (!crudo) return null
  try {
    const g = JSON.parse(crudo) as Partial<Guardado>
    if (typeof g.legalVersion !== 'string' || !g.legalVersion) return null
    if (typeof g.savedAt !== 'number' || ahora - g.savedAt > GOOGLE_SIGNUP_INTENT_TTL_MS || g.savedAt > ahora) return null
    const utm = g.utm && typeof g.utm === 'object' && Object.keys(g.utm).length > 0 ? g.utm : undefined
    return {
      legalVersion: g.legalVersion,
      ...(typeof g.hybridOfferSlug === 'string' && /^[a-z0-9][a-z0-9-]{0,99}$/.test(g.hybridOfferSlug)
        ? { hybridOfferSlug: g.hybridOfferSlug }
        : {}),
      ...(typeof g.ligaDelPlan === 'string' && LIGA.test(g.ligaDelPlan) ? { ligaDelPlan: g.ligaDelPlan } : {}),
      ...(typeof g.launchCampaignCode === 'string' && g.launchCampaignCode ? { launchCampaignCode: g.launchCampaignCode } : {}),
      ...(utm ? { utm } : {}),
      ...(typeof g.referrer === 'string' && /^[a-z0-9.-]{1,100}$/.test(g.referrer) ? { referrer: g.referrer } : {}),
    }
  } catch {
    return null
  }
}

/**
 * 🔴 El `code` que Google devuelve es de UN solo uso, y la pantalla de regreso puede ejecutarse más de
 * una vez: StrictMode repite el efecto y el enrutador la REMONTA mientras carga la sesión (medido en
 * navegador real el 24-sep: 4 llamadas con el mismo code; la primera llevaba el alta y las demás no, y con
 * un code real la segunda falla y pinta el error encima del alta buena). Un candado dentro del componente
 * no basta —cada montaje trae el suyo—, así que vive aquí, por code, a nivel de módulo.
 *
 * Devuelve `true` sólo la PRIMERA vez que se pide canjear ese code en esta pestaña.
 */
const canjesDeEstaPestana = new Set<string>()

export function tomarTurnoParaCanjear(llave: string): boolean {
  if (canjesDeEstaPestana.has(llave)) return false
  canjesDeEstaPestana.add(llave)
  return true
}

/** Sólo para pruebas: cada prueba arranca con una pestaña «nueva». */
export function reiniciarCanjesParaPruebas(): void {
  canjesDeEstaPestana.clear()
}

/**
 * La pantalla del panel a la que iba la persona antes de «Continuar con Google» (el `returnTo` de `/login`). Google es una
 * redirección y su vuelta sólo trae el `code`: sin guardarla, quien abría una liga de un correo caía en el inicio
 * (hz:e67a0fbc:D2; antes sólo se guardaba la orden de compra, hz:77bc0e80:D42). La llave conserva su nombre viejo para que
 * una vuelta que empezó antes de publicar siga sirviendo.
 */
export const GOOGLE_RETURN_KEY = 'avoqado_google_purchase_return'

/**
 * Sólo una ruta del propio panel: una sola `/` al inicio, sin `\` ni caracteres de control (que el navegador convertiría en
 * otra página) y nunca la entrada misma (`/login`, `/signup`, `/auth/…`). Lo demás no se sigue.
 */
export function rutaDeRegresoDeGoogle(value: string | null): string | null {
  if (!value || value.length > 2048 || !value.startsWith('/') || value.startsWith('//')) return null
  for (const c of value) if (c === '\\' || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) return null
  // La ruta como la verá el enrutador: sin `//` ni segmentos `.`/`..` (que la mueven a otra), y nunca la entrada ni su alias
  // `/go/login` (Codex r1 #2 y r2 #1). Las ligas del panel nunca traen eso.
  let ruta: string
  try {
    ruta = decodeURIComponent(value.split(/[?#]/)[0])
  } catch {
    return null
  }
  if (ruta.includes('//') || ruta.split('/').some(s => s === '.' || s === '..')) return null
  if (/^\/(?:go\/)?(?:login|signup|auth)(?:\/|$)/i.test(ruta)) return null
  return value
}
