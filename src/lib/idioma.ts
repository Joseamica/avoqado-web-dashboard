// Lo mínimo para pedir los textos ANTES de que baje el resto del panel: `main.tsx` lo usa y no debe arrastrar i18next.
export type Idioma = 'es' | 'en' | 'fr'
export type Espacios = Record<string, Record<string, unknown>>
/** `respaldo`: el inglés de lo que falta en ese idioma. */
export type Textos = { textos: Espacios; respaldo: Espacios }

const esIdioma = (valor: string): valor is Idioma => valor === 'es' || valor === 'en' || valor === 'fr'

/** `?lang=`, luego lo que la persona eligió y luego su navegador. */
function detectarIdioma(): Idioma {
  // `?lang=` gana sobre todo lo demas: es como llega alguien invitado desde
  // fuera del dashboard —el correo de bienvenida del alta por landing, que va
  // en espanol— y ahi el idioma correcto lo sabe quien mando el enlace, no el
  // navegador de quien lo abre.
  try {
    const pedido = (new URLSearchParams(window.location.search).get('lang') || '').slice(0, 2)
    if (esIdioma(pedido)) return pedido
  } catch (_e) {
    // una URL rara nunca debe impedir que cargue la app
  }
  try {
    const guardado = (localStorage.getItem('lang') || '').slice(0, 2)
    if (guardado === 'es' || guardado === 'en') return guardado
  } catch (_e) {
    // ignore storage read errors (e.g., privacy mode)
  }
  return (navigator.languages?.[0] || navigator.language || '').startsWith('es') ? 'es' : 'en'
}

export const recordar = (lng: string) => {
  try {
    localStorage.setItem('lang', lng)
  } catch (_e) {
    // ignore storage write errors (e.g., privacy mode)
  }
}

let alAbrir: Idioma | undefined
/** Se decide y se guarda una sola vez, al abrir: si otra pestaña lo cambia mientras baja ésta, ni se bajan dos ni se pisa lo elegido allá. */
export function idiomaAlAbrir(): Idioma {
  if (!alAbrir) recordar((alAbrir = detectarIdioma()))
  return alAbrir
}

const ARCHIVOS: Record<Idioma, () => Promise<{ default: Textos }>> = {
  es: () => import('virtual:textos/es'),
  en: () => import('virtual:textos/en'),
  fr: () => import('virtual:textos/fr'),
}

let bajando = 0
/** Mientras sea cierto, un `vite:preloadError` puede ser de los textos, y ése lo atiende quien los pidió. */
export const bajandoTextos = () => bajando > 0

/** El archivo de un idioma. El navegador lo baja una sola vez aunque se pida varias. */
export const bajarTextos = async (idioma: Idioma): Promise<Textos> => {
  bajando++
  try {
    return (await ARCHIVOS[idioma]()).default
  } finally {
    bajando--
  }
}
