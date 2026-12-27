import { useEffect } from 'react'
import { useSocket } from '@/context/SocketContext'

/**
 * Shift Socket Event Types
 * Matches server-side events from avoqado-server/src/communication/sockets/types/index.ts
 *
 * 🔴 Aviso ligero: sólo dice QUÉ turno, quién lo abrió o lo cerró (`staffName`, que puede venir vacío) y cuándo. No trae
 * importes (llega a todos los conectados del negocio, tengan o no «Ver turnos»): las cifras se piden a la API, que sí
 * revisa el permiso. El recuadro dice sólo quién y sale al instante en las pantallas de Turnos, que ya piden «Ver turnos»
 * para entrar.
 */
export interface ShiftSocketEvent {
  shiftId: string
  staffId: string
  staffName: string
  status: 'OPEN' | 'CLOSED'
  startTime: string
  endTime?: string
  venueId: string
  timestamp: string
  correlationId: string
}

/**
 * Callbacks for shift socket events
 */
export interface ShiftSocketEventCallbacks {
  onShiftOpened?: (event: ShiftSocketEvent) => void
  onShiftClosed?: (event: ShiftSocketEvent) => void
  onShiftUpdated?: (event: ShiftSocketEvent) => void
}

/**
 * Custom hook for shift real-time socket events
 *
 * Sets up listeners for all shift-related Socket.IO events from the server.
 * Automatically joins venue room and cleans up on unmount.
 *
 * @param venueId - The venue ID to subscribe to
 * @param callbacks - Optional callbacks for specific shift events
 *
 * @example
 * ```tsx
 * useShiftSocketEvents(venueId, {
 *   // El recuadro dice sólo quién; las cifras llegan aparte, con la recarga que el SERVIDOR protege
 *   onShiftClosed: (event) => {
 *     void recargarTrasAviso(queryClient, { queryKey: ['shifts', venueId] })
 *     toast({ title: 'Turno Cerrado', description: event.staffName })
 *   }
 * })
 * ```
 */
export function useShiftSocketEvents(venueId: string | undefined, callbacks: ShiftSocketEventCallbacks = {}) {
  const { socket, joinVenueRoom, leaveVenueRoom } = useSocket()

  useEffect(() => {
    if (!venueId || !socket) return

    // Join venue-specific room
    joinVenueRoom(venueId)

    // Sólo los de la sucursal que se ve: sin acceso a ella, la conexión se queda en la de la sesión y trae los de ésa.
    const deEsta = (alLlegar?: (event: ShiftSocketEvent) => void) => (event: ShiftSocketEvent) => {
      if (event.venueId === venueId) alLlegar?.(event)
    }
    const oyentes = [
      ['shift_opened', deEsta(callbacks.onShiftOpened)],
      ['shift_closed', deEsta(callbacks.onShiftClosed)],
      ['shift_updated', deEsta(callbacks.onShiftUpdated)],
    ] as const
    oyentes.forEach(([evento, alLlegar]) => socket.on(evento, alLlegar))

    // Clean up event listeners when component unmounts
    return () => {
      oyentes.forEach(([evento, alLlegar]) => socket.off(evento, alLlegar))

      leaveVenueRoom(venueId)
    }
  }, [venueId, socket, joinVenueRoom, leaveVenueRoom, callbacks])
}
