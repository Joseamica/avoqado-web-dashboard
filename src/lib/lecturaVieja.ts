import { useCallback, useSyncExternalStore } from 'react'
import {
  notifyManager,
  useQueryClient,
  type InvalidateQueryFilters,
  type Query,
  type QueryCache,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import type { EstadoDeCarga } from '@/lib/falloDeCarga'

/** Espera 10 s como mucho. `undefined`: se acabó la espera; la lectura sigue por su cuenta. */
export const conTope = <T>(lectura: Promise<T>): Promise<T | undefined> =>
  Promise.race([lectura, new Promise<undefined>(listo => setTimeout(listo, 10_000))])

/** A los 15 s sin respuesta se puede volver a pedir: una conexión que se queda abierta sin contestar ni falla ni se pausa. */
export const PARA_REINTENTAR_MS = 15_000

/** Cuándo salió la lectura que va en camino de cada consulta: TanStack no lo dice. */
const salieron = new WeakMap<Query, number>()
const vigiladas = new WeakSet<QueryCache>()
function vigilar(cache: QueryCache) {
  if (vigiladas.has(cache)) return
  vigiladas.add(cache)
  cache.getAll().forEach(q => salieron.set(q, Date.now()))
  cache.subscribe(e => {
    // `continue`: esperaba la red y apenas sale.
    if (e.type === 'updated' && (e.action.type === 'fetch' || e.action.type === 'continue')) salieron.set(e.query, Date.now())
  })
}
const desdeDe = (q?: Query) => (q && q.state.fetchStatus !== 'idle' ? salieron.get(q) : undefined)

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
 * el primero (hz:fefe1a4f:D4). Lo que se apaga dice por qué: `Actualizando` y `AvisoDeCarga` con esta misma consulta.
 */
export function useConVieja<T extends { isPlaceholderData: boolean; isFetchNextPageError?: boolean; refetch: () => unknown }>(
  query: T,
  queryKey: QueryKey,
): T & { vieja: boolean; desde?: number } {
  const qc = useQueryClient()
  const cache = useCacheDe(qc)
  const desde = useSyncExternalStore(cache, () => desdeDe(qc.getQueryCache().find({ queryKey, exact: true })))
  const marcada = useSyncExternalStore(cache, () => {
    const s = qc.getQueryState(queryKey)
    return !!s?.isInvalidated && !(s.status === 'pending' && s.fetchStatus === 'idle') // apagada y nunca pedida: no hay nada viejo a la vista
  })
  // Si la consulta aún no tiene un dato propio, TanStack reutiliza la petición que sigue en camino: sin cortarla, «Reintentar» no pediría nada.
  const refetch = () => {
    void qc.cancelQueries({ queryKey, exact: true })
    return query.refetch()
  }
  return { ...query, refetch: refetch as T['refetch'], desde, vieja: (marcada && !query.isFetchNextPageError) || query.isPlaceholderData }
}

const useCacheDe = (qc: QueryClient) =>
  useCallback(
    (avisar: () => void) => {
      vigilar(qc.getQueryCache())
      return qc.getQueryCache().subscribe(notifyManager.batchCalls(avisar))
    },
    [qc],
  )

/** Marcada y sin su propio aviso: la que falló o espera la red ya lo trae. */
const porActualizar = ({ state: s }: Query) =>
  s.isInvalidated && s.fetchStatus !== 'paused' && !(s.status === 'error' && s.fetchStatus === 'idle')

/**
 * Las consultas a la vista que cuelgan de `queryKey`, como una sola para `Actualizando`: una pantalla con varias (las páginas de una lista, sus
 * sugerencias) apaga botones por cualquiera de ellas. «Reintentar» pide sólo las que ya tardaron: cortar una que acaba
 * de salir tiraría una respuesta buena.
 */
export function useLecturasViejas(queryKey: QueryKey): EstadoDeCarga {
  const qc = useQueryClient()
  const cuales = () => qc.getQueryCache().findAll({ queryKey, type: 'active', predicate: porActualizar })
  const cache = useCacheDe(qc)
  const vieja = useSyncExternalStore(cache, () => cuales().length > 0)
  const desde = useSyncExternalStore(cache, () =>
    cuales().reduce<number | undefined>((a, q) => Math.min(a ?? Infinity, desdeDe(q) ?? Infinity), undefined),
  )
  const refetch = () => {
    const tardaron = new Set(cuales().filter(q => Date.now() - (desdeDe(q) ?? 0) >= PARA_REINTENTAR_MS))
    const filtro = { predicate: (q: Query) => tardaron.has(q) }
    void qc.cancelQueries(filtro)
    return qc.refetchQueries(filtro)
  }
  return { vieja, desde: desde === Infinity ? undefined : desde, isFetching: vieja, isError: false, isPaused: false, error: null, refetch }
}
