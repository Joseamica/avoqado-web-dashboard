/**
 * Encargos: lecturas y acciones del panel.
 *
 * Sale escondida y lo decide sólo el SERVIDOR: sin `available === true` en `GET /settings` no hay menú, Configuración ni pantallas. Un error, `{}` o
 * cualquier otra cosa cuentan como que no se ofrece.
 */
import { useRef } from 'react'
import type { AxiosError } from 'axios'
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useAccess } from '@/hooks/use-access'
import { conTope, marcarViejas, useApertura, useConVieja } from '@/lib/lecturaVieja'
import { leerConPlazoTotal } from '@/lib/reintentoSinPermiso'
import {
  getCashRegisters,
  getWorkOrder,
  getWorkOrderBoard,
  getWorkOrderColumn,
  getWorkOrderHistory,
  getWorkOrderSettings,
  listWorkOrders,
  updateWorkOrderSettings,
  type FiltrosDeEncargos,
} from '@/services/workOrder.service'
import type { AjustesInput, FichaVista } from '@/types/workOrder'

export const workOrderKeys = {
  all: (venueId: string | undefined) => ['work-orders', venueId] as const,
  settings: (venueId: string | undefined) => ['work-orders', venueId, 'settings'] as const,
  list: (venueId: string | undefined, filtros: FiltrosDeEncargos) => ['work-orders', venueId, 'list', filtros] as const,
  board: (venueId: string | undefined) => ['work-orders', venueId, 'board'] as const,
  column: (venueId: string | undefined, key: string) => ['work-orders', venueId, 'column', key] as const,
  detail: (venueId: string | undefined, id: string) => ['work-orders', venueId, 'detail', id] as const,
  history: (venueId: string | undefined, id: string) => ['work-orders', venueId, 'history', id] as const,
}

/** Renglones de la lista por página. */
export const WORK_ORDERS_PAGE_SIZE = 20
/** Pasos del historial por página. */
const PASOS = 50
/** Al volver a la pestaña se releen, como la ficha: mientras tanto pudieron pagar en la caja. Aquí, sólo si ya pasaron 30 s. */
const LISTAS = { staleTime: 30_000, retry: false, refetchOnWindowFocus: true } as const

/** Sin `work-orders:read` no sale ni una petición. Con los permisos en camino la lectura cuenta como cargando: apagada parecería vacía. */
function useLectura(venueId: string | undefined) {
  const { can, isLoading } = useAccess()
  return {
    enabled: !!venueId && can('work-orders:read'),
    cargando: <Q extends { isLoading: boolean; data: unknown }>(query: Q): Q =>
      isLoading && query.data === undefined ? { ...query, isLoading: true } : query,
  }
}

/** De aquí parten las pantallas de Encargos: sin plazo, con el SERVIDOR colgado se quedarían en «Cargando…» para siempre. */
const PLAZO = 30_000

export function useWorkOrderSettings(venueId: string | undefined) {
  const { enabled, cargando } = useLectura(venueId)
  return cargando(
    useQuery({
      queryKey: workOrderKeys.settings(venueId),
      queryFn: () => getWorkOrderSettings(venueId!, { timeout: PLAZO }),
      enabled,
      retry: (veces, error) => veces < 1 && (error as { code?: string }).code !== 'ECONNABORTED',
      refetchOnWindowFocus: false,
    }),
  )
}

/**
 * Lo que el menú y Configuración necesitan saber. `ofrecidos`: el SERVIDOR la ofrece. `enElMenu`: además está prendida o le quedan encargos vivos,
 * que hay que poder terminar aunque se haya apagado. Comparte la lectura con la pantalla de ajustes: al guardar, el menú cambia sin recargar.
 * Va de fondo: nadie la pidió, así que un corte ahí ni se repite ni prende «Servidor no disponible». La pantalla de ajustes lee por su cuenta.
 */
export function useEncargosEnElMenu(
  venueId: string | undefined,
  alMontar?: { refetchOnMount: boolean; retryOnMount: boolean },
): { ofrecidos: boolean; enElMenu: boolean } {
  const { enabled } = useLectura(venueId)
  const { data } = useQuery({
    queryKey: workOrderKeys.settings(venueId),
    queryFn: () => getWorkOrderSettings(venueId!, { deFondo: true, timeout: PLAZO }),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    ...alMontar,
  })
  if (data?.available !== true) return { ofrecidos: false, enElMenu: false }
  return { ofrecidos: true, enElMenu: data.enabled === true || data.hasLive === true }
}

/**
 * La búsqueda y los filtros van en la llave: `keepPreviousData` para que teclear no desmonte la lista.
 * Ésta, el tablero y sus columnas se rinden a los 30 s si el SERVIDOR no contesta, y dejan reintentar.
 */
export function useWorkOrderList(venueId: string | undefined, filtros: FiltrosDeEncargos) {
  const { enabled, cargando } = useLectura(venueId)
  return cargando(
    useInfiniteQuery({
      queryKey: workOrderKeys.list(venueId, filtros),
      queryFn: ({ pageParam, signal }) =>
        leerConPlazoTotal(config => listWorkOrders(venueId!, { ...filtros, page: pageParam, pageSize: WORK_ORDERS_PAGE_SIZE }, config))({
          signal,
        }),
      initialPageParam: 1,
      getNextPageParam: ultima => (ultima.page * ultima.pageSize < ultima.total ? ultima.page + 1 : undefined),
      enabled,
      placeholderData: keepPreviousData,
      ...LISTAS,
    }),
  )
}

/** Con `vieja`: mientras se relee no se repinta a medias. */
export function useWorkOrderBoard(venueId: string | undefined) {
  const { enabled, cargando } = useLectura(venueId)
  const queryKey = workOrderKeys.board(venueId)
  return useConVieja(
    cargando(
      useQuery({
        queryKey,
        queryFn: leerConPlazoTotal(config => getWorkOrderBoard(venueId!, config)),
        enabled,
        ...LISTAS,
      }),
    ),
    queryKey,
  )
}

/**
 * De la segunda página en adelante: la primera ya viene en el tablero, y de a cuántas va lo dice él (`pageSize`). `pedida`: alguien tocó «Cargar más»
 * en esta columna.
 */
export function useWorkOrderColumn(venueId: string | undefined, key: string, pageSize: number, pedida: boolean) {
  const { enabled } = useLectura(venueId)
  return useInfiniteQuery({
    queryKey: workOrderKeys.column(venueId, key),
    queryFn: ({ pageParam, signal }) =>
      leerConPlazoTotal(config => getWorkOrderColumn(venueId!, key, { page: pageParam, pageSize }, config))({ signal }),
    initialPageParam: 2,
    getNextPageParam: ultima => (ultima.page * ultima.pageSize < ultima.total ? ultima.page + 1 : undefined),
    enabled: enabled && pedida,
    ...LISTAS,
  })
}

const lecturaDeLaFicha = (venueId: string, id: string) => ({
  queryKey: workOrderKeys.detail(venueId, id),
  queryFn: leerConPlazoTotal(config => getWorkOrder(venueId, id, config)),
})

/**
 * Cómo está hoy, para averiguar en qué quedó algo que falló; `undefined` si no se pudo leer en 10 s. Es la misma lectura que `useWorkOrderAction` ya
 * lanzó al fallar, si la ficha está a la vista: no se pide dos veces.
 */
export const releerFicha = (qc: QueryClient, venueId: string, id: string) =>
  conTope(qc.fetchQuery(lecturaDeLaFicha(venueId, id))).catch(() => undefined)

/** Con `vieja`: mientras se relee, la ficha no ofrece acciones. Una lectura que nunca contesta se rinde a los 30 s y deja reintentar. */
export function useWorkOrderDetail(venueId: string | undefined, id: string | undefined) {
  const { enabled, cargando } = useLectura(venueId)
  const lectura = lecturaDeLaFicha(venueId!, id ?? '')
  return useConVieja(
    cargando(
      useQuery({
        ...lectura,
        enabled: enabled && !!id,
        retry: false,
        refetchOnWindowFocus: true,
      }),
    ),
    lectura.queryKey,
  )
}

/**
 * Mientras espera en la terminal, la ficha se relee cada 5 s: nadie le avisa al panel cuando pagan ahí. Con la pestaña escondida o sin red no sale
 * ninguna, y nunca hay dos a la vez: de eso se encarga TanStack.
 *
 * Va en su propia consulta, fuera de `workOrderKeys` para que un guardado no la pida: una lectura de la ficha que falla la deja vieja y enseña su aviso;
 * ésta se calla, y la siguiente lo intenta. A la tercera seguida, o si la sesión venció, marca vieja la ficha para que lo diga la normal: «Esperando…» no
 * se queda ahí si ya no se sabe. Si mientras tanto la ficha cambió por otro lado, o alguien la marcó como vieja, lo leído se tira: puede ser de antes de
 * eso.
 */
export function useEsperaEnLaTerminal(venueId: string, id: string, pendiente: boolean) {
  const qc = useQueryClient()
  const { queryKey } = lecturaDeLaFicha(venueId, id)
  const fallos = useRef(0)
  useQuery({
    queryKey: ['work-order-at-terminal', venueId, id],
    queryFn: async ({ signal }) => {
      const antes = qc.getQueryState<FichaVista>(queryKey)
      if (antes?.fetchStatus !== 'idle') return null // ya la están leyendo
      const ficha = await getWorkOrder(venueId, id, { timeout: PLAZO, deFondo: true, signal }).catch(e => {
        const seDice = ++fallos.current >= 3 || (e as AxiosError).response?.status === 401
        if (seDice && !antes.isInvalidated) marcarViejas(qc, { queryKey })
        throw e
      })
      fallos.current = 0
      if (qc.getQueryState(queryKey) !== antes) return null
      qc.setQueryData(queryKey, ficha)
      const era = antes.data
      // Un abono no sube la versión, ni quitarla de la terminal.
      if (
        era?.version !== ficha.version ||
        era.money?.received !== ficha.money?.received ||
        era.money?.atTerminal?.since !== ficha.money?.atTerminal?.since
      )
        marcarLasDemas(qc, venueId)
      return null
    },
    enabled: pendiente,
    initialData: null,
    staleTime: 'static', // la primera, a los 5 s
    refetchInterval: 5_000,
    gcTime: 0,
    retry: false,
  })
}

/**
 * Las cajas donde puede entrar o salir efectivo ahora, para la ventana que lo pregunta. Se piden cada vez que se abre: una de hace rato ya pudo cerrarse,
 * y si es la única viene puesta. Un guardado que falla las vuelve a pedir (`useWorkOrderAction`).
 */
export function useCashRegisters(venueId: string, abierta: boolean) {
  const apertura = useApertura(abierta)
  return useQuery({
    queryKey: [...workOrderKeys.all(venueId), 'cash-registers', apertura],
    queryFn: leerConPlazoTotal(config => getCashRegisters(venueId, config)),
    enabled: abierta,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function useWorkOrderHistory(venueId: string | undefined, id: string | undefined) {
  const { enabled, cargando } = useLectura(venueId)
  return cargando(
    useInfiniteQuery({
      queryKey: workOrderKeys.history(venueId, id ?? ''),
      queryFn: ({ pageParam }) => getWorkOrderHistory(venueId!, id!, { page: pageParam, pageSize: PASOS }),
      initialPageParam: 1,
      getNextPageParam: (ultima, _paginas, pagina) => (pagina * PASOS < ultima.total ? pagina + 1 : undefined),
      enabled: enabled && !!id,
      ...LISTAS,
      retry: 1,
    }),
  )
}

/** Guarda los ajustes y deja lo que contestó el SERVIDOR a la vista. Si falla se vuelve a leer: pudo guardarse, o alguien más los cambió. */
export function useSaveWorkOrderSettings(venueId: string) {
  const qc = useQueryClient()
  const queryKey = workOrderKeys.settings(venueId)
  return useMutation({
    mutationFn: (input: AjustesInput) => updateWorkOrderSettings(venueId, input),
    onSuccess: async respuesta => {
      // Una lectura que salió antes de guardar llegaría después con lo viejo.
      await qc.cancelQueries({ queryKey })
      qc.setQueryData(queryKey, respuesta)
      marcarViejas(qc, { queryKey: workOrderKeys.board(venueId) }, { queryKey: [...workOrderKeys.all(venueId), 'column'] })
    },
    onError: () => marcarViejas(qc, { queryKey }),
  })
}

/** Cambió un encargo y su ficha ya está al día: listas, tablero, historial y ajustes, no. */
const marcarLasDemas = (qc: QueryClient, venueId: string) =>
  marcarViejas(qc, { queryKey: workOrderKeys.all(venueId), predicate: q => q.queryKey[2] !== 'detail' })

/** `guardadoSeguro` averigua desde el segundo del corte: la respuesta que se perdió y se supo después siempre tarda más. */
const LLEGO_TARDE = 1_000

/**
 * Una acción sobre un encargo: `await mutateAsync(() => sendWorkOrder(venueId, id, version))` con `try/catch`, y ahí los avisos. En las opciones de
 * `mutate` se pierden si la persona ya se fue de la pantalla: TanStack sólo las llama mientras siga montada.
 *
 * La ficha que contesta el SERVIDOR queda en `detail`; listas, tablero, historial y ajustes se vuelven a pedir, porque `hasLive` cambia al crear o
 * cancelar. Si falla, también la ficha: pudo hacerse, o alguien más la cambió. Si contestó tarde se vuelve a leer de fondo, porque es de entonces y
 * otra persona pudo cambiarla. No se hace siempre: la que acaba de contestar ya es la de ahora. Subir una foto no la contesta: eso lo lleva
 * `useGuardado`.
 */
export function useWorkOrderAction(venueId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (accion: () => Promise<FichaVista>) => accion(),
    onMutate: () => Date.now(),
    onSuccess: async (ficha, _accion, desde) => {
      const queryKey = workOrderKeys.detail(venueId, ficha.id)
      await qc.cancelQueries({ queryKey })
      qc.setQueryData(queryKey, ficha)
      marcarLasDemas(qc, venueId)
      if (Date.now() - desde >= LLEGO_TARDE) void qc.refetchQueries({ queryKey, type: 'active' })
    },
    onError: () => marcarViejas(qc, { queryKey: workOrderKeys.all(venueId) }),
  })
}
