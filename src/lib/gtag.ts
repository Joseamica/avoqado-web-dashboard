import { isPrivateDocumentPage } from './privateDocumentPage'

// src/lib/gtag.ts
//
// Helpers for the Google tag (gtag.js) loaded in index.html — Google Ads
// (AW-18201754401) + GA4 (G-F6JCDF9K3P). The dashboard is an ad-conversion
// destination (ads → landing → "Empieza ahora" → /signup), so it must carry the
// Google tag and fire the signup event to attribute paid conversions.
//
// Undefined-safe: no-ops if gtag isn't present (SSR / blocked by an ad blocker).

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
 * Píxel de ChatGPT Ads (OpenAI), cargado en index.html. Mismo patrón que `gtag`: si un bloqueador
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
 * Píxel de Meta (Facebook e Instagram Ads). NO va en index.html como el de ChatGPT: el DASHBOARD es una app con datos de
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
 * Fire the GA4 `sign_up` event when an account is created. Mark `sign_up` as a
 * conversion in GA4 → it imports into Google Ads via the linked account, so
 * ad-driven signups attribute without a separate native Ads conversion action.
 */
export function trackSignup(method = 'email', launchOfferCode?: string): void {
  // Configure the MARKETING property just-in-time — it is intentionally NOT
  // configured in index.html, so daily dashboard usage sends NOTHING to it
  // (general usage goes to the product property G-RHVHM6V578 instead).
  // send_page_view:false so this JIT config emits no page_view; the shared
  // .avoqado.io cookies keep the ad-click session/attribution intact.
  gtag('config', 'G-F6JCDF9K3P', { send_page_view: false })
  // sign_up is the ONE event that must land in marketing so it keeps importing
  // into Google Ads as a conversion.
  gtag('event', 'sign_up', { send_to: 'G-F6JCDF9K3P', method, ...(launchOfferCode ? { launch_offer_code: launchOfferCode } : {}) })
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
  gtag('config', 'G-F6JCDF9K3P', { send_page_view: false })
  gtag('event', 'purchase', {
    send_to: 'G-F6JCDF9K3P',
    value: valueMXN,
    currency: 'MXN',
    items: [{ item_id: launchOfferCode ?? 'plan' }],
  })
}
