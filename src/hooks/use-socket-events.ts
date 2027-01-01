import { useEffect, useRef } from 'react'
import { focusManager, useQueryClient, type Query, type QueryClient, type QueryState } from '@tanstack/react-query'
import { useSocket } from '@/context/SocketContext'
import { salesSummaryKeys } from '@/services/reports/salesSummary.service'

/** Lo que el SERVIDOR avisa a la sucursal cuando cambia una venta: se abre, se cobra, se le agrega o quita algo, se reembolsa, se
 *  cancela o se borra. (`updateDashboard`, el aviso que esperaban Historial de ventas y Transacciones, nunca lo mandó: hz:15ec4b14:D3). */
const AVISOS = ['order_created', 'order_updated', 'order_deleted', 'payment_completed'] as const
/** Un cobro manda varios avisos y cada producto agregado manda el suyo: se juntan en una lectura, que sale a más tardar 2 s después
 *  del PRIMERO (una racha larga no la va empujando). */
const ESPERA_ENTRE_LECTURAS_MS = 2_000
/** Respaldo para lo que llega sin aviso: el pago manual de otro panel, una liga de pago, la comisión (se calcula después del aviso) y
 *  una sucursal abierta por liga directa, porque el socket entra a la de la sesión (hz:nube0000:na9ffc0c). */
const RELECTURA_DE_RESPALDO_MS = 60_000

/**
 * Quien ya bajó más allá de la primera página está revisando: su lista se queda quieta, con los números de cuando la abrió, hasta que
 * toque «Actualizar» (como X, Google Cloud Logs y Square; hz:15ec4b14:D2 y D3). Releer varias páginas mientras el negocio vende juntaba
 * renglones y números de momentos distintos. Va en el `enabled` de la lista: apagada no la relee nadie, y «Cargar más» sí funciona.
 */
export const estaEnPausa = (lista: Pick<QueryState, 'data' | 'fetchMeta' | 'fetchStatus'> | undefined) =>
  ((lista?.data as { pages?: unknown[] } | undefined)?.pages?.length ?? 0) > 1 ||
  // También mientras llega la segunda; si no llegó, sigue siendo la primera sola y en vivo (TanStack guarda `fetchMeta` tras el fallo).
  (lista?.fetchMeta?.fetchMore !== undefined && lista.fetchStatus !== 'idle')

/** Lecturas a las que ya les quedó otra vuelta: muchos avisos durante una lectura lenta dejan UNA, no una por aviso. */
const conOtraVuelta = new WeakSet<Query>()

/** Nunca cancela la lectura en curso: con avisos más seguidos que las respuestas la pantalla se quedaba fija. Esa lectura pudo salir antes
 *  del cambio, así que al terminar se pide otra. */
function releerUna(queryClient: QueryClient, lectura: Query) {
  // Si ya no está a la vista, o se vació la memoria al cerrar sesión, no hay a quién esperar: seguiría dando vueltas sin fin.
  if (queryClient.getQueryCache().find({ queryKey: lectura.queryKey, exact: true, type: 'active' }) !== lectura) return
  const enVuelo = lectura.state.fetchStatus === 'fetching'
  if (enVuelo) {
    if (conOtraVuelta.has(lectura)) return
    conOtraVuelta.add(lectura)
  }
  void queryClient.refetchQueries({ queryKey: lectura.queryKey, exact: true, type: 'active' }, { cancelRefetch: false }).then(() => {
    if (!enVuelo) return
    conOtraVuelta.delete(lectura)
    releerUna(queryClient, lectura)
  })
}

/** Viejas todas; se piden sólo las que están a la vista, cada una por su lado: una atorada no detiene ni repite a las demás. */
function releerFamilias(queryClient: QueryClient, venueId: string | undefined, familias: readonly string[]) {
  familias.forEach(familia => {
    const queryKey = [familia, venueId]
    void queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
    queryClient
      .getQueryCache()
      .findAll({ queryKey, type: 'active' })
      .forEach(lectura => releerUna(queryClient, lectura))
  })
}

/** «Actualizar», o tras un cambio hecho en este mismo panel: que lo relean Historial de ventas y Transacciones, sin esperar al respaldo.
 *  Las listas vuelven a empezar por su primera página, estén o no en pausa: si sólo se releyeran, quien siguiera bajando a media lectura la
 *  cancelaba, y la venta que acababa de borrar se quedaba a la vista (Codex D2 r9 · H2). Sus números vienen con ellas; los demás se piden otra
 *  vez aunque ya vinieran en camino (`releerUna`). El Resumen de ventas guarda lo suyo 5 minutos: al abrirlo se pide otra vez (hz:a84b003c:D1). */
export function releerVentasYPagos(queryClient: QueryClient, venueId: string) {
  void queryClient.resetQueries({ queryKey: ['orders-infinite', venueId] })
  void queryClient.resetQueries({ queryKey: ['payments-infinite', venueId] })
  releerFamilias(queryClient, venueId, ['orders-summary', 'pay-later-summary', 'payments-summary'])
  void queryClient.invalidateQueries({ queryKey: salesSummaryKeys.all })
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
      pendiente = setTimeout(() => {
        pendiente = undefined
        actual.current.releer()
      }, ESPERA_ENTRE_LECTURAS_MS)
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
