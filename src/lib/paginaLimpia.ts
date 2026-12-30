// src/lib/paginaLimpia.ts
//
// La dirección de una página del panel, sin lo que es de un cliente: ni la llave de una liga privada ni lo que se buscó. La usan
// PostHog (`posthogPrivacy.ts`) y Google (`gtag.ts`). Sin imports: `gtag.ts` carga antes que el panel.

export const OCULTO = '[oculto]'

/** Con esto se miden los anuncios (los de `CAMPAIGN_PARAMS` de posthog-js y `oppref`, el de ChatGPT) y el alta; ningún otro parámetro sale. */
const PARAMETRO_DE_ANUNCIO =
  /^(utm_\w+|gad_source|gad_campaignid|gclid|gclsrc|gbraid|wbraid|dclid|fbclid|msclkid|ttclid|twclid|igshid|li_fat_id|rdt_cid|epik|qclid|sccid|irclid|oppref|mc_cid|_kx|oferta|hybridOffer)=/

/** Rutas cuyo último tramo abre algo sin contraseña (`router.tsx`). Desde el principio: `/venues/invite/…` es un negocio. */
const LLAVE_EN_LA_RUTA =
  /^((?:https?:\/\/[^/]+)?\/+(?:auth\/reset-password|invite|receipts\/public|reports\/settlement|book\/[^/]+\/manage)\/).+/i

/** El router abre igual `/auth/reset%2Dpassword/…`: se busca la llave en la ruta ya descifrada, y si no hay, la ruta sale tal cual. */
function descifrar(ruta: string): string {
  try {
    return decodeURIComponent(ruta)
  } catch {
    /* Un «%» suelto: se busca en la ruta como viene. */
    return ruta
  }
}

/** ¿Esta página se abre con una llave en la dirección, sin contraseña? */
export const traeLlave = (ruta: string): boolean => LLAVE_EN_LA_RUTA.test(descifrar(ruta))

const limpiarRuta = (ruta: string) => (traeLlave(ruta) ? descifrar(ruta).replace(LLAVE_EN_LA_RUTA, `$1${OCULTO}`) : ruta)

export function limpiarPagina(url: string): string {
  const [ruta, ...consulta] = url.split('#', 1)[0].split('?')
  const anuncio = consulta
    .join('?')
    .replace(/^\?+/, '')
    .split('&')
    .filter(par => PARAMETRO_DE_ANUNCIO.test(par))
  return limpiarRuta(ruta) + (anuncio.length ? `?${anuncio.join('&')}` : '')
}
