/**
 * El editor de permisos de este panel (Permisos como Square 4d-1, opción 3 del founder, 15-dic; hz:a3cf9914:D28). Va en cada
 * guardado de un puesto o de un conjunto, y el SERVIDOR exige el suyo (`EDITOR_DE_PERMISOS` de
 * `avoqado-server/src/middlewares/editorDePermisosAlDia.middleware.ts`) o uno más nuevo. Una pestaña de antes recibe 409
 * PANEL_DESACTUALIZADO y no se escribe nada.
 * 🔴 Sube SÓLO junto con el del SERVIDOR, cuando una casilla cambia de significado. Agregar una casilla no lo sube.
 * 3 (hz:58b9ff48:D2): en un conjunto cada casilla concede sólo lo suyo (lista exacta) y los niveles abren con sus dependencias.
 * 4 (hz:e255fb63:D1): ver el contacto del cliente y entrar al panel ya no vienen incluidos; una pestaña de antes no enseña sus casillas.
 */
export const EDITOR_DE_PERMISOS = 4

/** El 409 de un panel viejo: releer el puesto o el conjunto no basta, hay que cargar el panel nuevo. */
export const esPanelDesactualizado = (error: any): boolean =>
  error?.response?.status === 409 && error?.response?.data?.code === 'PANEL_DESACTUALIZADO'

/**
 * El 409 de un conjunto que otra persona cambió mientras éste estaba abierto (EDITOR_DESACTUALIZADO, Codex 4d código r4 #4): volver
 * a guardar manda la misma lista vieja, así que la salida es la misma que la de un panel viejo: cargar la página.
 */
export const esConjuntoDesactualizado = (error: any): boolean =>
  error?.response?.status === 409 && error?.response?.data?.code === 'EDITOR_DESACTUALIZADO'

/**
 * Rechazos cuyo texto del SERVIDOR sí dice qué corregir y va en el aviso junto al título («Error al crear…»): un nombre que ya usa
 * otro conjunto (NOMBRE_REPETIDO, hz:58b9ff48:D4) y una casilla que quien guarda no puede otorgar (TECHO_DE_PERMISOS,
 * hz:76b83345:D1). El SERVIDOR nombra los permisos por su clave; `nombre` pone el de la casilla. Cualquier otro error: undefined.
 */
const CON_MOTIVO = ['NOMBRE_REPETIDO', 'TECHO_DE_PERMISOS']
export const motivoDelRechazo = (error: any, nombre: (permiso: string) => string): string | undefined =>
  CON_MOTIVO.includes(error?.response?.data?.code) ? error.response.data.message?.replace(/[\w*-]+(?::[\w*-]+)+/g, nombre) : undefined

/** Aparte para poder probarlo (jsdom no deja cambiar `window.location`). */
export const recargarElPanel = (): void => window.location.reload()
