/**
 * Entrar, registrarse, una invitación…: no piden sesión y se llenan a mano. Si la sesión que había se termina, no se recargan ni mandan a entrar: se
 * borraría lo escrito. Una ruta que no esté aquí cuenta como panel.
 */
export const PAGINAS_PUBLICAS = /^\/(login|signup|invite\/|auth\/|admin\/accept-invitation|terms|privacy)/
