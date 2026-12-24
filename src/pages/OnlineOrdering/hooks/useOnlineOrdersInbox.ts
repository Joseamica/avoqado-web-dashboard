import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useSocket } from '@/context/SocketContext'
import { getInbox, onlineOrderingKeys } from '@/services/onlineOrdering.service'
import type { Inbox } from '@/types/onlineOrdering'

import { invalidateToPay } from '../lib/toPayLive'
import { releerSinReusar, useRelecturaDeLaTienda } from './useRelecturaDeLaTienda'

/**
 * El ÚNICO sondeo de la bandeja (cada 10 s, se detiene con la pestaña oculta) más el aviso en vivo del servidor.
 * 🔴 La cabecera de latido (`tray`) se decide EN CADA petición: también la que dispara un evento de socket con la pestaña
 * oculta debe salir sin ella, o una bandeja que nadie mira mantendría abierta la tienda (R13).
 */
export function useOnlineOrdersInbox(venueId: string, opts: { trayActive: () => boolean }) {
  const queryClient = useQueryClient()
  const { socket, joinVenueRoom, leaveVenueRoom } = useSocket()

  const query = useQuery({
    queryKey: onlineOrderingKeys.inbox(venueId),
    queryFn: async () => {
      const nueva = await getInbox(venueId, { tray: document.visibilityState === 'visible' && opts.trayActive() })
      // hz:be9ff982:D1: el SERVIDOR omite los pagados en espera si su lectura falló sola; eso no dice «no hay»: se queda lo último leído.
      const previa = queryClient.getQueryData<Inbox>(onlineOrderingKeys.inbox(venueId))
      if (nueva.pagadosEnEspera || !previa?.pagadosEnEspera) return nueva
      return {
        ...nueva,
        pagadosEnEspera: previa.pagadosEnEspera,
        counts: { ...nueva.counts, sinLlegada: previa.counts.sinLlegada },
      }
    },
    enabled: !!venueId,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
    retry: 1,
  })

  useEffect(() => {
    if (!venueId || !socket) return
    joinVenueRoom(venueId)
    const refresh = () => {
      // D662 v5: nunca reusar la petición en camino (salió antes de este aviso).
      void releerSinReusar(queryClient, onlineOrderingKeys.inbox(venueId))
      void invalidateToPay(queryClient, venueId)
    }
    // Un evento de OTRO negocio (el socket puede estar en varios cuartos) no toca esta bandeja.
    const otherVenue = (e: { venueId?: string } | undefined) => !!e?.venueId && e.venueId !== venueId
    const onCreated = (e: { source?: string; venueId?: string } | undefined) => {
      if (e?.source === 'WEB' && !otherVenue(e)) refresh()
    }
    // `order_updated` también lo emiten las cuentas del POS: sólo el de un pedido en línea trae `onlineStatus`.
    const onUpdated = (e: { onlineStatus?: string; venueId?: string } | undefined) => {
      if (e?.onlineStatus && !otherVenue(e)) refresh()
    }
    socket.on('order_created', onCreated)
    socket.on('order_updated', onUpdated)
    return () => {
      socket.off('order_created', onCreated)
      socket.off('order_updated', onUpdated)
      leaveVenueRoom(venueId)
    }
  }, [venueId, socket, joinVenueRoom, leaveVenueRoom, queryClient])

  // D662 v4 (hueco 5): la cabecera de la bandeja también dice «se pausó sola» en cuanto pasa (aviso, reconexión, pestaña visible y la
  // próxima hora límite), sin esperar el sondeo.
  useRelecturaDeLaTienda(venueId, query.data, () => void releerSinReusar(queryClient, onlineOrderingKeys.inbox(venueId)), {
    conPedidos: false,
  })

  return query
}
