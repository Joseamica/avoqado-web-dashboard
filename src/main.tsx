import { bajarTextos, detectarIdioma } from './lib/idioma'

// Keep the private document entry free of dashboard auth and analytics imports.
if (/^\/documentos(?:\/|$)/.test(window.location.pathname)) {
  void import('./pages/PublicDocuments/main')
} else {
  // Junto con el panel y no después. Quien los usa es `src/i18n.ts`, que también atiende si fallan.
  bajarTextos(detectarIdioma()).catch(() => {})
  void import('./dashboard-main')
}
