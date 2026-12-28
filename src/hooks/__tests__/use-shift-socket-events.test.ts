import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useShiftSocketEvents, type ShiftSocketEvent } from '../use-shift-socket-events'

const oyentes = vi.hoisted(() => new Map<string, (e: unknown) => void>())
vi.mock('@/context/SocketContext', () => {
  const socket = { on: (n: string, f: (e: unknown) => void) => oyentes.set(n, f), off: (n: string) => oyentes.delete(n) }
  const contexto = { socket, joinVenueRoom: () => {}, leaveVenueRoom: () => {} }
  return { useSocket: () => contexto }
})

// hz:nube0000:na9ffc0c (Codex r5): sin acceso a la que se ve, la conexión queda en la sucursal de la sesión y sus avisos sí llegan.
it.each(['opened', 'closed', 'updated'])('🔴 shift_%s de otra sucursal no se enseña; el de la que se ve, sí', tipo => {
  const alLlegar = vi.fn()
  const { unmount } = renderHook(() =>
    useShiftSocketEvents('puerto', { onShiftOpened: alLlegar, onShiftClosed: alLlegar, onShiftUpdated: alLlegar }),
  )
  const llega = (venueId: string) => oyentes.get(`shift_${tipo}`)!({ venueId } as ShiftSocketEvent)
  llega('centro')
  expect(alLlegar).not.toHaveBeenCalled()
  llega('puerto')
  expect(alLlegar).toHaveBeenCalledTimes(1)
  unmount()
  expect(oyentes.size).toBe(0)
})
