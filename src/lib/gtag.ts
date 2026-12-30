import { limpiarPagina, traeLlave } from './paginaLimpia'
import { isPrivateDocumentPage } from './privateDocumentPage'

// src/lib/gtag.ts
//
// Etiquetas de anuncios y medición: Google (Analytics y Ads), ChatGPT Ads y Meta. El panel es destino de anuncios
// (anuncio → landing → «Empieza ahora» → /signup), así que las lleva para saber de cuál vino cada alta.
// Medir nunca rompe la app: si un bloqueador las tumba, no hacen nada.

/** GA4 «Avoqado»: todo el uso del panel. */
const GA_PRODUCTO = 'G-RHVHM6V578'
/** GA4 «Avoqado Web», la de marketing: sólo recibe las conversiones (alta y primer cobro). */
const GA_MARKETING = 'G-F6JCDF9K3P'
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

/** Páginas que en el mismo segundo pueden pasar a una invitación: la vuelta de Google y el login que regresa a ella. */
const pasaAUnaLlave = ({ pathname, search }: Location): boolean =>
  /^\/auth\/google\/callback/i.test(pathname) || traeLlave(new URLSearchParams(search).get('returnTo') ?? '')

/**
 * Carga Google y ChatGPT Ads, una sola vez. La llama `main.tsx` antes que el panel, y `anotarPagina` si la primera página no se podía.
 *
 * 🔴 No en páginas que se abren con una llave en la dirección (cambiar contraseña, invitación, recibo…): Google Ads y ChatGPT
 * mandan la ruta real de la página aunque se les dé otra (medido el 29-dic). Tampoco en las que pasan a una mientras bajan sus
 * scripts, salvo para contar un alta (`esAlta`): la de Google se cuenta en esa vuelta y sigue a `/setup`.
 */
export function cargarEtiquetas(esAlta = false): void {
  if (typeof window === 'undefined') return
  const { hostname, pathname } = window.location
  const w = window as unknown as Ventana
  if (w.gtag || isPrivateDocumentPage() || traeLlave(pathname) || (!esAlta && pasaAUnaLlave(window.location))) return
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
  paginaAnotada = ''
  conversionesPendientes = 0
  decirPagina()
  gtag('js', new Date())
  gtag('config', GA_PRODUCTO)
  gtag('config', GOOGLE_ADS)
  prepararMarketing()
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

/** En cada cambio de página del panel (`App.tsx`). */
export function anotarPagina(): void {
  if (typeof window === 'undefined') return
  if (!(window as unknown as Ventana).gtag) return cargarEtiquetas()
  decirPagina()
  prepararMarketing()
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

const MARKETING_CALLADA = `ga-disable-${GA_MARKETING}`
let conversionesPendientes = 0

/** La configura la primera vez; ya configurada, sólo la vuelve a prender. */
function prenderMarketing(): void {
  const w = window as unknown as Record<string, boolean | undefined>
  const primera = w[MARKETING_CALLADA] === undefined
  w[MARKETING_CALLADA] = false
  if (primera) gtag('config', GA_MARKETING, { send_page_view: false })
}

function callarMarketing(): void {
  if (conversionesPendientes === 0) (window as unknown as Record<string, boolean>)[MARKETING_CALLADA] = true
}

/**
 * Deja lista y callada la propiedad de marketing donde puede haber una conversión (alta y configuración).
 *
 * 🔴 Esa propiedad trae prendida la «medición mejorada»: desde que se configura manda sola cada página, búsqueda y enlace de
 * salida, con su dirección completa (el WhatsApp a un cliente, con su nombre y su pase), y no obedece a `anotarPagina`. Por eso sólo
 * escucha mientras manda una conversión, y se configura desde antes: con internet lento, configurarla al pagar mandaba también lo
 * que se estuviera buscando cuando por fin bajaba su script. Configurarla ya callada no sirve: nunca termina de cargar.
 */
function prepararMarketing(): void {
  if (!/^\/(signup|setup)\b/i.test(window.location.pathname)) return
  if ((window as unknown as Record<string, boolean | undefined>)[MARKETING_CALLADA] !== undefined) return
  prenderMarketing()
  gtag('get', GA_MARKETING, 'session_id', callarMarketing)
}

/** Manda una conversión a la propiedad de marketing y la vuelve a callar. */
function convertir(evento: string, datos: Record<string, unknown>): void {
  if (typeof window === 'undefined' || isPrivateDocumentPage()) return
  cargarEtiquetas(true)
  conversionesPendientes++
  prenderMarketing()
  gtag('event', evento, {
    send_to: GA_MARKETING,
    ...datos,
    // Google avisa una vez por etiqueta, y las otras dos avisan antes de que ésta mande: apagar ahí pierde la conversión.
    event_callback: (etiqueta: string) => {
      if (etiqueta !== GA_MARKETING) return
      conversionesPendientes--
      callarMarketing()
    },
  })
}

/**
 * Fire the GA4 `sign_up` event when an account is created. Mark `sign_up` as a
 * conversion in GA4 → it imports into Google Ads via the linked account, so
 * ad-driven signups attribute without a separate native Ads conversion action.
 */
export function trackSignup(method = 'email', launchOfferCode?: string): void {
  convertir('sign_up', { method, ...(launchOfferCode ? { launch_offer_code: launchOfferCode } : {}) })
  // ChatGPT Ads. Va AQUÍ y no en las pantallas porque esta función ya es el embudo único de las
  // dos puertas del alta — correo y Google —, así que una sola línea cubre ambas y no pueden
  // divergir con el tiempo. Se llama DESPUÉS de crear la cuenta: un correo que ya existe no llega.
  oaiq('measure', 'registration_completed', { type: 'customer_action' })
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
  convertir('purchase', { value: valueMXN, currency: 'MXN', items: [{ item_id: launchOfferCode ?? 'plan' }] })
}
