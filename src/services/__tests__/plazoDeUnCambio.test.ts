import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('@/api', () => ({ default: api }))

import classSessionService from '@/services/classSession.service'
import { reservationService } from '@/services/reservation.service'

// hz:ea4f509b:D2 (r13): «Cambiar de clase», «Confirmar Cancelación» y «Sí, cancelar» de la clase llevan plazo y no se reenvían solos.
// Al vencer, la respuesta es dudosa y la pantalla lo dice; un POST sin plazo dejaba «Cancelando…» abierto sin fin (Codex r12 #6).
const PLAZO = expect.objectContaining({ timeout: 15_000, repetible: false })

describe('plazo de un cambio de reserva o de clase', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.post.mockResolvedValue({ data: {} })
    api.delete.mockResolvedValue({ data: {} })
  })

  it('🔴 cancelar una reserva', async () => {
    await reservationService.cancelReservation('v1', 'r1', 'motivo')
    expect(api.delete).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/reservations/r1', PLAZO)
  })

  it('🔴 cambiar de clase', async () => {
    await reservationService.rescheduleClass('v1', 'r1', { classSessionId: 's2', changeKey: 'llave-1234' })
    expect(api.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/reservations/r1/reschedule-class', expect.anything(), PLAZO)
  })

  it('🔴 cancelar la clase entera', async () => {
    await classSessionService.cancelClassSession('v1', 's1')
    expect(api.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/class-sessions/s1/cancel', undefined, PLAZO)
  })
})
