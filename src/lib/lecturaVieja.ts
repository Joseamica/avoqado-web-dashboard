import { useCallback, useSyncExternalStore } from 'react'
import { notifyManager, useQueryClient, type InvalidateQueryFilters, type QueryClient, type QueryKey } from '@tanstack/react-query'

/** Espera 10 s como mucho. `undefined`: se acabó la espera; la lectura sigue por su cuenta. */
export const conTope = <T,>(lectura: Promise<T>): Promise<T | undefined> =>
  Promise.race([lectura, new Promise<undefined>(listo => setTimeout(listo, 10_000))])

/**
 * Algo se guardó: lo que lo enseña queda marcado como viejo y se vuelve a pedir. No se espera: la ventana se cierra ya. Antes se cortan las lecturas que
 * venían en camino: una que salió antes de guardar llegaría con el dato de antes y quitaría la marca.
 */
export function marcarViejas(qc: QueryClient, ...cuales: Pick<InvalidateQueryFilters, 'queryKey' | 'predicate'>[]) {
  for (const c of cuales) {
    void qc.cancelQueries(c)
    void qc.invalidateQueries(c)
  }
}

/**
 * Agrega `vieja` a una consulta: desde que algo la marcó hasta que llega una lectura BUENA (si falla o no hay red, sigue vieja). Una relectura normal de
 * fondo no la marca, salvo que falle (TanStack la da por vieja); que falle «Cargar más» no: lo que ya se veía no cambió. También lo es la página anterior
 * mientras llega la que se pidió. Lo que copia estos datos para empezar otra captura se apaga mientras tanto: con lo viejo, el segundo guardado deshacía
 * el primero (hz:fefe1a4f:D4). La pantalla pone además su aviso de carga, o quedaría apagado sin decir por qué.
 */
export function useConVieja<T extends { isPlaceholderData: boolean; isFetchNextPageError?: boolean }>(query: T, queryKey: QueryKey): T & { vieja: boolean } {
  const qc = useQueryClient()
  const marcada = useSyncExternalStore(
    useCallback(avisar => qc.getQueryCache().subscribe(notifyManager.batchCalls(avisar)), [qc]),
    () => !!qc.getQueryState(queryKey)?.isInvalidated,
  )
  return { ...query, vieja: (marcada && !query.isFetchNextPageError) || query.isPlaceholderData }
}
