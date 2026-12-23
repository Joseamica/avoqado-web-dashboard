import type { QueryClient, QueryFilters } from '@tanstack/react-query'

/**
 * Lo que hace el panel cuando llega el aviso en vivo de un turno (abierto o cerrado): volver a pedirle al SERVIDOR lo que
 * está en pantalla. El aviso no trae importes; las cifras sólo salen de esa lectura, que el SERVIDOR protege con «Ver turnos».
 *
 * Antes de pedir se cancela la lectura que estuviera en camino: salió antes del aviso y traería el turno como estaba.
 */
export async function recargarTrasAviso(queryClient: QueryClient, filtro: QueryFilters): Promise<void> {
  await queryClient.cancelQueries(filtro)
  await queryClient.invalidateQueries(filtro)
}
