import { useEffect } from 'react'
import { useSocket } from '@/context/SocketContext'

/**
 * Shift Socket Event Types
 * Matches server-side events from avoqado-server/src/communication/sockets/types/index.ts
 *
 * 🔴 Aviso ligero: sólo dice QUÉ turno, quién lo abrió o lo cerró (`staffName`, que puede venir vacío) y cuándo. No trae
 * importes (llega a todos los conectados del negocio, tengan o no «Ver turnos»): las cifras se piden a la API, que sí
 * revisa el permiso. Tampoco decide quién ve el recuadro: eso lo decide esa misma API (`recargarTrasAviso`).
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
 *   // El recuadro sale sólo si el SERVIDOR entrega los turnos al recargar (él revisa «Ver turnos»)
 *   onShiftClosed: async (event) => {
 *     if (await recargarTrasAviso(queryClient, { queryKey: ['shifts', venueId] })) {
 *       toast({ title: 'Turno Cerrado', description: event.staffName })
 *     }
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

    // Set up event listeners
    const { onShiftOpened, onShiftClosed, onShiftUpdated } = callbacks

    // Shift opened
    if (onShiftOpened) {
      socket.on('shift_opened', onShiftOpened)
    }

    // Shift closed
    if (onShiftClosed) {
      socket.on('shift_closed', onShiftClosed)
    }

    // Shift updated
    if (onShiftUpdated) {
      socket.on('shift_updated', onShiftUpdated)
    }

    // Clean up event listeners when component unmounts
    return () => {
      if (onShiftOpened) socket.off('shift_opened', onShiftOpened)
      if (onShiftClosed) socket.off('shift_closed', onShiftClosed)
      if (onShiftUpdated) socket.off('shift_updated', onShiftUpdated)

      leaveVenueRoom(venueId)
    }
  }, [venueId, socket, joinVenueRoom, leaveVenueRoom, callbacks])
}
