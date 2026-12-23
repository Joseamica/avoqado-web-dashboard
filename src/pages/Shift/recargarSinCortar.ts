import type { QueryClient, QueryFilters } from '@tanstack/react-query'

/**
 * Lo que hace el panel con el aviso de un PAGO en «Turnos»: volver a pedir la lista y el detalle sin cortar la lectura que
 * ya viaja (hz:1d10e3f9:D3, caso 1).
 *
 * - Si no hay lectura en camino, pide una vez, como siempre.
 * - Si hay una en camino, el SERVIDOR pudo leerla antes del cobro: se deja terminar (la pantalla pinta lo que trae) y en
 *   cuanto llega se pide otra. Sin esto, en la primera carga TanStack reutilizaba esa lectura vieja y el «Subtotal» no
 *   sumaba el cobro hasta recargar.
 * - No se corta: los pagos son frecuentes y, con red lenta, cortar y volver a pedir en cada uno dejaba la lista cargando
 *   sin fin. Varios avisos durante la misma lectura se juntan en una sola lectura de más (`cancelRefetch: false` las une).
 */
export async function recargarSinCortar(queryClient: QueryClient, filtro: QueryFilters): Promise<void> {
  const habiaLectura = queryClient.isFetching(filtro) > 0
  await queryClient.invalidateQueries(filtro, { cancelRefetch: false })
  if (habiaLectura) await queryClient.invalidateQueries(filtro, { cancelRefetch: false })
}
