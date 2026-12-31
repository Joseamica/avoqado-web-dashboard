import { bajarTextos, idiomaAlAbrir } from './lib/idioma'

// Keep the private document entry free of dashboard auth and analytics imports.
if (/^\/documentos(?:\/|$)/.test(window.location.pathname)) {
  void import('./pages/PublicDocuments/main')
} else {
  // Aparte y primero: así mide desde el inicio, sin esperar a que baje el panel.
  void import('./lib/gtag').then(({ anotarPagina }) => anotarPagina())
  // Junto con el panel y no después. Quien los usa es `src/i18n.ts`, que también atiende si fallan.
  bajarTextos(idiomaAlAbrir()).catch(() => {})
  void import('./dashboard-main')
}
