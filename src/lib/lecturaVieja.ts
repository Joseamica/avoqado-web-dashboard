import { useCallback, useState, useSyncExternalStore } from 'react'
import {
  notifyManager,
  useQueryClient,
  type InvalidateQueryFilters,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import type { EstadoDeCarga } from '@/lib/falloDeCarga'

/** Espera 10 s como mucho. `undefined`: se acabó la espera; la lectura sigue por su cuenta. */
export const conTope = <T>(lectura: Promise<T>): Promise<T | undefined> =>
  Promise.race([lectura, new Promise<undefined>(listo => setTimeout(listo, 10_000))])

type Cuales = Pick<InvalidateQueryFilters, 'queryKey' | 'predicate' | 'refetchType'>

/**
 * Marca como viejo lo que cuelga de `cuales` y lo vuelve a pedir; se puede esperar. Una lectura que salió antes de guardar llegaría con el dato de antes y
 * quitaría la marca. `invalidateQueries` releva sola a la que está a la vista y ya tenía datos; aquí se cortan las otras dos: la primera de todas y la de
 * una pantalla que ya no está. A mano no se corta ninguna más: soltaría, con lo de antes, a quien la está esperando (hz:fefe1a4f:D4, Codex código r17 #1).
 */
export function invalidarLecturas(qc: QueryClient, cuales: Cuales) {
  void qc.cancelQueries({ ...cuales, predicate: q => (cuales.predicate?.(q) ?? true) && (q.state.data === undefined || !q.isActive()) })
  return qc.invalidateQueries(cuales)
}

/** Algo se guardó: lo que lo enseña queda marcado como viejo y se vuelve a pedir. No se espera: la ventana se cierra ya. */
export function marcarViejas(qc: QueryClient, ...cuales: Cuales[]) {
  for (const c of cuales) void invalidarLecturas(qc, c)
}

/**
 * Agrega `vieja` a una consulta: desde que algo la marcó hasta que llega una lectura BUENA (si falla o no hay red, sigue vieja). Una relectura normal de
 * fondo no la marca, salvo que falle (TanStack la da por vieja); que falle «Cargar más» no: lo que ya se veía no cambió. También lo es la página anterior
 * mientras llega la que se pidió. Lo que copia estos datos para empezar otra captura se apaga mientras tanto: con lo viejo, el segundo guardado deshacía
 * el primero (hz:fefe1a4f:D4). Lo que se apaga dice por qué: `Actualizando` y `AvisoDeCarga` con esta misma consulta. Su lectura va con
 * `leerConPlazoTotal`: una que nunca contesta falla a los 30 s y ofrece «Reintentar»; así nada se queda apagado sin salida ni hace falta cortar una buena.
 */
export function useConVieja<T extends { isPlaceholderData: boolean; isEnabled: boolean; isFetchNextPageError?: boolean }>(
  query: T,
  queryKey: QueryKey,
): T & { vieja: boolean } {
  const qc = useQueryClient()
  const marcada = useSyncExternalStore(useCacheDe(qc), () => !!qc.getQueryState(queryKey)?.isInvalidated)
  // Apagada no espera nada: nadie la va a releer (las clases de un periodo que ya cerró, una pestaña sin abrir).
  return { ...query, vieja: query.isEnabled && ((marcada && !query.isFetchNextPageError) || query.isPlaceholderData) }
}

const useCacheDe = (qc: QueryClient) =>
  useCallback((avisar: () => void) => qc.getQueryCache().subscribe(notifyManager.batchCalls(avisar)), [qc])

let aperturas = 0
/**
 * Un número nuevo cada vez que una ventana se abre. Va al final de la llave de lo que llena su formulario (con `gcTime: 0`: la de una apertura pasada ya no
 * le sirve a nadie): así no lo llena nada leído antes de abrirla, ni una lectura que ya venía en camino (hz:2cf27d4c:D3).
 */
export function useApertura(open: boolean): number {
  const [apertura, setApertura] = useState(() => ({ open, numero: ++aperturas }))
  if (apertura.open !== open) setApertura({ open, numero: open ? ++aperturas : apertura.numero })
  return apertura.numero
}

/** Marcada y sin su propio aviso: la que falló o espera la red ya lo trae. */
const porActualizar = ({ state: s }: Query) =>
  s.isInvalidated && s.fetchStatus !== 'paused' && !(s.status === 'error' && s.fetchStatus === 'idle')

/**
 * Las consultas a la vista que cuelgan de `queryKey`, como una sola para `Actualizando`: una pantalla con varias (las páginas de una lista, sus
 * sugerencias) apaga botones por cualquiera de ellas.
 */
export function useLecturasViejas(queryKey: QueryKey): EstadoDeCarga {
  const qc = useQueryClient()
  const cuales = { queryKey, type: 'active', predicate: porActualizar } as const
  const vieja = useSyncExternalStore(useCacheDe(qc), () => qc.getQueryCache().findAll(cuales).length > 0)
  return { vieja, isFetching: vieja, isError: false, isPaused: false, error: null, refetch: () => qc.refetchQueries(cuales) }
}
