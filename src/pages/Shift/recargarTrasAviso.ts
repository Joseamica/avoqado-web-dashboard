import type { QueryClient, QueryFilters } from '@tanstack/react-query'

/**
 * Lo que hace el panel cuando llega el aviso en vivo de un turno (abierto o cerrado).
 *
 * El aviso no trae importes ni dice quién puede verlo: sólo avisa que algo cambió. Aquí se vuelve a pedir lo que el
 * SERVIDOR protege con «Ver turnos» y se contesta si lo entregó. El recuadro («Turno Cerrado · <nombre>») sólo se pinta
 * con un `true`: quien ya no tiene el permiso no ve nada (aunque el panel aún lo tenga guardado), y el recuadro sale
 * junto con la pantalla ya al día.
 *
 * Antes de pedir se cancela la lectura que estuviera en camino: salió antes del aviso y traería el turno como estaba.
 */
export async function recargarTrasAviso(queryClient: QueryClient, filtro: QueryFilters): Promise<boolean> {
  await queryClient.cancelQueries(filtro)
  await queryClient.invalidateQueries(filtro)
  const enPantalla = queryClient.getQueryCache().findAll({ ...filtro, type: 'active' })
  return enPantalla.length > 0 && enPantalla.every(consulta => consulta.state.status === 'success')
}
