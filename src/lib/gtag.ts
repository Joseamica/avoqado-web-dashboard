import { limpiarPagina, traeLlave } from './paginaLimpia'
import { isPrivateDocumentPage } from './privateDocumentPage'

// src/lib/gtag.ts
//
// Etiquetas de anuncios y medición: Google (Analytics y Ads), ChatGPT Ads y Meta. El panel es destino de anuncios
// (anuncio → landing → «Empieza ahora» → /signup), así que las lleva para saber de cuál vino cada alta.
// Medir nunca rompe la app: si un bloqueador las tumba, no hacen nada.

/** GA4 «Avoqado»: todo el uso del panel. */
const GA_PRODUCTO = 'G-RHVHM6V578'
const GOOGLE_ADS = 'AW-18201754401'

type Ventana = {
  dataLayer?: unknown[]
  gtag?: (...a: unknown[]) => void
  oaiq?: ((...a: unknown[]) => void) & { q?: unknown[] }
}

function agregarScript(src: string): void {
  const script = document.createElement('script')
  script.async = true
  script.src = src
  document.head.appendChild(script)
}

/**
 * ¿Esta página se abre con una llave en la dirección (cambiar contraseña, invitación, recibo…), o en el mismo segundo puede pasar a
 * una (la vuelta de Google y el login que regresa a una invitación)?
 *
 * 🔴 Ahí ni se cargan las etiquetas ni se cuenta nada: Google Ads, ChatGPT y Meta mandan la ruta real aunque se les dé otra, y Google
 * lee la de esta página también desde `/medicion` (medido el 29 y 30-dic).
 */
const paginaConLlave = ({ pathname, search }: Location): boolean =>
  traeLlave(pathname) || /^\/auth\/google\/callback/i.test(pathname) || traeLlave(new URLSearchParams(search).get('returnTo') ?? '')

/** Altas y cobros que se cuentan al llegar a la siguiente página sin llave. */
const porContar: (() => void)[] = []

function contar(manda: () => void): void {
  porContar.push(manda)
  anotarPagina()
}

/**
 * ChatGPT recuerda lo que se escribe en los formularios de la pestaña y manda su huella con el alta («coincidencia avanzada»). Quien
 * ya usó el panel ahí pudo escribir los datos de un cliente.
 */
let usoElPanel = false

/** Carga Google y ChatGPT Ads, una sola vez, en la primera página que se pueda. */
function cargarEtiquetas(): void {
  const { hostname } = window.location
  const w = window as unknown as Ventana
  if (w.gtag || isPrivateDocumentPage() || paginaConLlave(window.location)) return
  if (/^(localhost|127\.0\.0\.1|192\.168\..*|.*\.local)$/.test(hostname)) return

  w.dataLayer = w.dataLayer || []
  w.gtag = function () {
    // Google exige el objeto `arguments`, no un arreglo.
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer?.push(arguments)
  }
  gtag('consent', 'default', {
    ad_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'granted',
    analytics_storage: 'granted',
    functionality_storage: 'granted',
    security_storage: 'granted',
  })
  decirPagina()
  gtag('js', new Date())
  gtag('config', GA_PRODUCTO)
  gtag('config', GOOGLE_ADS)
  agregarScript(`https://www.googletagmanager.com/gtag/js?id=${GA_PRODUCTO}`)

  // 🔴 ChatGPT SÓLO en producción (lista blanca, no «todo menos local»): en otro dominio, un alta de PRUEBA mandaría un
  // `registration_completed` falso a la campaña. Encola, así que un `measure` antes de que baje su script no se pierde.
  if (hostname !== 'dashboard.avoqado.io') return
  const cola: NonNullable<Ventana['oaiq']> = function () {
    // eslint-disable-next-line prefer-rest-params
    ;(cola.q = cola.q || []).push(arguments)
  }
  w.oaiq = w.oaiq || cola
  oaiq('init', { pixelId: 'CKPpCFauLQSBNmoD6g1hBw' })
  agregarScript('https://bzrcdn.openai.com/sdk/oaiq.min.js')
}

let paginaAnotada = ''

/** Le dice a Google en qué página está, ya sin datos de clientes. Si no, la lee sola y completa. */
function decirPagina(): void {
  const pagina = limpiarPagina(window.location.href)
  if (pagina === paginaAnotada) return
  paginaAnotada = pagina
  gtag('set', { page_location: pagina, page_referrer: limpiarPagina(document.referrer) })
}

/** Al abrir (`main.tsx`, antes que el panel) y en cada cambio de página (`App.tsx`). */
export function anotarPagina(): void {
  if (typeof window === 'undefined') return
  if (!/^\/($|login|signup|setup|onboarding|auth|invite)/i.test(window.location.pathname)) usoElPanel = true
  cargarEtiquetas()
  if ((window as unknown as Ventana).gtag) decirPagina()
  if (!paginaConLlave(window.location)) porContar.splice(0).forEach(manda => manda())
}

function gtag(...args: unknown[]): void {
  if (typeof window === 'undefined' || isPrivateDocumentPage()) return
  const w = window as unknown as { gtag?: (...a: unknown[]) => void }
  try {
    w.gtag?.(...args)
  } catch {
    /* never break the app for analytics */
  }
}

/**
 * Píxel de ChatGPT Ads (OpenAI). Mismo patrón que `gtag`: si un bloqueador
 * de anuncios lo tumba, o no existe (local), no hace nada.
 */
function oaiq(...args: unknown[]): void {
  if (typeof window === 'undefined' || isPrivateDocumentPage()) return
  const w = window as unknown as { oaiq?: (...a: unknown[]) => void }
  try {
    w.oaiq?.(...args)
  } catch {
    /* medir nunca rompe la app */
  }
}

const META_PIXEL_ID = '986897617411127'

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push: Fbq
  loaded: boolean
  version: string
}

/**
 * Píxel de Meta (Facebook e Instagram Ads). NO se carga al abrir, como el de ChatGPT: el DASHBOARD es una app con datos de
 * los negocios y el script de Meta no tiene nada que hacer en cada pantalla. Se carga aquí, la primera vez que se le pide
 * algo (hoy sólo al nacer una cuenta), y sólo en producción: local y pruebas no ensucian la campaña.
 * `autoConfig` apagado: Meta no lee por su cuenta botones ni datos de la página.
 */
function fbq(...args: unknown[]): void {
  if (typeof window === 'undefined' || isPrivateDocumentPage() || window.location.hostname !== 'dashboard.avoqado.io') return
  const w = window as unknown as { fbq?: Fbq; _fbq?: Fbq }
  try {
    if (!w.fbq) {
      // El cargador oficial de Meta: una cola que fbevents.js vacía cuando termina de llegar.
      const cola = function (...a: unknown[]) {
        if (cola.callMethod) cola.callMethod(...a)
        else cola.queue.push(a)
      } as Fbq
      cola.push = cola
      cola.loaded = true
      cola.version = '2.0'
      cola.queue = []
      w.fbq = cola
      w._fbq ??= cola
      const script = document.createElement('script')
      script.async = true
      script.src = 'https://connect.facebook.net/en_US/fbevents.js'
      document.head.appendChild(script)
      cola('set', 'autoConfig', false, META_PIXEL_ID)
      cola('init', META_PIXEL_ID)
    }
    w.fbq(...args)
  } catch {
    /* medir nunca rompe la app */
  }
}

/**
 * Una conversión para la propiedad de marketing de Google (`G-F6JCDF9K3P`).
 *
 * 🔴 Esa etiqueta nunca corre en una página del panel: trae prendida la «medición mejorada» y manda sola búsquedas y enlaces de salida
 * con su dirección completa (el WhatsApp a un cliente, con su nombre y su pase). Callarla después no alcanza: junta lo que pasa
 * mientras y lo manda con la siguiente conversión (medido el 29-dic). Por eso sale de una página vacía, `public/medicion.html`.
 */
function convertir(evento: string, datos: Record<string, string | undefined>): void {
  if (typeof window === 'undefined' || isPrivateDocumentPage()) return
  if (!(window as unknown as Ventana).gtag) return
  try {
    const pagina = limpiarPagina(window.location.href)
    const dato = new URLSearchParams({ evento, pagina })
    for (const [llave, valor] of Object.entries(datos)) if (valor) dato.set(llave, valor)
    const marco = document.createElement('iframe')
    marco.hidden = true
    marco.referrerPolicy = 'no-referrer'
    // Sin `.html`: Cloudflare Pages lo quita, y `_headers` abre sólo esta ruta. El anuncio va en su dirección porque Google guarda el
    // clic leyéndola.
    marco.src = `${window.location.origin}/medicion${new URL(pagina).search}#${dato}`
    document.body.appendChild(marco)
  } catch {
    /* medir nunca rompe la app */
  }
}

/**
 * Fire the GA4 `sign_up` event when an account is created. Mark `sign_up` as a
 * conversion in GA4 → it imports into Google Ads via the linked account, so
 * ad-driven signups attribute without a separate native Ads conversion action.
 */
export function trackSignup(method = 'email', launchOfferCode?: string): void {
  contar(() => avisarAlta(method, launchOfferCode))
}

function avisarAlta(method: string, launchOfferCode?: string): void {
  convertir('sign_up', { method, oferta: launchOfferCode })
  // ChatGPT Ads. Va AQUÍ y no en las pantallas porque esta función ya es el embudo único de las
  // dos puertas del alta — correo y Google —, así que una sola línea cubre ambas y no pueden
  // divergir con el tiempo. Se llama DESPUÉS de crear la cuenta: un correo que ya existe no llega.
  if (!usoElPanel) oaiq('measure', 'registration_completed', { type: 'customer_action' })
  // Meta: `Lead`, el MISMO evento que manda el formulario de la LANDING al crear la cuenta (GTM, tag 56). Así una campaña
  // que optimiza por «Lead» cuenta igual a quien se registra aquí, sin cambiar nada en Meta.
  fbq('track', 'Lead')
}

/**
 * La conversión de DINERO: el primer cobro del plan (§4.5). `sign_up` mide registros; esto mide
 * pagos, que es lo que un anuncio de «$22 al mes» tiene que optimizar.
 *
 * 🔴 `value` va en PESOS, no en centavos: GA4 lo interpreta en la moneda de `currency`, y mandar
 * centavos infla el valor de cada conversión 100 veces y arruina la puja de Ads. El llamador
 * convierte una sola vez, desde los centavos que devolvió el servidor.
 */
export function trackPurchase(valueMXN: number, launchOfferCode?: string): void {
  contar(() => convertir('purchase', { valor: String(valueMXN), oferta: launchOfferCode }))
}
