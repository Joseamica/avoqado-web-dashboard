// Quien se agrega sólo con PIN recibe un correo interno de relleno (`tpv-<negocio>-<hora>-<azar>@internal.avoqado.io`).
// Es la misma regla que `isTPVOnlyEmail` del SERVIDOR. Ninguna pantalla debe enseñarlo: no es un correo real ni sirve para nada.
export const SIN_CORREO = 'Sin correo'
export const SIN_CORREO_CON_PIN = 'Sin correo · entra con PIN'

export function esCorreoDeRelleno(correo: string | null | undefined): boolean {
  const c = correo?.trim().toLowerCase()
  return !!c && c.startsWith('tpv-') && c.endsWith('@internal.avoqado.io')
}

/**
 * Lo que se enseña en lugar del correo. Si es de relleno: «Sin correo · entra con PIN» sólo cuando se SABE que la persona tiene
 * PIN (`conPin === true`); donde el PIN no se conoce o no hay, sólo «Sin correo» (nunca se promete un PIN que quizá no existe).
 */
export function correoParaMostrar(correo: string | null | undefined, conPin?: boolean | null): string {
  if (esCorreoDeRelleno(correo)) return conPin === true ? SIN_CORREO_CON_PIN : SIN_CORREO
  return correo ?? ''
}

/**
 * A dónde manda «Verifica tu correo». El de relleno NO va en la dirección (se ve en la barra y queda en el historial, p. ej. al
 * impersonar): sin `?email=` la pantalla lo toma de la sesión y enseña «Esta cuenta no tiene correo».
 */
export function rutaVerificarCorreo(correo: string): string {
  return esCorreoDeRelleno(correo) ? '/auth/verify-email' : `/auth/verify-email?email=${encodeURIComponent(correo)}`
}
