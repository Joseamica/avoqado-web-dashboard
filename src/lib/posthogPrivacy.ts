// src/lib/posthogPrivacy.ts
//
// Lo que sale hacia PostHog no lleva datos de los clientes de un negocio. posthog-js manda solo, en cada clic, la dirección
// completa del enlace, el texto del botón y sus atributos; y en cada evento, la dirección de la página. Ahí viajaban ligas
// privadas (el pase de un cliente, un documento), nombres y teléfonos elegidos de una lista y lo que se escribe en un buscador.
//
// Regla: pasa lo que se sabe que es de la app; lo demás se tapa. Una pantalla nueva queda cubierta sin hacer nada.
import i18next from 'i18next'
import type { CaptureResult, PostHog } from 'posthog-js'

export const OCULTO = '[oculto]'
const TEXTO_OCULTO = `text="${OCULTO}"`

/** Con esto se miden los anuncios (los de `CAMPAIGN_PARAMS` de posthog-js) y el alta; ningún otro parámetro sale. */
const PARAMETRO_DE_ANUNCIO =
  /^(utm_\w+|gad_source|gclid|gclsrc|gbraid|wbraid|dclid|fbclid|msclkid|ttclid|twclid|igshid|li_fat_id|rdt_cid|epik|qclid|sccid|irclid|mc_cid|_kx|oferta|hybridOffer)=/

/** Rutas cuyo último tramo abre algo sin contraseña (`router.tsx`). Desde el principio: `/venues/invite/…` es un negocio. */
const LLAVE_EN_LA_RUTA =
  /^((?:https?:\/\/[^/]+)?\/+(?:auth\/reset-password|invite|receipts\/public|reports\/settlement|book\/[^/]+\/manage)\/).+/i

/** Atributos que escribe la app, nunca un dato. Los demás (aria-label, title, value, data-*…) sólo pasan si su texto es de la app. */
const ATRIBUTO_DE_LA_APP =
  /^(nth-child|nth-of-type|attr_id|attr__(id|class|type|role|name|target|rel|tabindex|disabled|data-(tour|testid|state|slot|side|align|orientation)|aria-(expanded|selected|checked|pressed|haspopup|hidden|disabled|current)))$/

/** El router abre igual `/auth/reset%2Dpassword/…`: se busca la llave en la ruta ya descifrada, y si no hay, la ruta sale tal cual. */
function limpiarRuta(ruta: string): string {
  let clara = ruta
  try {
    clara = decodeURIComponent(ruta)
  } catch {
    /* Un «%» suelto: se busca en la ruta como viene. */
  }
  return LLAVE_EN_LA_RUTA.test(clara) ? clara.replace(LLAVE_EN_LA_RUTA, `$1${OCULTO}`) : ruta
}

function limpiarPagina(url: string): string {
  const [ruta, ...consulta] = url.split('#', 1)[0].split('?')
  const anuncio = consulta
    .join('?')
    .replace(/^\?+/, '')
    .split('&')
    .filter(par => PARAMETRO_DE_ANUNCIO.test(par))
  return limpiarRuta(ruta) + (anuncio.length ? `?${anuncio.join('&')}` : '')
}

function limpiarEnlace(href: string): string {
  try {
    const url = new URL(href, window.location.href)
    if (url.origin === window.location.origin && url.protocol !== 'blob:') return limpiarPagina(url.pathname + url.search)
    return /^https?:$/.test(url.protocol) ? url.origin : url.protocol
  } catch {
    return OCULTO
  }
}

// Igual que `makeSafeText` de posthog-js, para comparar lo mismo con lo mismo.
const normalizar = (texto: string) => texto.replace(/\s+/g, ' ').trim().slice(0, 255)

let textos = { idioma: '', propios: new Set<string>() }

/** Los ejemplos de un campo («Juan Pérez», «cliente@correo.com») no cuentan: hay clientes que se llaman así. */
const NOMBRE_DE_EJEMPLO = /name\w*placeholder/i
const CORREO = /^\S+@\S+$/

/** ¿Es un texto de la app (de `src/locales`)? El de un cliente no está ahí, y uno con un dato adentro («Hola, Ana») tampoco coincide. */
function esTextoDeLaApp(texto: string): boolean {
  const idioma = i18next.resolvedLanguage ?? i18next.language ?? ''
  if (textos.idioma !== idioma) {
    const propios = new Set<string>()
    const juntar = (valor: unknown) => {
      if (typeof valor === 'string') CORREO.test(valor) || propios.add(normalizar(valor))
      else if (valor && typeof valor === 'object') Object.entries(valor).forEach(([llave, v]) => NOMBRE_DE_EJEMPLO.test(llave) || juntar(v))
    }
    juntar(i18next.getDataByLanguage(idioma))
    textos = { idioma, propios }
  }
  return textos.propios.has(normalizar(texto))
}

const limpiarTexto = (texto: string) => (!texto || esTextoDeLaApp(texto) ? texto : OCULTO)

/**
 * `$elements_chain` es una sola cadena: `button.clase:attr__title="…"text="…";div:…`, con las comillas de adentro como `\"`.
 * Si algún texto del botón no es de la app, se tapan todos: una clienta «Flor» se llama igual que un ícono, pero junto va su teléfono.
 */
function limpiarCadena(cadena: string): string {
  const limpia = cadena.replace(
    /(attr__[^="]+|attr_id|href|text|nth-child|nth-of-type)="((?:\\"|[^"])*)"/g,
    (todo, nombre: string, valor: string) => {
      const texto = valor.replace(/\\"/g, '"')
      if (/href$/.test(nombre)) return `${nombre}="${limpiarEnlace(texto)}"`
      return ATRIBUTO_DE_LA_APP.test(nombre) || limpiarTexto(texto) === texto ? todo : `${nombre}="${OCULTO}"`
    },
  )
  return limpia.includes(TEXTO_OCULTO) ? limpia.replace(/\btext="(?:\\"|[^"])*"/g, TEXTO_OCULTO) : limpia
}

/** Para `before_send`: limpia el evento ahí mismo. */
export function limpiarEventoDePostHog(event: CaptureResult): void {
  for (const props of [event.properties, event.properties?.$set, event.properties?.$set_once, event.$set, event.$set_once]) {
    if (!props) continue
    for (const [nombre, valor] of Object.entries(props)) {
      if (typeof valor !== 'string') continue
      if (nombre === '$external_click_url') props[nombre] = limpiarEnlace(valor)
      else if (nombre === '$elements_chain') props[nombre] = limpiarCadena(valor)
      else if (nombre === '$el_text') props[nombre] = limpiarTexto(valor)
      else if (/^\$.*(url|referrer|pathname)$/.test(nombre)) props[nombre] = limpiarPagina(valor)
    }
  }
  // Lo mismo que `$elements_chain`, en lista y sin limpiar. PostHog usa la cadena; esto es de versiones viejas.
  if (event.properties?.$elements_chain) delete event.properties.$elements
  if (event.properties?.$el_text && event.properties.$elements_chain?.includes(TEXTO_OCULTO)) event.properties.$el_text = OCULTO
}

/**
 * PostHog guarda la primera página de la visita y la manda también al pedir sus funciones (`/flags`), que no pasa por `before_send`.
 * Se limpia donde la guarda. Esa consulta no se apaga: la encuesta del alta la necesita para salir.
 */
export function limpiarPrimeraPagina(posthog: Pick<PostHog, 'get_property' | 'register'>): void {
  const primera = posthog.get_property('$initial_person_info') as { r?: string; u?: string } | undefined
  if (!primera) return
  const limpia = { r: primera.r && limpiarPagina(primera.r), u: primera.u && limpiarPagina(primera.u) }
  if (limpia.r !== primera.r || limpia.u !== primera.u) posthog.register({ $initial_person_info: limpia })
}
