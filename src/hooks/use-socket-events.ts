import { useEffect, useRef } from 'react'
import { focusManager, useQueryClient, type QueryClient, type QueryState } from '@tanstack/react-query'
import { useSocket } from '@/context/SocketContext'

/** Lo que el SERVIDOR avisa a la sucursal cuando cambia una venta: se abre, se cobra, se le agrega o quita algo, se reembolsa, se
 *  cancela o se borra. (`updateDashboard`, el aviso que esperaban Historial de ventas y Transacciones, nunca lo mandó: hz:15ec4b14:D3). */
const AVISOS = ['order_created', 'order_updated', 'order_deleted', 'payment_completed'] as const
/** Un cobro manda varios avisos y cada producto agregado manda el suyo: se juntan en una lectura, que sale a más tardar 2 s después
 *  del PRIMERO (una racha larga no la va empujando). */
const ESPERA_ENTRE_LECTURAS_MS = 2_000
/** Con más de una página cargada cada relectura las pide TODAS (10 páginas, 10 peticiones): quien ya bajó 100 renglones espera más. */
const ESPERA_CON_VARIAS_PAGINAS_MS = 15_000
/** Respaldo para lo que llega sin aviso: el pago manual de otro panel, una liga de pago, la comisión (se calcula después del aviso) y
 *  una sucursal abierta por liga directa, porque el socket entra a la de la sesión (hz:nube0000:na9ffc0c). */
const RELECTURA_DE_RESPALDO_MS = 60_000

/**
 * Quien ya bajó más allá de la primera página está revisando: su lista se queda quieta, con los números de cuando la abrió, hasta que
 * toque «Actualizar» (como X, Google Cloud Logs y Square; hz:15ec4b14:D2, dirección r8). Releer varias páginas mientras el negocio vende
 * juntaba renglones y números de momentos distintos. Va en el `enabled` de la lista: apagada no la relee nadie, y «cargar más» sí funciona.
 */
export const estaEnPausa = (lista: Pick<QueryState, 'data' | 'fetchMeta'> | undefined) =>
  ((lista?.data as { pages?: unknown[] } | undefined)?.pages?.length ?? 0) > 1 || lista?.fetchMeta?.fetchMore !== undefined

function cuantoEsperar(queryClient: QueryClient, venueId: string | undefined, familias: readonly string[]) {
  const aLaVista = familias.flatMap(familia => queryClient.getQueryCache().findAll({ queryKey: [familia, venueId], type: 'active' }))
  const variasPaginas = aLaVista.some(q => ((q.state.data as { pages?: unknown[] } | undefined)?.pages?.length ?? 0) > 1)
  return variasPaginas ? ESPERA_CON_VARIAS_PAGINAS_MS : ESPERA_ENTRE_LECTURAS_MS
}

/**
 * Se invalidan (nunca `refetch()`, que cancela la lectura en curso: con avisos más seguidos que las respuestas la pantalla se quedaba
 * fija, y además pide lo que está apagado con `enabled`). Si ya iba una lectura, pudo salir antes del cambio: al terminar se pide otra.
 * Cada familia por su lado: una atorada no detiene ni repite a las demás.
 */
function releerFamilias(queryClient: QueryClient, venueId: string | undefined, familias: readonly string[]) {
  familias.forEach(familia => {
    const queryKey = [familia, venueId]
    const pedir = () => queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false })
    const enVuelo = queryClient.isFetching({ queryKey, type: 'active' }) > 0
    void pedir().then(() => {
      if (enVuelo) setTimeout(pedir, cuantoEsperar(queryClient, venueId, familias))
    })
  })
}

/** «Actualizar», o tras un cambio hecho en este mismo panel: que lo relean Historial de ventas y Transacciones, sin esperar al respaldo.
 *  Historial de ventas vuelve a empezar por su primera página, esté o no en pausa: si sólo se releyera, quien siguiera bajando a media
 *  lectura la cancelaba y la venta que acababa de borrar se quedaba a la vista (Codex D2 r9 · H2). Lo que ya iba en camino contó antes. */
export function releerVentasYPagos(queryClient: QueryClient, venueId: string) {
  void queryClient.cancelQueries({ queryKey: ['orders-summary', venueId] })
  void queryClient.resetQueries({ queryKey: ['orders-infinite', venueId] })
  releerFamilias(queryClient, venueId, ['orders-infinite', 'orders-summary', 'pay-later-summary', 'payments-infinite', 'payments-summary'])
}

/**
 * Las lecturas de ventas de una pantalla se ponen al día solas cuando el SERVIDOR avisa un cambio en la sucursal, y cada minuto por si
 * algo llegó sin aviso.
 *
 * @param venueId La sucursal; sin ella no escucha nada (también sirve para apagarlo sin permiso).
 * @param familias El primer elemento de las llaves de TanStack que se releen: `[familia, venueId, …]`. Sólo se piden las que están a la vista.
 * @returns `releer`, para un botón «Reintentar».
 */
export function useSocketEvents(venueId: string | undefined, familias: readonly string[]) {
  const queryClient = useQueryClient()
  const { socket, joinVenueRoom, leaveVenueRoom } = useSocket()

  const releer = () => releerFamilias(queryClient, venueId, familias)
  const actual = useRef({ familias, releer })
  actual.current = { familias, releer }

  useEffect(() => {
    if (!venueId || !socket) return
    let pendiente: ReturnType<typeof setTimeout> | undefined
    const programar = () => {
      // Viejas AL INSTANTE, sin pedir nada todavía: si se pasa a otra pantalla que usa la misma lectura antes de los 2 s, la vuelve a pedir.
      actual.current.familias.forEach(familia => void queryClient.invalidateQueries({ queryKey: [familia, venueId], refetchType: 'none' }))
      if (pendiente !== undefined) return
      pendiente = setTimeout(
        () => {
          pendiente = undefined
          actual.current.releer()
        },
        cuantoEsperar(queryClient, venueId, actual.current.familias),
      )
    }
    const alAvisar = (e: { venueId?: string } | undefined) => {
      if (!e?.venueId || e.venueId === venueId) programar()
    }
    joinVenueRoom(venueId)
    AVISOS.forEach(aviso => socket.on(aviso, alAvisar))
    // Un aviso pudo perderse mientras el socket estaba caído.
    socket.on('connect', programar)
    return () => {
      AVISOS.forEach(aviso => socket.off(aviso, alAvisar))
      socket.off('connect', programar)
      leaveVenueRoom(venueId)
      // Un aviso pendiente es de ESTA sucursal: no se lee con la de después (ni al desmontar).
      clearTimeout(pendiente)
    }
    // `joinVenueRoom` y `leaveVenueRoom` estrenan identidad en cada pintada del proveedor, y sólo dependen de `socket`: con ellas aquí
    // se rehacía la suscripción y se perdía el aviso pendiente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, venueId, queryClient])

  useEffect(() => {
    if (!venueId) return
    // Sólo con la pestaña a la vista; al volver a ella releen solas (`refetchOnWindowFocus`) o en la siguiente vuelta.
    const respaldo = setInterval(() => {
      if (focusManager.isFocused()) actual.current.releer()
    }, RELECTURA_DE_RESPALDO_MS)
    return () => clearInterval(respaldo)
  }, [venueId])

  return releer
}
