import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
vi.mock('@/api', () => ({ publicApi: { post: (...a: unknown[]) => post(...a) } }))

import publicBookingService from '@/services/publicBooking.service'

// hz:ea4f509b:D2 (Codex r5 #3): la página vieja de gestión del panel (dashboard.avoqado.io/book/…/manage/…) también manda la reserva
// que tiene en pantalla; sin el código, el servidor toma la de la liga y una liga de antes de un cambio de clase recibía 409 para siempre.
describe('publicBookingService.cancelReservation', () => {
  beforeEach(() => post.mockReset().mockResolvedValue({ data: { status: 'CANCELLED' } }))

  it('manda el código de la reserva que la página tiene en pantalla', async () => {
    await publicBookingService.cancelReservation('venue', 'secret', 'motivo', 'RES-2')
    expect(post).toHaveBeenCalledWith('/api/v1/public/venues/venue/reservations/secret/cancel', {
      reason: 'motivo',
      expectedConfirmationCode: 'RES-2',
    })
  })
})
