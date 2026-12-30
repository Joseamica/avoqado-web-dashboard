import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { bajarTextos, detectarIdioma, type Idioma } from '@/lib/idioma'

// Los textos viven en `src/locales/<idioma>/<espacio>.json`. Un archivo nuevo entra solo (`scripts/textos-por-idioma.ts`): aquí no se registra nada.

const idiomaDe = (lng: string): Idioma => {
  const corto = lng.slice(0, 2)
  return corto === 'es' || corto === 'fr' ? corto : 'en'
}

const detector = {
  type: 'languageDetector' as const,
  detect: detectarIdioma,
  init() {
    // no-op
  },
  cacheUserLanguage(lng: string) {
    try {
      localStorage.setItem('lang', lng)
    } catch (_e) {
      // ignore storage write errors (e.g., privacy mode)
    }
  },
}

async function traer(idioma: Idioma): Promise<Record<string, Record<string, unknown>>> {
  const textos = await bajarTextos(idioma)
  // `translation` es el espacio de quien llama `t('algo')` sin decir de cuál.
  return { ...textos, translation: textos.common }
}

async function agregar(idioma: Idioma): Promise<void> {
  if (i18n.hasResourceBundle(idioma, 'translation')) return
  for (const [espacio, textos] of Object.entries(await traer(idioma))) i18n.addResourceBundle(idioma, espacio, textos)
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

async function iniciar(): Promise<void> {
  const idioma = detectarIdioma()
  // Las pruebas piden textos en cualquier idioma sin esperar: ahí se cargan todos.
  const alAbrir: Idioma[] = import.meta.env.MODE === 'test' ? ['es', 'en', 'fr'] : idioma === 'fr' ? ['fr', 'en'] : [idioma]
  const recursos = await Promise.all(alAbrir.map(async i => [i, await traer(i)] as const))
  await i18n
    .use(detector)
    .use(initReactI18next)
    .init({
      resources: Object.fromEntries(recursos),
      fallbackLng: 'en',
      supportedLngs: ['en', 'es', 'fr'],
      interpolation: {
        escapeValue: false,
      },
    })
  sincronizarLangDelDocumento()
  i18n.on('languageChanged', sincronizarLangDelDocumento)

  // Cambiar de idioma baja primero sus textos, lo pida quien lo pida; si no, la pantalla enseñaría las claves. Gana el último que se pidió.
  const cambiar = i18n.changeLanguage.bind(i18n)
  let turno = 0
  i18n.changeLanguage = (lng, callback) => {
    const mio = ++turno
    if (!lng || i18n.hasResourceBundle(idiomaDe(lng), 'translation')) return cambiar(lng, callback)
    return agregar(idiomaDe(lng)).then(() => (mio === turno ? cambiar(lng, callback) : i18n.t))
  }
}

/** Antes de esto no se puede pintar: `t()` todavía no tiene textos. Lo espera `dashboard-main.tsx`. */
export const textosListos = iniciar()
if (import.meta.env.MODE === 'test') await textosListos

export default i18n
