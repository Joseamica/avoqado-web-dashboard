import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { bajarTextos, detectarIdioma, type Espacios, type Idioma, type Textos } from '@/lib/idioma'

// Los textos viven en `src/locales/<idioma>/<espacio>.json`. Un archivo nuevo entra solo (`scripts/textos-por-idioma.ts`): aquí no se registra nada.

const idiomaDe = (lng: string): Idioma => {
  const corto = lng.slice(0, 2)
  return corto === 'es' || corto === 'fr' ? corto : 'en'
}

const recordar = (lng: string) => {
  try {
    localStorage.setItem('lang', lng)
  } catch (_e) {
    // ignore storage write errors (e.g., privacy mode)
  }
}

/** `translation` es el espacio de quien llama `t('algo')` sin decir de cuál. */
const conComun = (espacios: Espacios): Espacios => ({ ...espacios, translation: espacios.common ?? {} })

/** Los idiomas que ya bajaron completos. Del inglés puede haber sólo el respaldo de otro. */
const completos = new Set<Idioma>()

async function agregar(idioma: Idioma): Promise<void> {
  if (completos.has(idioma)) return
  const { textos, respaldo } = await bajarTextos(idioma)
  for (const [lng, espacios] of [
    ['en', respaldo],
    [idioma, textos],
  ] as const)
    for (const [espacio, contenido] of Object.entries(conComun(espacios))) i18n.addResourceBundle(lng, espacio, contenido, true, true)
  completos.add(idioma)
}

/**
 * Mantiene <html lang> igual al idioma de la app.
 *
 * Estaba fijo en "en" dentro de index.html y nadie lo actualizaba, asi que un dashboard en
 * espanol se anunciaba como ingles: los lectores de pantalla lo leian con voz inglesa, el
 * navegador ofrecia traducir la pagina, y la particion silabica al cortar renglon era la
 * equivocada.
 */
const sincronizarLangDelDocumento = (lng?: string) => {
  if (typeof document === 'undefined') return
  const idioma = (lng || i18n.language || 'es').split('-')[0]
  if (document.documentElement.lang !== idioma) document.documentElement.lang = idioma
}

const RECARGA = 'textos-recarga'

/** Al abrir, sin textos no hay nada que pintar: se recarga UNA vez (pudo salir otra versión) y, si vuelve a fallar, se queda la espera de
 * `index.html`, que ya ofrece «Volver a cargar». No usa la ventana de 30 s de `lazyWithRetry`: con internet lento cada intento tarda más que eso. */
function textosDeArranque(idioma: Idioma): Promise<Textos> {
  return bajarTextos(idioma).catch(() => {
    try {
      if (navigator.onLine && !sessionStorage.getItem(RECARGA)) {
        sessionStorage.setItem(RECARGA, '1')
        window.location.reload()
      }
    } catch {
      // sin sessionStorage no habría con qué frenar un bucle
    }
    return new Promise<never>(() => {})
  })
}

async function iniciar(): Promise<void> {
  // Se decide una sola vez: otra pestaña puede cambiar el idioma guardado mientras bajan los textos de éste.
  const idioma = detectarIdioma()
  recordar(idioma)
  const { textos, respaldo } = await textosDeArranque(idioma)
  try {
    sessionStorage.removeItem(RECARGA)
  } catch {
    // sin sessionStorage tampoco se guardó
  }
  await i18n.use(initReactI18next).init({
    lng: idioma,
    resources: { en: conComun(respaldo), [idioma]: conComun(textos) },
    fallbackLng: 'en',
    supportedLngs: ['en', 'es', 'fr'],
    interpolation: {
      escapeValue: false,
    },
  })
  completos.add(idioma)
  sincronizarLangDelDocumento()
  i18n.on('languageChanged', lng => {
    recordar(lng)
    sincronizarLangDelDocumento(lng)
  })

  // Cambiar de idioma baja primero sus textos, lo pida quien lo pida; si no, la pantalla enseñaría las claves. Gana el último que se pidió.
  const cambiar = i18n.changeLanguage.bind(i18n)
  let turno = 0
  i18n.changeLanguage = (lng, callback) => {
    const mio = ++turno
    if (!lng || completos.has(idiomaDe(lng))) return cambiar(lng, callback)
    return agregar(idiomaDe(lng)).then(() => (mio === turno ? cambiar(lng, callback) : i18n.t))
  }

  // Las pruebas piden textos en cualquier idioma sin esperar: ahí se cargan todos.
  if (import.meta.env.MODE === 'test') await Promise.all((['es', 'en', 'fr'] as const).map(agregar))
}

/** Antes de esto no se puede pintar: `t()` todavía no tiene textos. Lo espera `dashboard-main.tsx`. */
export const textosListos = iniciar()
if (import.meta.env.MODE === 'test') await textosListos

export default i18n
