/**
 * Entrar, registrarse, una invitación, el recibo donde el cliente factura…: no piden sesión y se llenan a mano. Si la sesión que había se termina, no
 * se recargan ni mandan a entrar: se borraría lo escrito. `routes/__tests__/paginasPublicas.test.ts` la compara con las rutas.
 */
export const PAGINAS_PUBLICAS =
  /^\/(login|signup|invite\/|auth\/|admin\/accept-invitation|terms|privacy|receipts\/public\/|reports\/settlement\/|book\/)/i
