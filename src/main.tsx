// Keep the private document entry free of dashboard auth and analytics imports.
if (/^\/documentos(?:\/|$)/.test(window.location.pathname)) {
  void import('./pages/PublicDocuments/main')
} else {
  // Aparte y primero: así mide desde el inicio, sin esperar a que baje el panel.
  void import('./lib/gtag').then(({ cargarEtiquetas }) => cargarEtiquetas())
  void import('./dashboard-main')
}
