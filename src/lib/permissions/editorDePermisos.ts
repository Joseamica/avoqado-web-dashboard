/**
 * El editor de permisos de este panel (Permisos como Square 4d-1, opción 3 del founder, 15-dic; hz:a3cf9914:D28). Va en cada
 * guardado de un puesto o de un conjunto, y el SERVIDOR exige el suyo (`EDITOR_DE_PERMISOS` de
 * `avoqado-server/src/middlewares/editorDePermisosAlDia.middleware.ts`) o uno más nuevo. Una pestaña de antes recibe 409
 * PANEL_DESACTUALIZADO y no se escribe nada.
 * 🔴 Sube SÓLO junto con el del SERVIDOR, cuando una casilla cambia de significado. Agregar una casilla no lo sube.
 */
export const EDITOR_DE_PERMISOS = 2

/** El 409 de un panel viejo: releer el puesto o el conjunto no basta, hay que cargar el panel nuevo. */
export const esPanelDesactualizado = (error: any): boolean =>
  error?.response?.status === 409 && error?.response?.data?.code === 'PANEL_DESACTUALIZADO'

/** Aparte para poder probarlo (jsdom no deja cambiar `window.location`). */
export const recargarElPanel = (): void => window.location.reload()
